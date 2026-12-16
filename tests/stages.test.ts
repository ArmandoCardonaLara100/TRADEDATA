import {describe,expect,test} from 'vitest';
import {accountStages,nextStages,stageLedger,stageOfTrade,tradesByStage} from '@/lib/analytics/stages';
import type {AccountStage,Trade,TradingAccount,Withdrawal} from '@/types/trading';

let seq=0;
const trade=(date:string|null,time:string|null,pnl:string|null):Trade=>({id:`t${++seq}`,ideaId:`i${seq}`,accountId:'acc',sequence:seq,date,tradeTime:time,grossPnl:pnl,commission:'0',
 symbol:'GBPUSD',riskPercent:'0.005',rewardRisk:'2',duration:null,pnl,notes:'',feelings:'',evidenceUrl:'',additionalEvidenceUrls:[],evidencePath:'',additionalEvidencePaths:[],
 strategy:'',setupGrade:'',mindset:'',direction:'',session:'',tags:'',sourceRow:null,version:1});
const stage=(id:string,order:number,kind:string,startedAt:string,endedAt:string|null,extra:Partial<AccountStage>={}):AccountStage=>({id,accountId:'acc',stage:kind,stageOrder:order,startedAt,endedAt,
 startingBalance:'5000',profitTargetPct:'8',maxLossPct:'8',dailyLossPct:'4',drawdownType:'static',profitSplitPct:null,templateId:null,note:'',...extra});
const withdrawal=(stageId:string,at:string,gross:string,received:string,resets:boolean):Withdrawal=>({id:`w${++seq}`,accountId:'acc',stageId,withdrawnAt:at,date:at.slice(0,10),
 grossProfitWithdrawn:gross,amountReceived:received,balanceBefore:'0',balanceAfter:'0',resetsBalance:resets,note:''});
const account={initialBalance:'5000',breakEvenBand:'15',baselineBreakEven:false,riskMetric:'planned'} satisfies Pick<TradingAccount,'initialBalance'|'breakEvenBand'|'baselineBreakEven'|'riskMetric'>;

// The prototype's FundedNext Stellar 2-Step story.
const p1=stage('p1',1,'phase_1','2026-11-18 00:00:00','2026-11-28 10:00:00');
const p2=stage('p2',2,'phase_2','2026-11-28 10:00:00','2026-11-29 09:00:00',{profitTargetPct:'5'});
const funded=stage('f',3,'funded','2026-11-29 09:00:00',null,{profitTargetPct:null,profitSplitPct:'80'});
const stages=[funded,p1,p2];
const trades=[
 trade('2026-11-20','08:00','206.10'),trade('2026-11-27','09:00','200'),trade('2026-11-28','09:59','0'),  // phase 1: +406.10
 trade('2026-11-28','10:01','262.40'),                                                                     // phase 2 (strictly after the boundary)
 trade('2026-11-30','08:00','150'),trade('2026-12-01','08:00','160'),                                     // funded: +310
 trade('2026-12-02','08:00','-40'),                                                                        // after the withdrawal
];

describe('trades belong to stages by date and time',()=>{
 test('at the boundary a trade stays in the stage that ended; strictly after it, the next',()=>{
  expect(stageOfTrade(trades[2],stages)?.id).toBe('p1');
  expect(stageOfTrade(trade('2026-11-28','10:00:00','1'),stages)?.id).toBe('p1');
  expect(stageOfTrade(trade('2026-11-28','10:00:01','1'),stages)?.id).toBe('p2');
  expect(stageOfTrade(trades[3],stages)?.id).toBe('p2');
 });
 test('the closing time decides, not the opening time',()=>{
  expect(stageOfTrade({...trade('2026-11-28','09:50','1'),duration:15},stages)?.id).toBe('p2');
  expect(stageOfTrade({...trade('2026-11-28','09:50',null),duration:15},stages)?.id).toBe('p1'); // still open
 });
 test('the saved stage wins; the trade that ended a stage belongs to it',()=>{
  expect(stageOfTrade({...trade('2026-11-28','12:00','1'),phaseId:'p1'},stages)?.id).toBe('p1');
  const late=trade('2026-11-28','10:05','1');
  expect(stageOfTrade(late,[{...p1,endedByTradeId:late.id},p2,funded])?.id).toBe('p1');
 });
 test('undated trades and trades before the first stage go to the first stage; no time means 00:00',()=>{
  expect(stageOfTrade(trade(null,null,'1'),stages)?.id).toBe('p1');
  expect(stageOfTrade(trade('2026-01-01','12:00','1'),stages)?.id).toBe('p1');
  expect(stageOfTrade(trade('2026-11-29',null,'1'),stages)?.id).toBe('p2');
  expect(stageOfTrade(trade('2026-11-29','09:00:01','1'),stages)?.id).toBe('f');
 });
 test('no trade is lost or duplicated',()=>{
  const map=tradesByStage(trades,stages);
  expect([...map.values()].flat().map(t=>t.id).sort()).toEqual(trades.map(t=>t.id).sort());
 });
});

