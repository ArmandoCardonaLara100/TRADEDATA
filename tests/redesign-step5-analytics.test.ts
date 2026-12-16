import {describe,expect,test} from 'vitest';
import {buildUnits} from '@/lib/analytics/multi-account';
import {toInsightUnit} from '@/lib/analytics/what-works';
import {breakdown,heatmap,insights,marketSession,rCurve,zonedInstant} from '@/lib/analytics/breakdown';
import {calculateAnalytics} from '@/lib/analytics/journal';
import {fill} from '@/lib/message-format';
import {metricMessages} from '@/lib/metric-messages';
import {formatR,setFormatLanguage} from '@/lib/format';
import {ACCOUNT_2_1,TRADES_2_1} from './fixtures/account-2-1';
import {inStage,riskBases} from '@/lib/analytics/stages';
import type {AccountStage,Trade} from '@/types/trading';

setFormatLanguage('es');
const units=buildUnits(TRADES_2_1.map((t,i)=>({...t,tradeTime:['09:31','14:05','08:15','15:40'][i]})),new Map([[ACCOUNT_2_1.id,ACCOUNT_2_1]]),'idea').map(toInsightUnit);
const es=metricMessages.es as Record<string,string>;

describe('Estadísticas for account 2.1',()=>{
 test('units are the four closed trades, in order, with their R and direction',()=>{
  expect(units.map(u=>[u.symbol,u.direction,u.r])).toEqual([['XAUUSD','long',2],['XAUUSD','short',1],['EURUSD','long',2],['XAUUSD','short',-1]]);
 });
 test('by instrument: same definitions as Resumen (win rate, P&L, average and total R, profit factor in money)',()=>{
  const rows=breakdown(units,u=>u.symbol);
  const x=rows.find(r=>r.key==='XAUUSD')!,e=rows.find(r=>r.key==='EURUSD')!;
  expect([x.trades,x.wins,x.losses,x.pnl,x.totalR,x.profitFactor]).toEqual([3,2,1,500,2,3]);
  expect(x.winRate).toBeCloseTo(2/3,10);expect(x.averageR).toBeCloseTo(2/3,10);
  expect([e.trades,e.pnl,e.averageR,e.totalR,e.profitFactor]).toEqual([1,400,2,2,null]);
 });
 test('by direction and by setup (trades without a setup go to an explicit "Sin setup" row)',()=>{
  expect(breakdown(units,u=>u.direction||null).map(r=>[r.key,r.trades,r.pnl])).toEqual([['long',2,900],['short',2,0]]);
  expect(breakdown(units,u=>u.setup||null,'—').map(r=>[r.key,r.trades])).toEqual([['—',4]]);
 });
 test('"Lo que te funciona": deterministic, with the sample and the small-sample flag',()=>{
  const items=insights(units);
  expect(items.map(i=>i.kind)).toEqual(['bestInstrument','direction']);
  const best=items[0],side=items[1];
  expect(fill(es['insight.bestInstrument'],{subject:best.subject,r:formatR(best.averageR)})).toBe('Tu mejor instrumento: EURUSD, +2.0 R por trade.');
  expect(fill(es['insight.sample'],{count:best.trades})).toBe('Muestra: 1 trade');
  expect(fill(es['insight.short'],{subject:side.subject,wins:side.wins,losses:side.losses})).toBe('Los shorts en XAUUSD: 1 ganado y 1 perdido.');
  expect(items.every(i=>i.small)).toBe(true);
  expect(insights([])).toEqual([]);
 });
 test('equity in R, trade by trade: 2, 3, 5, 4',()=>{
  expect(rCurve(units).map(p=>p.r)).toEqual([2,3,5,4]);
 });
 test('the account drawdown stays peak-to-trough (−3.5 %) for the drawdown chart',()=>{
  expect(calculateAnalytics(TRADES_2_1,ACCOUNT_2_1).maxDrawdown).toBeCloseTo(-250/7150*100,10);
 });
 test('heatmap: only cells with trades exist (no 0.0 R for empty hours)',()=>{
  const cells=heatmap(units);
  expect([...cells.keys()].sort()).toEqual(['sat:15','sat:8','sun:14','tue:9'].sort());
  expect(cells.get('tue:9')!.averageR).toBe(2);
  expect(cells.has('mon:10')).toBe(false);
 });
});

