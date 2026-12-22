import {D} from '../calculations/decimal';

/**
 * The one drawdown model of TradeData (spec 2.1.3): stage ledgers, account cards, phase progress and, in
 * Part 3, the funding simulator all use it.
 *
 *   static             floor = starting balance − limit; it never moves.
 *   trailing_intraday  "Dinámico en tiempo real": the reference rises with every new high of the balance
 *                      during the day (after each closed trade; TradeData has no open-trade equity).
 *   trailing_eod       "Dinámico al cierre del día": the reference rises only with the balance at the end of
 *                      each trading day; highs during a day count once that day is over.
 * Both trailing floors stop rising once they reach the starting balance (locked at breakeven).
 * The legacy value 'trailing' is what the app always calculated: trailing_intraday.
 */
export type DrawdownKind='static'|'trailing_eod'|'trailing_intraday';
export const drawdownKind=(value:string|null|undefined):DrawdownKind=>value==='trailing'||value==='trailing_intraday'?'trailing_intraday':value==='trailing_eod'?'trailing_eod':'static';

type Dec=InstanceType<typeof D>;
/** Follows the balance trade by trade and keeps the reference the floor trails from. */
export function drawdownTracker(kind:DrawdownKind,starting:Dec){
 let peak=starting,last=starting,day:string|null=null;
 return {
  /** A closed trade (or any balance change) on `onDay` (YYYY-MM-DD, the trader's day). */
  move(balance:Dec,onDay:string|null){
   if(kind==='trailing_eod'&&day!==null&&onDay!==day)peak=D.max(peak,last); // the previous day is over
   if(kind==='trailing_intraday')peak=D.max(peak,balance);
   last=balance;if(onDay!==null)day=onDay;
  },
  /** A withdrawal that resets the balance re-anchors the reference. */
  reset(value:Dec){peak=value;last=value;},
  /** The floor as of `today`: a day earlier than today has closed, so its end balance counts for trailing_eod. */
  floor(limit:Dec,today?:string|null){
   if(kind==='static')return starting.minus(limit);
   const reference=kind==='trailing_eod'&&day!==null&&(!today||day<today)?D.max(peak,last):peak;
   return D.min(reference.minus(limit),starting);
  },
  get peak(){return peak;},
 };
}

/**
 * The same model with plain numbers, for the funding simulator's inner loop (millions of steps).
 * Tested to give the same floor as drawdownTracker. Days are numbered (1, 2, 3…).
 */
export function numericDrawdown(kind:DrawdownKind,starting:number){
 let peak=starting,last=starting;
 return {
  move(balance:number){if(kind==='trailing_intraday'&&balance>peak)peak=balance;last=balance;},
  /** The trading day is over: for trailing_eod its close now counts. */
  closeDay(){if(kind==='trailing_eod'&&last>peak)peak=last;},
  reset(value:number){peak=value;last=value;},
  floor(limit:number){return kind==='static'?starting-limit:Math.min(peak-limit,starting);},
 };
}