describe('stage balances after phase changes and withdrawals',()=>{
 test('each stage starts at its own starting balance',()=>{
  const map=tradesByStage(trades,stages);
  expect(stageLedger(p1,map.get('p1')!,[])).toMatchObject({balance:5406.1,net:406.1,operations:3,target:{targetPct:8,reached:true}});
  expect(stageLedger(p2,map.get('p2')!,[])).toMatchObject({balance:5262.4,net:262.4,target:{targetPct:5,reached:true}});
 });
 test('a resetting withdrawal returns to the starting balance and keeps the trades',()=>{
  const ledger=stageLedger(funded,tradesByStage(trades,stages).get('f')!,[withdrawal('f','2026-12-01 12:00:00','310','248',true)]);
  expect(ledger).toMatchObject({balance:4960,net:270,operations:3,withdrawn:{gross:310,received:248,count:1},target:null});
  expect(ledger.points.map(p=>[p.kind,p.balance])).toEqual([['start',5000],['trade',5150],['trade',5310],['withdrawal',5000],['trade',4960]]);
 });
 test('a non-resetting withdrawal subtracts the profit withdrawn',()=>{
  const ledger=stageLedger(funded,tradesByStage(trades,stages).get('f')!,[withdrawal('f','2026-12-01 12:00:00','200','160',false)]);
  expect(ledger.balance).toBe(5070);
  expect(ledger.profitAvailable).toBe(0); // anchored at 5110, now 5070
 });
 test('profit available and withdrawable follow the split',()=>{
  const ledger=stageLedger(funded,[trade('2026-11-30','08:00','310')],[]);
  expect(ledger).toMatchObject({profitAvailable:310,withdrawable:248});
 });
 test('static and trailing loss room; a reset also resets the trailing peak',()=>{
  const trailing={...funded,drawdownType:'trailing' as const,maxLossPct:'10'};
  expect(stageLedger(funded,[trade('2026-11-30','08:00','-100')],[]).loss).toMatchObject({limit:400,floor:4600,room:300,usedPct:25});
  expect(stageLedger(trailing,[trade('2026-11-30','08:00','300'),trade('2026-11-30','09:00','-100')],[]).loss).toMatchObject({floor:4800,room:400});
  const afterReset=stageLedger(trailing,[trade('2026-11-30','08:00','300'),trade('2026-12-02','08:00','-100')],[withdrawal('f','2026-12-01 00:00:00','300','240',true)]);
  expect(afterReset.loss).toMatchObject({floor:4500,room:400});
 });
 test('daily room counts only today\'s results',()=>{
  const ledger=stageLedger(funded,[trade('2026-12-02','08:00','-50'),trade('2026-12-03','08:00','-120')],[],'2026-12-03');
  expect(ledger.daily).toEqual({limit:200,todayNet:-120,room:80});
 });
});

describe('account view',()=>{
 test('active stage, totals and per-stage statistics on the stage\'s own capital',()=>{
  const view=accountStages(account,trades,stages,[withdrawal('f','2026-12-01 12:00:00','310','248',true)],'2026-12-03');
  expect(view.ledgers.map(l=>l.stage.id)).toEqual(['p1','p2','f']);
  expect(view.active?.stage.id).toBe('f');
  expect(view.withdrawn).toEqual({gross:310,received:248,count:1});
  expect(view.statistics('p2')).toMatchObject({total:1,netProfit:262.4,balance:5262.4});
  expect(view.statistics(null)).toMatchObject({total:7,netProfit:938.5});
 });
 test('allowed next stages',()=>{
  expect(nextStages(p1,2)).toEqual(['phase_2','breached']);
  expect(nextStages(p2,2)).toEqual(['funded','breached']);
  expect(nextStages(funded,2)).toEqual(['breached']);
  expect(nextStages({stage:'breached'},2)).toEqual([]);
 });
});
