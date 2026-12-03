import {describe,expect,test} from 'vitest';
import {DEFAULT_RULES,defaultPointValue,normalizeRules,normalizeSymbol,plannedRewardRisk,resultAmount,sessionStatus,suggestLots} from '@/lib/analytics/session';
import type {Trade,TradingAccount} from '@/types/trading';

let seq=0;
const trade=(accountId:string,ideaId:string,pnl:string|null,extra:Partial<Trade>={}):Trade=>({id:`t${++seq}`,accountId,ideaId,sequence:seq,date:'2026-12-03',tradeTime:`08:${String(seq).padStart(2,'0')}`,
 grossPnl:pnl,commission:'0',symbol:'GBPUSD',riskPercent:'0.005',rewardRisk:'2.5',duration:null,pnl,notes:'',feelings:'',evidenceUrl:'',additionalEvidenceUrls:[],evidencePath:'',
 additionalEvidencePaths:[],strategy:'New York Reversal',setupGrade:'',mindset:'',direction:'short',session:'',tags:'',sourceRow:null,version:1,...extra});
const account=(id:string,size:string):TradingAccount=>({id,name:id,currency:'USD',initialBalance:size,breakEvenBand:'0',sourceSheet:null,baselineBreakEven:false,riskMetric:'planned',createdAt:'',accountType:'challenge',currentPhase:1,rules:[],color:'',defaultRiskPercent:null});

describe('rules',()=>{
 test('missing or invalid values fall back to defaults and are clamped',()=>{
  expect(normalizeRules(null)).toEqual(DEFAULT_RULES);
  expect(normalizeRules({maxTrades:{enabled:false,value:999},riskPct:{value:'0.75'},allowedSetups:{enabled:true,value:[' NY ','',3]}})).toMatchObject({
   maxTrades:{enabled:false,value:50},riskPct:{enabled:true,value:0.75},allowedSetups:{enabled:true,value:['NY','3']}});
 });
});

describe('sizing',()=>{
 test('symbols normalize and known instruments have a point value',()=>{
  expect(normalizeSymbol('gbp/usd.r')).toBe('GBPUSD');
  expect(defaultPointValue('GBPUSD')).toBe(100000);
  expect(defaultPointValue('XAUUSD')).toBe(100);
  expect(defaultPointValue('USDJPY',150)).toBeCloseTo(666.67,2);
  expect(defaultPointValue('GBPJPY',190)).toBeNull();
  expect(defaultPointValue('NAS100')).toBeNull();
 });
 test('planned R:R follows the direction',()=>{
  expect(plannedRewardRisk('short',1.2708,1.2728,1.2658)).toBeCloseTo(2.5);
  expect(plannedRewardRisk('long',2640,2635,2655)).toBe(3);
  expect(plannedRewardRisk('short',1.2708,1.2690,1.2658)).toBeNull(); // stop on the wrong side
  expect(plannedRewardRisk('long',2640,2635,2630)).toBeNull();
 });
 test('lots round down so risk never exceeds the account risk',()=>{
  // $25 risk, 20 pips on GBPUSD: $10/pip per lot → 0.125 lots → 0.12
  expect(suggestLots(25,1.2708,1.2728,100000)).toEqual({lots:0.12,risk:24});
  expect(suggestLots(100,1.2708,1.2728,100000).lots).toBe(0.5);
  // Gold: $50 risk, $5 stop, $100 per $1 per lot → 0.1 lots
  expect(suggestLots(50,2640,2635,100)).toEqual({lots:0.1,risk:50});
  expect(suggestLots(5,2640,2635,100).lots).toBe(0.01);
  expect(suggestLots(4,2640,2635,100).lots).toBe(0);
  expect(suggestLots(25,1.27,1.27,100000).lots).toBe(0);
 });
 test('results come from the planned levels',()=>{
  expect(resultAmount('win',0.12,1.2708,1.2728,1.2658,100000)).toBeCloseTo(60);
  expect(resultAmount('loss',0.12,1.2708,1.2728,1.2658,100000)).toBeCloseTo(-24);
  expect(resultAmount('breakeven',0.12,1.2708,1.2728,1.2658,100000)).toBe(0);
  expect(resultAmount('open',0.12,1.2708,1.2728,1.2658,100000)).toBeNull();
  expect(resultAmount('win',0.12,1.2708,1.2728,null,100000)).toBeNull();
 });
});

describe('session status',()=>{
 const a=account('a','5000'),b=account('b','20000');
 const base=new Map([['a',5000],['b',20000]]);
 test('counts ideas, not executions, against max trades',()=>{
  const trades=[trade('a','i1','50'),trade('b','i1','200'),trade('a','i2',null)];
  const status=sessionStatus(trades,[a,b],DEFAULT_RULES,base);
  expect(status).toMatchObject({ideas:2,remaining:0,shouldStop:true,violations:[]});
  expect(status.summary).toMatchObject({executions:2,open:1,net:{usd:250}});
 });
 test('flags too many trades and consecutive losses',()=>{
  const trades=[trade('a','i1','-25'),trade('a','i2','-25'),trade('a','i3','50')];
  expect(sessionStatus(trades,[a],DEFAULT_RULES,base).violations.map(v=>v.rule)).toEqual(['maxTrades']);
  const losing=[trade('a','i4','-25'),trade('a','i5','-25')];
  expect(sessionStatus(losing,[a],DEFAULT_RULES,base)).toMatchObject({consecutiveLosses:2,violations:[{rule:'stopAfterLosses',detail:'2'}]});
 });
 test('flags setups outside the plan and risk above the day\'s limit',()=>{
  const rules={...DEFAULT_RULES,allowedSetups:{enabled:true,value:['New York Reversal']}};
  const trades=[trade('a','i1','10',{strategy:'Breakout'}),trade('b','i2','10',{riskPercent:'0.01'})];
  expect(sessionStatus(trades,[a,b],rules,base).violations.map(v=>[v.rule,v.detail])).toEqual([['allowedSetups','Breakout'],['riskPct','b: 200.00']]);
 });
});
