import {mean,sum} from '../calculations/decimal';
import type {Unit} from './multi-account';

/**
 * "¿Qué te funciona?": group closed units (ideas or executions) by one
 * dimension and measure each group. Entry hours are the journal's wall-clock
 * time, which is the trader's local time.
 */
export type GroupBy='rr'|'hour'|'weekday'|'setup'|'instrument'|'session'|'account';
export type Measure='expectancy'|'winRate'|'net'|'profitFactor';
/** What the client needs per unit; built on the server from buildUnits. */
export interface InsightUnit {
 key:string;date:string|null;time:string|null;r:number|null;usd:number;outcome:'win'|'loss'|'breakeven';
 rewardRisk:number|null;setup:string;symbol:string;session:string;accountIds:string[];
 /** Long or short ('' when not recorded). */
 direction:''|'long'|'short';
}
export function toInsightUnit(unit:Unit):InsightUnit{
 const first=unit.executions[0];
 return {key:unit.key,date:unit.date,time:unit.tradeTime?.slice(0,5)??null,r:unit.r,usd:unit.usd,outcome:unit.outcome,
  rewardRisk:first.rewardRisk===null?null:Number(first.rewardRisk),setup:first.strategy.trim(),symbol:first.symbol.trim().toUpperCase(),session:first.session.trim(),accountIds:unit.accountIds,direction:first.direction||''};
}

export const RR_BUCKETS=['<1','1-1.5','1.5-2','2-3','>3'] as const;
export const HOUR_BUCKETS=['00-03','03-06','06-08','08-10','10-12','12+'] as const;
export const WEEKDAYS=['mon','tue','wed','thu','fri','sat','sun'] as const;
export function rrBucket(rr:number|null){
 if(rr===null||!Number.isFinite(rr))return null;
 return rr<1?'<1':rr<1.5?'1-1.5':rr<2?'1.5-2':rr<3?'2-3':'>3';
}
export function hourBucket(time:string|null){
 if(!time||!/^\d{2}:\d{2}/.test(time))return null;
 const h=Number(time.slice(0,2));
 return h<3?'00-03':h<6?'03-06':h<8?'06-08':h<10?'08-10':h<12?'10-12':'12+';
}
/** Weekday of a date-only string, never through a timezone. */
export function weekday(date:string|null){
 if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 return WEEKDAYS[(new Date(`${date}T12:00:00Z`).getUTCDay()+6)%7];
}
export function groupKeys(unit:InsightUnit,by:GroupBy):string[]{
 switch(by){
  case 'rr':{const b=rrBucket(unit.rewardRisk);return b?[b]:[];}
  case 'hour':{const b=hourBucket(unit.time);return b?[b]:[];}
  case 'weekday':{const d=weekday(unit.date);return d?[d]:[];}
  case 'setup':return unit.setup?[unit.setup]:[];
  case 'instrument':return unit.symbol?[unit.symbol]:[];
  case 'session':return unit.session?[unit.session]:[];
  case 'account':return unit.accountIds;
 }
}

export interface GroupStats {key:string;count:number;wins:number;losses:number;winRate:number|null;netR:number|null;expectancy:number|null;netUsd:number;profitFactor:number|null;small:boolean}
export function measureGroup(key:string,units:InsightUnit[],minSample:number):GroupStats{
 const wins=units.filter(u=>u.outcome==='win').length,losses=units.filter(u=>u.outcome==='loss').length,withR=units.filter(u=>u.r!==null);
 // Profit factor in R when every unit has R, so account sizes don't dominate; else in money.
 const values=withR.length===units.length?withR.map(u=>u.r!):units.map(u=>u.usd);
 const gains=sum(values.filter(v=>v>0)).toNumber(),pains=Math.abs(sum(values.filter(v=>v<0)).toNumber());
 return {key,count:units.length,wins,losses,winRate:wins+losses?wins/(wins+losses):null,
  netR:withR.length?sum(withR.map(u=>u.r!)).toNumber():null,expectancy:mean(withR.map(u=>u.r!)),
  netUsd:sum(units.map(u=>u.usd)).toNumber(),profitFactor:pains?gains/pains:null,small:units.length<minSample};
}
const ORDER:Partial<Record<GroupBy,readonly string[]>>={rr:RR_BUCKETS,hour:HOUR_BUCKETS,weekday:WEEKDAYS};
export function groupUnits(units:InsightUnit[],by:GroupBy,minSample=10){
 const map=new Map<string,InsightUnit[]>();
 for(const unit of units)for(const key of groupKeys(unit,by)){const list=map.get(key)||[];list.push(unit);map.set(key,list);}
 const order=ORDER[by];
 const groups=[...map.entries()].map(([key,list])=>measureGroup(key,list,minSample));
 return order?groups.sort((a,b)=>order.indexOf(a.key)-order.indexOf(b.key)):groups.sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key));
}
export function measureValue(group:GroupStats,measure:Measure){
 return measure==='expectancy'?group.expectancy:measure==='winRate'?group.winRate:measure==='net'?group.netR??group.netUsd:group.profitFactor;
}
/** Baseline of the diverging bars: 0R, 50% win rate, profit factor 1. */
export const baseline=(measure:Measure)=>measure==='winRate'?0.5:measure==='profitFactor'?1:0;

/**
 * Best (highest positive expectancy) and worst (lowest negative) groups.
 * Groups with enough sample are preferred; a small group is only picked when
 * no group with enough sample qualifies, and it stays flagged as small.
 */
export function bestAndWorst(groups:GroupStats[]){
 const ranked=groups.filter(g=>g.expectancy!==null);
 const pick=(qualifies:(g:GroupStats)=>boolean,better:(a:GroupStats,b:GroupStats)=>number)=>{
  const big=ranked.filter(g=>!g.small&&qualifies(g)).sort(better),small=ranked.filter(g=>g.small&&qualifies(g)).sort(better);
  return big[0]??small[0]??null;
 };
 return {best:pick(g=>g.expectancy!>0,(a,b)=>b.expectancy!-a.expectancy!),worst:pick(g=>g.expectancy!<0,(a,b)=>a.expectancy!-b.expectancy!),small:groups.filter(g=>g.small).length,total:groups.length};
}

/** Expectancy by entry-hour bucket × weekday. */
export function heatmap(units:InsightUnit[]){
 const cells=new Map<string,InsightUnit[]>();
 for(const unit of units){const h=hourBucket(unit.time),d=weekday(unit.date);if(!h||!d||unit.r===null)continue;const key=`${h}|${d}`;const list=cells.get(key)||[];list.push(unit);cells.set(key,list);}
 const days=WEEKDAYS.filter(d=>d!=='sat'&&d!=='sun'||[...cells.keys()].some(k=>k.endsWith(`|${d}`)));
 return {hours:[...HOUR_BUCKETS],days,cell:(hour:string,day:string)=>{const list=cells.get(`${hour}|${day}`);return list?{expectancy:mean(list.map(u=>u.r!))!,count:list.length}:null;}};
}
