import {D,sum} from '../calculations/decimal';
import {calculateAnalytics} from './journal';
import {realizedR} from './risk';
import {drawdownKind,drawdownTracker} from './drawdown';
import type {AccountStage,Trade,TradingAccount,Withdrawal} from '@/types/trading';

/**
 * Account stages (phase 1, phase 2, funded, breached) and withdrawals.
 *
 * - A trade belongs to the stage saved on it ("phaseId"), which the database assigns from its
 *   closing time when it is created or imported and only changes when the user confirms it.
 *   Without a saved stage (data read before that column existed) the same rule is applied here:
 *   the trade that ended a stage belongs to it; at or before a boundary, to the stage that ended;
 *   strictly after it, to the next. Trades without a date belong to the first stage.
 * - Each stage starts at its own starting balance. A withdrawal that resets
 *   the balance re-anchors it (and the trailing peak) at the stage's starting
 *   balance; otherwise the withdrawn profit is subtracted.
 */
const normalize=(value:string)=>{const [date,time='00:00:00']=value.trim().split(/[ T]/);return `${date} ${time.length===5?`${time}:00`:time.slice(0,8)}`;};
export function tradeMoment(trade:Pick<Trade,'date'|'tradeTime'>){return trade.date?normalize(`${trade.date} ${trade.tradeTime||'00:00:00'}`):null;}
export const sortStages=(stages:AccountStage[])=>[...stages].sort((a,b)=>a.stageOrder-b.stageOrder);

/** Closing moment (wall clock) when the duration is known, else the recorded time. */
function closingMoment(trade:Pick<Trade,'date'|'tradeTime'|'duration'|'pnl'>){
 const moment=tradeMoment(trade);
 if(!moment||!trade.tradeTime||trade.pnl===null||trade.duration===null||trade.duration===undefined)return moment;
 return new Date(Date.parse(`${moment.replace(' ','T')}Z`)+Number(trade.duration)*60000).toISOString().slice(0,19).replace('T',' ');
}
export function stageOfTrade(trade:Pick<Trade,'id'|'date'|'tradeTime'|'duration'|'pnl'|'phaseId'>,stages:AccountStage[]){
 const ordered=sortStages(stages);
 if(!ordered.length)return null;
 // Out of the funded record (after the burn): no phase at all.
 if((trade as Pick<Trade,'phaseStatus'>).phaseStatus==='excluded')return null;
 const saved=ordered.find(s=>s.id===trade.phaseId)??ordered.find(s=>s.endedByTradeId===trade.id);
 if(saved)return saved;
 const moment=closingMoment(trade);
 if(!moment)return ordered[0];
 let found=ordered[0];
 for(const stage of ordered.slice(1))if(normalize(stage.startedAt)<moment)found=stage;
 return found;
}
export function tradesByStage(trades:Trade[],stages:AccountStage[]){
 const map=new Map(stages.map(s=>[s.id,[] as Trade[]]));
 for(const trade of trades){const stage=stageOfTrade(trade,stages);if(stage)map.get(stage.id)!.push(trade);}
 return map;
}

/**
 * The account's trades, newest first by closing time, with the phase each one counts in, its realized R
 * (the one definition of R) and, when given, where the rule would put it and how sure that is.
 */
export function phaseTrades(trades:Trade[],stages:AccountStage[],account?:Pick<TradingAccount,'initialBalance'|'defaultRiskPercent'>,proposals?:Map<string,{stageId:string|null;certain:boolean}>){
 const at=(t:Trade)=>t.closedAt??t.openedAt??null;
 return trades.map(t=>({r:account?realizedR(t,account):null,review:t.phaseReview??null,proposedId:proposals?.get(t.id)?.stageId??null,proposedCertain:proposals?.get(t.id)?.certain??true,id:t.id,sequence:t.sequence,symbol:t.symbol,direction:t.direction,pnl:t.pnl,date:t.date,time:t.tradeTime,at:at(t),closeKnown:Boolean(t.closedAt),
  futureDated:Boolean(t.openedAt&&t.savedAt&&Date.parse(t.openedAt)>Date.parse(t.savedAt)+3600000),stageId:stageOfTrade(t,stages)?.id??null,status:t.phaseStatus??'auto' as const}))
  .sort((a,b)=>(b.at?Date.parse(b.at):b.date?Date.parse(`${b.date}T00:00:00Z`):0)-(a.at?Date.parse(a.at):a.date?Date.parse(`${a.date}T00:00:00Z`):0)||b.sequence-a.sequence);
}
export type PhaseTrade=ReturnType<typeof phaseTrades>[number];

