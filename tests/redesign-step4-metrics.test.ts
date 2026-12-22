import {describe,expect,test} from 'vitest';
import {calculateAnalytics} from '@/lib/analytics/journal';
import {initialRisk,plannedR,realizedR} from '@/lib/analytics/risk';
import {rSource} from '@/lib/analytics/r-multiple';
import {axisMoney,formatMonth,formatR,money,percent,setFormatLanguage,signedMoney} from '@/lib/format';
import {scopedAnalytics} from '@/lib/analytics/multi-account';
import {netBefore,stageAccount,tradesByStage} from '@/lib/analytics/stages';
import type {AccountStage} from '@/types/trading';
import {ACCOUNT_2_1,TRADES_2_1} from './fixtures/account-2-1';

setFormatLanguage('es');

describe('one definition of R (account 2.1)',()=>{
 test('1 R comes from the stop, lots and the instrument point value',()=>{
  expect(TRADES_2_1.map(t=>initialRisk(t,ACCOUNT_2_1).amount!.toNumber())).toEqual([250,250,200,250]);
  expect(TRADES_2_1.map(t=>initialRisk(t,ACCOUNT_2_1).source)).toEqual(['stop','stop','stop','stop']);
 });
 test('realized R = net P&L ÷ 1 R: +2.0, +1.0, +2.0, −1.0 — none estimated',()=>{
  expect(TRADES_2_1.map(t=>formatR(realizedR(t,ACCOUNT_2_1)))).toEqual(['+2.0 R','+1.0 R','+2.0 R','−1.0 R']);
  expect(TRADES_2_1.map(t=>rSource(t,ACCOUNT_2_1))).toEqual(['trade','trade','trade','trade']);
 });
 test('commission is part of 1 R, once',()=>{
  expect(initialRisk({...TRADES_2_1[0],commission:'7'},ACCOUNT_2_1).amount!.toNumber()).toBe(257);
  expect(initialRisk({...TRADES_2_1[0],commission:'-7'},ACCOUNT_2_1).amount!.toNumber()).toBe(257);
 });
 test('the user’s saved point value wins over the catalog; no point value → not measured from the stop',()=>{
  expect(initialRisk({...TRADES_2_1[0],pointValue:10},ACCOUNT_2_1).amount!.toNumber()).toBe(25);
  expect(initialRisk({...TRADES_2_1[0],symbol:'US30',pointValue:null},ACCOUNT_2_1).source).toBe('default');
 });
 test('no stop: R estimated with the account default risk on the starting balance (est.)',()=>{
  const noStop={...TRADES_2_1[0],stopPrice:null,pnl:'60'};
  expect(initialRisk(noStop,ACCOUNT_2_1)).toMatchObject({source:'default'});
  expect(initialRisk(noStop,ACCOUNT_2_1).amount!.toNumber()).toBe(60);
  expect(realizedR(noStop,ACCOUNT_2_1)).toBe(1);
  expect(rSource(noStop,ACCOUNT_2_1)).toBe('default');
  // A risk % the user recorded (no stop) is theirs, not an estimate.
  expect(rSource({...noStop,riskPercent:'0.02'},ACCOUNT_2_1)).toBe('trade');
  // No stop, no recorded risk, no default: no R at all (never 0 R).
  expect(realizedR(noStop,{...ACCOUNT_2_1,defaultRiskPercent:null})).toBeNull();
 });
 test('planned R only with a valid stop and target on the right sides',()=>{
  expect(TRADES_2_1.map(t=>plannedR(t))).toEqual([null,null,null,null]);
  expect(plannedR({...TRADES_2_1[0],targetPrice:'2644.10'})).toBeCloseTo(2,10);
  expect(plannedR({...TRADES_2_1[1],targetPrice:'2641.40'})).toBeCloseTo(2,10);
  expect(plannedR({...TRADES_2_1[0],targetPrice:'2600'})).toBeNull();
  expect(plannedR({...TRADES_2_1[0],stopPrice:null,targetPrice:'2650'})).toBeNull();
 });
});