describe('market sessions (approved definition)',()=>{
 test('the recorded session wins; Sydney counts as Asia',()=>{
  expect(marketSession({session:'New York',date:'2026-11-03',time:'02:00'},'UTC')).toBe('new_york');
  expect(marketSession({session:'Sydney',date:'2026-11-03',time:'12:00'},'UTC')).toBe('asia');
 });
 test('otherwise the opening time in the user’s zone on London and New York clocks',()=>{
  // 09:31 in Mexico City (UTC−6) is 15:31 London → New York (10:31 NY).
  expect(marketSession({session:'',date:'2026-11-03',time:'09:31'},'America/Mexico_City')).toBe('new_york');
  // 02:00 Mexico City = 08:00 London → London.
  expect(marketSession({session:'',date:'2026-11-03',time:'02:00'},'America/Mexico_City')).toBe('london');
  // 21:00 Mexico City = 03:00 London next day → Asia.
  expect(marketSession({session:'',date:'2026-11-03',time:'21:00'},'America/Mexico_City')).toBe('asia');
  expect(marketSession({session:'',date:'2026-11-03',time:null},'UTC')).toBeNull();
 });
 test('daylight saving: 08:30 London is London in winter and in summer',()=>{
  expect(marketSession({session:'',date:'2026-01-15',time:'08:30'},'Europe/London')).toBe('london');
  expect(marketSession({session:'',date:'2026-07-15',time:'08:30'},'Europe/London')).toBe('london');
  expect(zonedInstant('2026-07-15','08:30','Europe/London').toISOString()).toBe('2026-07-15T07:30:00.000Z');
 });
});

describe('phases in statistics and sessions',()=>{
 const stage=(id:string,accountId:string,order:number,startedAt:string,endedAt:string|null,startingBalance:string)=>({id,accountId,stage:`phase_${order}`,stageOrder:order,startedAt,endedAt,startingBalance}) as AccountStage;
 const stages=[stage('p1','a',1,'2026-11-01 00:00:00','2026-11-15 12:00:00','5000'),stage('p2','a',2,'2026-11-15 12:00:00',null,'10000'),stage('q1','b',1,'2026-11-01 00:00:00',null,'2500')];
 const trade=(id:string,accountId:string,phaseId:string|null)=>({id,accountId,phaseId,date:'2026-11-15',tradeTime:null,duration:null,pnl:'1',sequence:1}) as Trade;
 test('a selected phase keeps only its own trades; no phase keeps them all',()=>{
  const trades=[trade('1','a','p1'),trade('2','a','p2'),trade('3','b','q1')];
  expect(inStage(trades,stages,'p1').map(t=>t.id)).toEqual(['1']);
  expect(inStage(trades,stages,'p2').map(t=>t.id)).toEqual(['2']);
  expect(inStage(trades,stages,null)).toHaveLength(3);
  expect(inStage(trades,stages,'unknown')).toHaveLength(3);
 });
 test('session risk is measured on the phase in force that day, else on the account',()=>{
  const accounts=[{id:'a',initialBalance:'5000'},{id:'c',initialBalance:'700'}];
  expect([...riskBases(accounts,stages,'2026-11-10')]).toEqual([['a',5000],['c',700]]);
  expect(riskBases(accounts,stages,'2026-11-20').get('a')).toBe(10000);
  expect(riskBases(accounts,stages,'2026-11-15').get('a')).toBe(5000); // boundary day: the phase that ended
 });
});