export interface LedgerPoint {at:string|null;balance:number;kind:'start'|'trade'|'withdrawal';label:string}
/** Running balance of one stage, its limits and the money taken out. */
export function stageLedger(stage:AccountStage,trades:Trade[],withdrawals:Withdrawal[],today?:string){
 const starting=new D(stage.startingBalance);
 type Event={at:string|null;order:number;trade?:Trade;withdrawal?:Withdrawal};
 const events:Event[]=[
  ...trades.filter(t=>t.pnl!==null).map((t):Event=>({at:tradeMoment(t),order:0,trade:t})),
  ...withdrawals.filter(w=>w.stageId===stage.id).map((w):Event=>({at:normalize(w.withdrawnAt),order:1,withdrawal:w})),
 ].sort((a,b)=>(a.at??'0000').localeCompare(b.at??'0000')||a.order-b.order||(a.trade&&b.trade?a.trade.sequence-b.trade.sequence:0));
 let balance=starting,anchor=starting;const tracker=drawdownTracker(drawdownKind(stage.drawdownType),starting);
 const points:LedgerPoint[]=[{at:normalize(stage.startedAt),balance:starting.toNumber(),kind:'start',label:normalize(stage.startedAt).slice(0,10)}];
 for(const event of events){
  if(event.trade){balance=balance.plus(event.trade.pnl!);tracker.move(balance,event.trade.date);points.push({at:event.at,balance:balance.toNumber(),kind:'trade',label:event.trade.date??''});}
  else if(event.withdrawal){
   const w=event.withdrawal;
   if(w.resetsBalance){balance=starting;tracker.reset(starting);anchor=starting;}
   else{balance=balance.minus(w.grossProfitWithdrawn);tracker.move(balance,w.date);anchor=balance;}
   points.push({at:event.at,balance:balance.toNumber(),kind:'withdrawal',label:w.date});
  }
 }
 const closed=trades.filter(t=>t.pnl!==null),net=sum(closed.map(t=>t.pnl!));
 const own=withdrawals.filter(w=>w.stageId===stage.id);
 const limit=starting.times(stage.maxLossPct).div(100);
 const floor=tracker.floor(limit,today);
 // Trading days in the stage: days with at least one closed trade (for the minimum-days rule).
 const tradingDays=new Set(closed.map(t=>t.date).filter(Boolean)).size;
 const room=balance.minus(floor);
 const target=stage.profitTargetPct===null?null:Number(stage.profitTargetPct),netPct=net.div(starting).times(100).toNumber();
 const dailyLimit=stage.dailyLossPct===null?null:starting.times(stage.dailyLossPct).div(100);
 const todayNet=today?sum(closed.filter(t=>t.date===today).map(t=>t.pnl!)):new D(0);
 const profitAvailable=D.max(0,balance.minus(anchor));
 return {
  stageId:stage.id,points,operations:closed.length,tradingDays,minTradingDays:stage.minTradingDays??null,open:trades.length-closed.length,
  balance:balance.toNumber(),net:net.toNumber(),netPct,
  target:target===null?null:{targetPct:target,reachedPct:netPct,progressPct:Math.max(0,Math.min(100,netPct/target*100)),reached:netPct>=target},
  loss:{limit:limit.toNumber(),floor:floor.toNumber(),room:room.toNumber(),roomPctOfSize:room.div(starting).times(100).toNumber(),
   usedPct:limit.isZero()?0:D.max(0,D.min(100,limit.minus(room).div(limit).times(100))).toNumber(),breached:room.lte(0)},
  daily:dailyLimit===null?null:{limit:dailyLimit.toNumber(),todayNet:todayNet.toNumber(),room:dailyLimit.plus(todayNet).toNumber()},
  /** Profit since the last reset or withdrawal: what a new withdrawal could take. */
  profitAvailable:profitAvailable.toNumber(),
  withdrawable:stage.profitSplitPct===null?null:profitAvailable.times(stage.profitSplitPct).div(100).toNumber(),
  withdrawn:{gross:sum(own.map(w=>w.grossProfitWithdrawn)).toNumber(),received:sum(own.map(w=>w.amountReceived)).toNumber(),count:own.length},
 };
}
export type StageLedger=ReturnType<typeof stageLedger>;

/**
 * The account as one phase's statistics see it: returns and drawdown start at the phase's balance, but 1 R keeps
 * the account's own starting balance, so a trade has the same R here, in the journal and in the calendar.
 */