describe('account 2.1 acceptance values',()=>{
 const a=calculateAnalytics(TRADES_2_1,ACCOUNT_2_1);
 test('every metric of the specification',()=>{
  expect([a.total,a.wins,a.losses,a.breakEven]).toEqual([4,3,1,0]);
  expect(signedMoney(a.netProfit)).toBe('+$900.00');
  expect(`+${percent(a.roi)}`).toBe('+15.0 %');
  expect(percent(a.winRate*100)).toBe('75.0 %');
  expect(money(a.averageWin)).toBe('$383.33');
  expect(money(a.averageLoss)).toBe('−$250.00');
  expect(a.payoffRatio!.toFixed(2)).toBe('1.53');
  expect(signedMoney(a.expectancy!)).toBe('+$225.00');
  expect(formatR(a.averageR)).toBe('+1.0 R');
  expect(formatR(a.totalR)).toBe('+4.0 R');
  expect(a.profitFactor!.toFixed(2)).toBe('4.60');
 });
 test('maximum drawdown is peak-to-trough: $7,150 → $6,900 = −3.5 % (not −4.2 % of the starting balance)',()=>{
  expect(a.equity.map(p=>p.balance)).toEqual([6000,6500,6750,7150,6900]);
  expect(a.maxDrawdown).toBeCloseTo((6900-7150)/7150*100,10);
  expect(percent(a.maxDrawdown)).toBe('−3.5 %');
  expect(a.maxDrawdownAmount).toBe(-250);
  expect(a.recoveryFactor).toBeCloseTo(900/250,10);
 });
 test('a filtered period starts from the equity just before it',()=>{
  // Only trades 3–4, starting at $6,750 (after trades 1–2): 6,750 → 7,150 → 6,900.
  const p=calculateAnalytics(TRADES_2_1.slice(2),ACCOUNT_2_1,{openingEquity:6750});
  expect(p.maxDrawdown).toBeCloseTo((6900-7150)/7150*100,10);
  const fromStart=calculateAnalytics(TRADES_2_1.slice(3),ACCOUNT_2_1,{openingEquity:7150});
  expect(fromStart.maxDrawdown).toBeCloseTo(-250/7150*100,10);
 });
});

describe('R and drawdown inside a phase',()=>{
 const phase=(id:string,stageOrder:number,startedAt:string)=>({id,accountId:ACCOUNT_2_1.id,stage:`phase_${stageOrder}`,stageOrder,startedAt,endedAt:null,startingBalance:'5000'}) as AccountStage;
 const p1=phase('p1',1,'2026-11-01 00:00:00'),p2=phase('p2',2,'2026-11-15 12:00:00');
 // Saved phases decide: trade 2 passed phase 1, so it stays there.
 const trades=TRADES_2_1.map((t,i)=>({...t,phaseId:i<2?'p1':'p2'})),second=tradesByStage(trades,[p1,p2]).get('p2')!;
 test('each phase starts at its own balance and peak-to-trough drawdown stays inside it',()=>{
  expect(second.map(t=>t.sequence)).toEqual([3,4]);
  const a=scopedAnalytics(second,[stageAccount(ACCOUNT_2_1,p2)],'idea');
  expect(a.equity.map(p=>p.balance)).toEqual([5000,5400,5150]);
  expect(a.maxDrawdown).toBeCloseTo(-250/5400*100,10);
 });
 test('a trade has the same R in its phase as in the journal, estimated or not',()=>{
  const noStop=second.map(t=>({...t,stopPrice:null}));
  const inPhase=scopedAnalytics(noStop,[stageAccount(ACCOUNT_2_1,p2)],'idea').totalR;
  expect(inPhase).toBeCloseTo(noStop.reduce((n,t)=>n+realizedR(t,ACCOUNT_2_1)!,0),10);
  expect(scopedAnalytics(second,[stageAccount(ACCOUNT_2_1,p2)],'idea').totalR).toBeCloseTo(1,10);
 });
 test('a period inside a phase opens at that phase\u2019s equity, without the other phases',()=>{
  expect(netBefore(second,'2026-11-25')).toBe(400);
  expect(netBefore(second,null)).toBe(0);
  const last=second.filter(t=>t.date!>='2026-11-25');
  expect(scopedAnalytics(last,[stageAccount(ACCOUNT_2_1,p2)],'idea',5000+netBefore(second,'2026-11-25')).maxDrawdown).toBeCloseTo(-250/5400*100,10);
 });
});

describe('Part 0 — months and chart axes in the app’s language',()=>{
 test('“2026-11” reads “nov 2026” / “Nov 2026”',()=>{
  setFormatLanguage('es');expect(formatMonth('2026-11')).toBe('nov 2026');
  setFormatLanguage('en');expect(formatMonth('2026-11')).toBe('Nov 2026');
  expect(formatMonth('not a month')).toBe('not a month');setFormatLanguage('es');
 });
 test('negative axis money uses the minus sign and the currency: “−$400”',()=>{
  for(const lang of ['es','en'] as const){setFormatLanguage(lang);
   expect(axisMoney(-400)).toBe('−$400');expect(axisMoney(6900)).toBe('$6,900');expect(axisMoney(0)).toBe('$0');expect(axisMoney(-1250.4)).toBe('−$1,250');}
  setFormatLanguage('en');expect(axisMoney(12500)).toBe('$12.5K');setFormatLanguage('es');expect(axisMoney(12500).replace(/\u00a0/g,' ')).toBe('$12.5 k');
 });
});
