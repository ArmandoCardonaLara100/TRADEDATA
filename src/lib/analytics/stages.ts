import {D,sum} from '../calculations/decimal';
import {calculateAnalytics} from './journal';
import type {AccountStage,Trade,TradingAccount,Withdrawal} from '@/types/trading';

/**
 * Account stages (phase 1, phase 2, funded, breached) and withdrawals.
 *
 * - A trade belongs to the stage whose window contains its date and time
 *   (wall clock, like the journal). Trades before the first stage, or
 *   without a date, belong to the first stage. Nothing is ever moved.
 * - Each stage starts at its own starting balance. A withdrawal that resets
 *   the balance re-anchors it (and the trailing peak) at the stage's starting
 *   balance; otherwise the withdrawn profit is subtracted.
 */
const normalize=(value:string)=>{const [date,time='00:00:00']=value.trim().split(/[ T]/);return `${date} ${time.length===5?`${time}:00`:time.slice(0,8)}`;};
export function tradeMoment(trade:Pick<Trade,'date'|'tradeTime'>){return trade.date?normalize(`${trade.date} ${trade.tradeTime||'00:00:00'}`):null;}
export const sortStages=(stages:AccountStage[])=>[...stages].sort((a,b)=>a.stageOrder-b.stageOrder);

export function stageOfTrade(trade:Pick<Trade,'date'|'tradeTime'>,stages:AccountStage[]){
 const ordered=sortStages(stages),moment=tradeMoment(trade);
 if(!ordered.length)return null;
 if(!moment)return ordered[0];
 let found=ordered[0];
 for(const stage of ordered)if(normalize(stage.startedAt)<=moment)found=stage;
 return found;
}
export function tradesByStage(trades:Trade[],stages:AccountStage[]){
 const map=new Map(stages.map(s=>[s.id,[] as Trade[]]));
 for(const trade of trades){const stage=stageOfTrade(trade,stages);if(stage)map.get(stage.id)!.push(trade);}
 return map;
}

export interface LedgerPoint {at:string|null;balance:number;kind:'start'|'trade'|'withdrawal';label:string}
/** Running balance of one stage, its limits and the money taken out. */
export function stageLedger(stage:AccountStage,trades:Trade[],withdrawals:Withdrawal[],today?:string){
 const starting=new D(stage.startingBalance);
 type Event={at:string|null;order:number;trade?:Trade;withdrawal?:Withdrawal};
 const events:Event[]=[
  ...trades.filter(t=>t.pnl!==null).map((t):Event=>({at:tradeMoment(t),order:0,trade:t})),
  ...withdrawals.filter(w=>w.stageId===stage.id).map((w):Event=>({at:normalize(w.withdrawnAt),order:1,withdrawal:w})),
 ].sort((a,b)=>(a.at??'0000').localeCompare(b.at??'0000')||a.order-b.order||(a.trade&&b.trade?a.trade.sequence-b.trade.sequence:0));
 let balance=starting,peak=starting,anchor=starting;
 const points:LedgerPoint[]=[{at:normalize(stage.startedAt),balance:starting.toNumber(),kind:'start',label:normalize(stage.startedAt).slice(0,10)}];
 for(const event of events){
  if(event.trade){balance=balance.plus(event.trade.pnl!);peak=D.max(peak,balance);points.push({at:event.at,balance:balance.toNumber(),kind:'trade',label:event.trade.date??''});}
  else if(event.withdrawal){
   const w=event.withdrawal;
   if(w.resetsBalance){balance=starting;peak=starting;anchor=starting;}
   else{balance=balance.minus(w.grossProfitWithdrawn);anchor=balance;}
   points.push({at:event.at,balance:balance.toNumber(),kind:'withdrawal',label:w.date});
  }
 }
 const closed=trades.filter(t=>t.pnl!==null),net=sum(closed.map(t=>t.pnl!));
 const own=withdrawals.filter(w=>w.stageId===stage.id);
 const limit=starting.times(stage.maxLossPct).div(100);
 const floor=stage.drawdownType==='trailing'?D.min(peak.minus(limit),starting):starting.minus(limit);
 const room=balance.minus(floor);
 const target=stage.profitTargetPct===null?null:Number(stage.profitTargetPct),netPct=net.div(starting).times(100).toNumber();
 const dailyLimit=stage.dailyLossPct===null?null:starting.times(stage.dailyLossPct).div(100);
 const todayNet=today?sum(closed.filter(t=>t.date===today).map(t=>t.pnl!)):new D(0);
 const profitAvailable=D.max(0,balance.minus(anchor));
 return {
  stageId:stage.id,points,operations:closed.length,open:trades.length-closed.length,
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
   return stage?calculateAnalytics(byStage.get(stage.id)!,{...account,initialBalance:stage.startingBalance}):calculateAnalytics(trades,account);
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
