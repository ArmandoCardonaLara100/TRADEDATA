import {describe,expect,test} from 'vitest';
import {auditR,rSource} from '@/lib/analytics/r-multiple';
import {calculateAnalytics} from '@/lib/analytics/journal';
import {scopedAnalytics,summarizeScope} from '@/lib/analytics/multi-account';
import type {Trade,TradingAccount} from '@/types/trading';

let n=0;
const account=(id:string,size:string,defaultRiskPercent:string|null=null):TradingAccount=>({id,name:id,currency:'USD',initialBalance:size,breakEvenBand:'0',sourceSheet:null,baselineBreakEven:false,riskMetric:'planned',createdAt:'',accountType:'demo',currentPhase:null,rules:[],color:'',defaultRiskPercent});
const trade=(accountId:string,pnl:string|null,riskPercent:string|null,extra:Partial<Trade>={}):Trade=>({id:`t${++n}`,accountId,ideaId:`i${n}`,sequence:n,date:'2026-12-04',tradeTime:`08:${String(n).padStart(2,'0')}`,grossPnl:pnl,commission:'0',symbol:'GBPUSD',riskPercent,rewardRisk:null,duration:null,pnl,notes:'',feelings:'',evidenceUrl:'',additionalEvidenceUrls:[],evidencePath:'',additionalEvidencePaths:[],strategy:'',setupGrade:'',mindset:'',direction:'',session:'',tags:'',sourceRow:null,version:1,...extra});

describe('R-multiple',()=>{
 const a=account('a','10000');
 test('R = net P&L / initial risk',()=>{
  // $100 risk (1% of 10,000): -$200 = -2R, +$300 = +3R.
  const audit=auditR([trade('a','-200','0.01'),trade('a','300','0.01')],[a],'execution');
  expect(audit.total).toMatchObject({netUsd:100,r:1,averageR:0.5,units:2,unitsWithR:2});
  expect(audit.rows[0]).toMatchObject({r:1,averageRiskUsd:100,withRisk:2,missing:0});
 });
 test('commission is included because R uses the net result',()=>{
  expect(auditR([trade('a','-104.6','0.01',{grossPnl:'-100',commission:'4.6'})],[a],'execution').total.r).toBeCloseTo(-1.046);
 });
 test('without risk the account default is used and marked estimated; without either it is missing, never 0R',()=>{
  expect([rSource({riskPercent:'0.01'},a),rSource({riskPercent:null},account('x','1','0.01')),rSource({riskPercent:'0'},a)]).toEqual(['trade','default','none']);
  const withDefault=auditR([trade('d','-50',null)],[account('d','5000','0.01')],'execution');
  expect(withDefault).toMatchObject({estimated:1,missing:0,total:{r:-1}});
  const missing=auditR([trade('a','1000',null),trade('a','-100','0.01')],[a],'execution');
  expect(missing).toMatchObject({missing:1,missingUsd:1000,total:{netUsd:900,r:-1,unitsWithR:1},signDiffers:false});
 });
 test('R and $ can legitimately differ in sign when risk per trade differs, and it is flagged',()=>{
  // +2R risking $25 (+$50) and -1R risking $100 (-$100): +1R but -$50.
  const audit=auditR([trade('a','50','0.0025'),trade('a','-100','0.01')],[a],'execution');
  expect(audit.total).toMatchObject({netUsd:-50,r:1});
  expect(audit.signDiffers).toBe(true);
 });
 test('each account uses its own money and risk; per trade counts a shared trade once',()=>{
  const big=account('b','50000');
  const shared=[trade('a','100','0.01',{ideaId:'s'}),trade('b','-250','0.005',{ideaId:'s'})]; // +1R and -1R
  const perAccount=auditR(shared,[a,big],'execution'),perTrade=auditR(shared,[a,big],'idea');
  expect(perAccount.rows.map(r=>r.r)).toEqual([1,-1]);
  expect(perAccount.total).toMatchObject({r:0,units:2,netUsd:-150});
  expect(perTrade.total).toMatchObject({r:0,units:1});
  const same=[trade('a','100','0.01',{ideaId:'z'}),trade('b','500','0.01',{ideaId:'z'})]; // +1R on both
  expect(auditR(same,[a,big],'execution').total.r).toBe(2);
  expect(auditR(same,[a,big],'idea').total.r).toBe(1);
 });
 test('Overview, Statistics and the audit agree, including the default risk',()=>{
  const d=account('d','5000','0.01');
  const trades=[trade('d','-50',null),trade('d','75','0.015'),trade('d','-25','0.005')];
  const stats=scopedAnalytics(trades,[d],'execution'),summary=summarizeScope(trades,[d],'execution'),audit=auditR(trades,[d],'execution');
  expect(stats.totalR).toBeCloseTo(-1);
  expect(summary.net.r).toBeCloseTo(-1);
  expect(audit.total.r).toBeCloseTo(-1);
  expect(calculateAnalytics(trades,d).totalR).toBeCloseTo(-1);
 });
});
