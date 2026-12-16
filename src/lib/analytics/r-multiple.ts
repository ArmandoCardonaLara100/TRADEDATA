import {D,sum} from '../calculations/decimal';
import type {CountBy,Trade,TradingAccount} from '@/types/trading';
import {buildUnits,executionRisk} from './multi-account';
import {initialRisk,type RiskTrade} from './risk';

/**
 * R-multiple rules, shared by Overview, Statistics, Journal and Calendar. 1 R and realized R are
 * defined once in ./risk (stop-based, else recorded risk %, else the account default = "estimated").
 *
 * - When neither a stop, a recorded risk nor a default exists, the position has no R. It is never
 *   counted as 0R: it is left out of R totals and reported as "missing".
 * - Total R sums R; Average R divides by the positions (or trades) with R.
 * - Per trade shared on several accounts: the trade's R is the average of its accounts' R, so one
 *   decision counts once.
 */
type AccountLike=Pick<TradingAccount,'id'|'name'|'initialBalance'|'breakEvenBand'|'defaultRiskPercent'>;
/** 'trade': measured from the stop or recorded on the trade; 'default': estimated with the account default. */
export type RSource='trade'|'default'|'none';
export function rSource(trade:RiskTrade,account:Pick<TradingAccount,'initialBalance'|'defaultRiskPercent'>):RSource{
 const source=initialRisk(trade,account).source;
 return source==='stop'||source==='recorded'?'trade':source;
}

export interface RAuditRow{accountId:string;closed:number;netUsd:number;r:number|null;averageRiskUsd:number|null;withRisk:number;estimated:number;missing:number;missingUsd:number}
export interface RAudit{
 rows:RAuditRow[];
 total:{netUsd:number;r:number|null;averageR:number|null;units:number;unitsWithR:number};
 estimated:number;missing:number;missingUsd:number;open:number;
 /** R and $ point in different directions although every position has a risk. */
 signDiffers:boolean;
}

export function auditR(trades:Trade[],accounts:AccountLike[],countBy:CountBy):RAudit{
 const byId=new Map(accounts.map(a=>[a.id,a]));
 const scoped=trades.filter(t=>byId.has(t.accountId)),closed=scoped.filter(t=>t.pnl!==null);
 const rows=accounts.map(account=>{
  const own=closed.filter(t=>t.accountId===account.id);
  const withR=own.flatMap(t=>{const risk=executionRisk(t,account);return risk?[{t,risk,r:new D(t.pnl!).div(risk)}]:[];});
  const missing=own.filter(t=>rSource(t,account)==='none');
  return {accountId:account.id,closed:own.length,netUsd:sum(own.map(t=>t.pnl!)).toNumber(),
   r:withR.length?sum(withR.map(x=>x.r.toString())).toNumber():null,
   averageRiskUsd:withR.length?sum(withR.map(x=>x.risk.toString())).div(withR.length).toNumber():null,
   withRisk:own.filter(t=>rSource(t,account)==='trade').length,estimated:own.filter(t=>rSource(t,account)==='default').length,
   missing:missing.length,missingUsd:sum(missing.map(t=>t.pnl!)).toNumber()};
 });
 const units=buildUnits(scoped,byId,countBy),withR=units.filter(u=>u.r!==null);
 const totalR=withR.length?sum(withR.map(u=>String(u.r))).toNumber():null;
 const netUsd=sum(closed.map(t=>t.pnl!)).toNumber(),missing=rows.reduce((n,r)=>n+r.missing,0);
 return {rows,total:{netUsd,r:totalR,averageR:withR.length&&totalR!==null?totalR/withR.length:null,units:units.length,unitsWithR:withR.length},
  estimated:rows.reduce((n,r)=>n+r.estimated,0),missing,missingUsd:rows.reduce((n,r)=>n+r.missingUsd,0),open:scoped.length-closed.length,
  signDiffers:missing===0&&totalR!==null&&Math.abs(totalR)>1e-9&&Math.abs(netUsd)>1e-9&&Math.sign(totalR)!==Math.sign(netUsd)};
}
