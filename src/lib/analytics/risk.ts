import {D} from '../calculations/decimal';
import {defaultPointValue} from './session';
import type {Trade,TradingAccount} from '@/types/trading';

/**
 * The one definition of R in TradeData (redesign step 4). Every view — Resumen, Diario, Estadísticas,
 * Calendario, trade detail, sessions, PDF — reaches it through executionRisk / executionR / rSource.
 *
 *   1 R (initial risk, $) =
 *     stop:     |entry − stop| × lots × point value + the trade's commission (once)
 *     recorded: account starting balance × risk % recorded on the trade (no stop to measure)
 *     default:  account starting balance × the account's default risk %   → shown as "est."
 *     none:     no R (never counted as 0 R)
 *
 *   Realized R = net P&L ÷ 1 R
 *
 * Point value is the value of a 1.0 price move for 1 lot: the user's saved instrument value when the
 * server attached it (trade.pointValue), else the catalog default. Without one the stop can't be
 * measured and the next source applies — a value is never guessed.
 */
export type RiskSource='stop'|'recorded'|'default'|'none';
type AccountLike=Pick<TradingAccount,'initialBalance'|'defaultRiskPercent'>;
export type RiskTrade=Pick<Trade,'riskPercent'>&Partial<Pick<Trade,'entryPrice'|'stopPrice'|'lots'|'symbol'|'commission'|'pointValue'>>;

const positive=(value:string|number|null|undefined)=>{
 if(value===null||value===undefined||String(value).trim()==='')return null;
 try{const d=new D(value);return d.isFinite()&&d.gt(0)?d:null;}catch{return null;}
};

/** 1 R in money and where it comes from. */
export function initialRisk(trade:RiskTrade,account:AccountLike):{amount:InstanceType<typeof D>|null;source:RiskSource}{
 const entry=positive(trade.entryPrice),stop=positive(trade.stopPrice),lots=positive(trade.lots);
 const pv=positive(trade.pointValue??(trade.symbol?defaultPointValue(trade.symbol,entry?.toNumber()??null):null));
 if(entry&&stop&&lots&&pv&&!entry.eq(stop)){
  let commission=new D(0);try{if(trade.commission!==null&&trade.commission!==undefined&&String(trade.commission).trim()!=='')commission=new D(trade.commission).abs();}catch{/* unreadable commission: not added */}
  return {amount:entry.minus(stop).abs().times(lots).times(pv).plus(commission),source:'stop'};
 }
 const initial=positive(account.initialBalance);
 if(!initial)return {amount:null,source:'none'};
 const recorded=positive(trade.riskPercent);
 if(recorded)return {amount:initial.times(recorded),source:'recorded'};
 const fallback=positive(account.defaultRiskPercent);
 if(fallback)return {amount:initial.times(fallback),source:'default'};
 return {amount:null,source:'none'};
}

/** Realized R = net P&L ÷ 1 R; null for open trades and when no risk is known. */
export function realizedR(trade:RiskTrade&Pick<Trade,'pnl'>,account:AccountLike){
 if(trade.pnl===null)return null;
 const {amount}=initialRisk(trade,account);
 return amount&&amount.gt(0)?new D(trade.pnl).div(amount).toNumber():null;
}

/**
 * Planned R = (take profit − entry) ÷ (entry − stop), only when stop and target are on the right
 * sides of the entry for the trade's direction. Otherwise null: the UI hides it (never "—R").
 */
export function plannedR(trade:Partial<Pick<Trade,'entryPrice'|'stopPrice'|'targetPrice'|'direction'>>){
 const entry=positive(trade.entryPrice),stop=positive(trade.stopPrice),target=positive(trade.targetPrice);
 if(!entry||!stop||!target||entry.eq(stop))return null;
 const long=trade.direction==='long'?true:trade.direction==='short'?false:stop.lt(entry);
 if(long?!(stop.lt(entry)&&target.gt(entry)):!(stop.gt(entry)&&target.lt(entry)))return null;
 return target.minus(entry).div(entry.minus(stop)).toNumber();
}