export const stageAccount=<T extends Pick<TradingAccount,'initialBalance'>>(account:T,stage:Pick<AccountStage,'startingBalance'>)=>({...account,initialBalance:stage.startingBalance,riskBalance:account.initialBalance});
/** The stage in force on a local day, or null. On a boundary day, the one that ended. */
export const stageOnDay=(stages:AccountStage[],accountId:string,day:string)=>sortStages(stages.filter(s=>s.accountId===accountId)).find(s=>s.startedAt.slice(0,10)<=day&&(s.endedAt===null||s.endedAt.slice(0,10)>=day))??null;
/** Balance that session risk limits are measured on: the stage in force that day, else the account's starting balance. */
export const riskBases=(accounts:Pick<TradingAccount,'id'|'initialBalance'>[],stages:AccountStage[],day:string)=>new Map(accounts.map(a=>[a.id,Number(stageOnDay(stages,a.id,day)?.startingBalance??a.initialBalance)]));
/** Trades of one phase when a phase is selected (single account), else all of them. */
export function inStage(trades:Trade[],stages:AccountStage[],stageId:string|null|undefined){
 const stage=stages.find(s=>s.id===stageId);if(!stage)return trades;
 const own=stages.filter(s=>s.accountId===stage.accountId);
 return tradesByStage(trades.filter(t=>t.accountId===stage.accountId),own).get(stage.id)!;
}
/** Net result before a period starts: the drawdown of a filtered view begins from that equity. */
export const netBefore=(trades:Trade[],from:string|null)=>from?sum(trades.filter(t=>t.pnl!==null&&t.date&&t.date<from).map(t=>t.pnl!)).toNumber():0;

/** Everything the account page needs: every stage's ledger, the active one, totals. */
export function accountStages(account:Pick<TradingAccount,'initialBalance'|'breakEvenBand'|'baselineBreakEven'|'riskMetric'>,trades:Trade[],stages:AccountStage[],withdrawals:Withdrawal[],today?:string){
 const ordered=sortStages(stages),byStage=tradesByStage(trades,ordered);
 const ledgers=ordered.map(stage=>({stage,ledger:stageLedger(stage,byStage.get(stage.id)!,withdrawals,stage.endedAt===null?today:undefined)}));
 const active=ledgers.find(l=>l.stage.endedAt===null)??ledgers.at(-1)??null;
 return {
  ledgers,active,
  withdrawn:{gross:sum(withdrawals.map(w=>w.grossProfitWithdrawn)).toNumber(),received:sum(withdrawals.map(w=>w.amountReceived)).toNumber(),count:withdrawals.length},
  statistics:(stageId:string|null)=>{
   const stage=ordered.find(s=>s.id===stageId);
   return stage?calculateAnalytics(byStage.get(stage.id)!,stageAccount(account,stage)):calculateAnalytics(trades,account);
  },
 };
}

/** Phase number of a stage key, or null for funded/breached. */
export const stagePhase=(stage:string)=>stage.startsWith('phase_')?Number(stage.slice(6)):null;
/** Where an account can go from its active stage, given how many phases it has. */
export function nextStages(active:Pick<AccountStage,'stage'>|null,phaseCount:number){
 if(!active||active.stage==='breached')return [] as string[];
 if(active.stage==='funded')return ['breached'];
 const phase=stagePhase(active.stage)!;
 return [phase<phaseCount?`phase_${phase+1}`:'funded','breached'];
}

/**
 * The funded header's figures (spec 2.1.4). The daily room today never exceeds what is left before the
 * max-loss floor; a burned stage has no live progress (null).
 */
export function headerFigures(stage:Pick<AccountStage,'stage'>,ledger:Pick<ReturnType<typeof stageLedger>,'target'|'loss'|'daily'|'tradingDays'|'minTradingDays'>|null){
 if(!ledger||stage.stage==='breached')return null;
 const dailyRoom=ledger.daily===null?null:Math.max(0,Math.min(ledger.daily.room,ledger.loss.room));
 return {
  target:ledger.target?{progressPct:ledger.target.progressPct,reachedPct:ledger.target.reachedPct,targetPct:ledger.target.targetPct,reached:ledger.target.reached}:null,
  loss:{usedPct:ledger.loss.usedPct,room:Math.max(0,ledger.loss.room),limit:ledger.loss.limit,breached:ledger.loss.breached},
  dailyRoom,
  days:ledger.minTradingDays===null||ledger.minTradingDays===undefined||ledger.minTradingDays===0?null:{done:ledger.tradingDays,required:ledger.minTradingDays,met:ledger.tradingDays>=ledger.minTradingDays},
 };
}
