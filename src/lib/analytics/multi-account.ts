import {D,mean,sum} from '../calculations/decimal';
import {calculateAnalytics,classify} from './journal';
import type {AccountRule,AccountStage,CountBy,Outcome,Period,Trade,TradingAccount,Withdrawal} from '@/types/trading';
import {stageLedger,tradesByStage} from './stages';

/**
 * Multi-account analytics.
 *
 * - An execution is one trade row on one account. An idea groups the
 *   executions of one decision (one per account).
 * - $ totals always sum executions. Counts, win rate and expectancy follow
 *   the "count by" choice so an idea run on 3 accounts counts once.
 * - R is normalized per account: P&L / (that account's starting balance x
 *   risk fraction). A $5K and a $20K account risking 0.5% are on one scale.
 */
type Closed = Exclude<Outcome,'open'>;
type AccountLike = Pick<TradingAccount,'id'|'initialBalance'|'breakEvenBand'|'defaultRiskPercent'>;

export interface Unit {
 key:string; ideaId:string; executions:Trade[]; accountIds:string[];
 usd:number; pct:number|null; r:number|null; outcome:Closed;
 date:string|null; tradeTime:string|null;
}

const finitePositive=(value:string|null|undefined)=>{
 if(value===null||value===undefined||String(value).trim()==='')return null;
 try{const d=new D(value);return d.isFinite()&&d.gt(0)?d:null;}catch{return null;}
};

/** Dollar value of 1R for this execution, or null when no risk is known. */
export function executionRisk(trade:Pick<Trade,'riskPercent'>,account:AccountLike){
 const initial=finitePositive(account.initialBalance),risk=finitePositive(trade.riskPercent)??finitePositive(account.defaultRiskPercent);
 return initial&&risk?initial.times(risk):null;
}
export function executionR(trade:Pick<Trade,'pnl'|'riskPercent'>,account:AccountLike){
 if(trade.pnl===null)return null;
 const risk=executionRisk(trade,account);
 return risk?new D(trade.pnl).div(risk).toNumber():null;
}
export function executionPct(trade:Pick<Trade,'pnl'>,account:AccountLike){
 const initial=finitePositive(account.initialBalance);
 return trade.pnl===null||!initial?null:new D(trade.pnl).div(initial).times(100).toNumber();
}

/** Chronological key: date, time, then per-account sequence. Undated trades sort last. */
export function chronological(a:Pick<Trade,'date'|'tradeTime'|'sequence'|'id'>,b:Pick<Trade,'date'|'tradeTime'|'sequence'|'id'>){
 const date=(a.date??'9999-12-31').localeCompare(b.date??'9999-12-31');if(date)return date;
 const time=(a.tradeTime??'99:99').localeCompare(b.tradeTime??'99:99');if(time)return time;
 return a.sequence-b.sequence||a.id.localeCompare(b.id);
}

/**
 * Idea outcome when executions may disagree: average R against the average
 * break-even band expressed in R. Without risk on every execution, fall back
 * to summed P&L against the summed $ bands.
 */
export function ideaOutcome(executions:Trade[],accounts:Map<string,AccountLike>):Closed{
 const closed=executions.filter(t=>t.pnl!==null);
 const risks=closed.map(t=>executionRisk(t,accounts.get(t.accountId)!));
 if(closed.length&&risks.every(Boolean)){
  const r=sum(closed.map((t,i)=>new D(t.pnl!).div(risks[i]!).toString())).div(closed.length);
  const band=sum(closed.map((t,i)=>new D(accounts.get(t.accountId)!.breakEvenBand).div(risks[i]!).toString())).div(closed.length);
  return r.gt(band)?'win':r.lt(band.negated())?'loss':'breakeven';
 }
 const pnl=sum(closed.map(t=>t.pnl!)),band=sum(closed.map(t=>accounts.get(t.accountId)!.breakEvenBand));
 return classify(pnl.toString(),band.toString()) as Closed;
}

/** Closed units (ideas or executions) in chronological order. Open executions are excluded. */
export function buildUnits(trades:Trade[],accounts:Map<string,AccountLike>,countBy:CountBy):Unit[]{
 const closed=trades.filter(t=>t.pnl!==null&&accounts.has(t.accountId)).sort(chronological);
 if(countBy==='execution')return closed.map(t=>{const account=accounts.get(t.accountId)!;return {
  key:t.id,ideaId:t.ideaId,executions:[t],accountIds:[t.accountId],usd:Number(t.pnl),
  pct:executionPct(t,account),r:executionR(t,account),outcome:classify(t.pnl,account.breakEvenBand) as Closed,date:t.date,tradeTime:t.tradeTime,
 };});
 const groups=new Map<string,Trade[]>();
 for(const t of closed){const list=groups.get(t.ideaId)||[];list.push(t);groups.set(t.ideaId,list);}
 return [...groups.entries()].map(([ideaId,executions])=>{
  const rs=executions.map(t=>executionR(t,accounts.get(t.accountId)!)),pcts=executions.map(t=>executionPct(t,accounts.get(t.accountId)!));
  return {
   key:ideaId,ideaId,executions,accountIds:executions.map(t=>t.accountId),usd:sum(executions.map(t=>t.pnl!)).toNumber(),
   pct:pcts.every(v=>v!==null)?mean(pcts as number[]):null,
   r:rs.some(v=>v!==null)?mean(rs.filter((v):v is number=>v!==null)):null,
   outcome:ideaOutcome(executions,accounts),date:executions[0].date,tradeTime:executions[0].tradeTime,
  };
 });
}

export function scopeCapital(accounts:AccountLike[]){return sum(accounts.map(a=>a.initialBalance)).toNumber();}

/** Headline numbers for the selected scope. */
export function summarizeScope(trades:Trade[],accounts:AccountLike[],countBy:CountBy){
 const byId=new Map(accounts.map(a=>[a.id,a])),units=buildUnits(trades,byId,countBy);
 const executions=trades.filter(t=>t.pnl!==null&&byId.has(t.accountId)),capital=scopeCapital(accounts);
 const wins=units.filter(u=>u.outcome==='win'),losses=units.filter(u=>u.outcome==='loss');
 const netUsd=sum(executions.map(t=>t.pnl!)).toNumber(),withR=units.filter(u=>u.r!==null);
 const positive=sum(units.filter(u=>u.usd>0).map(u=>u.usd)).toNumber(),negative=Math.abs(sum(units.filter(u=>u.usd<0).map(u=>u.usd)).toNumber());
 return {
  units:units.length,ideas:new Set(executions.map(t=>t.ideaId)).size,executions:executions.length,
  open:trades.filter(t=>t.pnl===null&&byId.has(t.accountId)).length,
  wins:wins.length,losses:losses.length,breakEven:units.length-wins.length-losses.length,
  winRate:wins.length+losses.length?wins.length/(wins.length+losses.length):null,
  net:{usd:netUsd,pct:capital>0?new D(netUsd).div(capital).times(100).toNumber():null,r:withR.length?sum(withR.map(u=>u.r!)).toNumber():null},
  expectancy:{usd:units.length?new D(netUsd).div(units.length).toNumber():null,pct:mean(units.flatMap(u=>u.pct===null?[]:[u.pct])),r:mean(withR.map(u=>u.r!))},
  averageWinR:mean(wins.flatMap(u=>u.r===null?[]:[u.r])),
  profitFactor:negative?positive/negative:null,
  unitsWithoutR:units.length-withR.length,capital,
 };
}
export type ScopeSummary=ReturnType<typeof summarizeScope>;

/** Rules in force: the active stage's when the account tracks stages, else the configured ones. */
export const activeRule=(account:Pick<TradingAccount,'accountType'|'currentPhase'|'rules'>&{activeStage?:AccountStage|null}):AccountRule|null=>{
 const stage=account.activeStage;
 if(stage)return stage.stage==='breached'?null:{phaseNumber:stage.stage.startsWith('phase_')?Number(stage.stage.slice(6)):null,profitTarget:stage.profitTargetPct??'',maxLossLimit:stage.maxLossPct,dailyLossLimit:stage.dailyLossPct??stage.maxLossPct,drawdownType:stage.drawdownType};
 return account.accountType==='challenge'
  ?account.rules.find(rule=>rule.phaseNumber===account.currentPhase)||null
  :account.accountType==='funded'?account.rules.find(rule=>rule.phaseNumber===null)||null:null;
};

/**
 * Distance to the account's max-loss floor. Static: starting balance - limit.
 * Trailing: peak closing balance - limit, locked once it reaches the starting balance.
 */
export function lossRoom(trades:Trade[],account:Pick<TradingAccount,'initialBalance'|'accountType'|'currentPhase'|'rules'>){
 const rule=activeRule(account);if(!rule)return null;
 const initial=new D(account.initialBalance),limit=initial.times(rule.maxLossLimit).div(100);
 let balance=initial,peak=initial;
 for(const t of trades.filter(t=>t.pnl!==null).sort(chronological)){balance=balance.plus(t.pnl!);peak=D.max(peak,balance);}
 const floor=rule.drawdownType==='trailing'?D.min(peak.minus(limit),initial):initial.minus(limit);
 const room=balance.minus(floor);
 return {
  limit:limit.toNumber(),floor:floor.toNumber(),room:room.toNumber(),
  roomPctOfSize:room.div(initial).times(100).toNumber(),
  usedPct:limit.isZero()?0:D.max(0,D.min(100,limit.minus(room).div(limit).times(100))).toNumber(),
  breached:room.lte(0),
 };
}

/**
 * Per-account row. `trades` drive ops, win rate and result (they may be
 * period-filtered); `lifetime` drives balance, target progress and loss room.
 */
export function accountBreakdown(trades:Trade[],account:TradingAccount,lifetime:Trade[]=trades,stageData?:{stages:AccountStage[];withdrawals:Withdrawal[];today?:string}){
 const own=trades.filter(t=>t.accountId===account.id),closed=own.filter(t=>t.pnl!==null);
 const ownLifetime=lifetime.filter(t=>t.accountId===account.id),lifetimeNet=sum(ownLifetime.filter(t=>t.pnl!==null).map(t=>t.pnl!));
 const outcomes=closed.map(t=>classify(t.pnl,account.breakEvenBand)),wins=outcomes.filter(o=>o==='win').length,losses=outcomes.filter(o=>o==='loss').length;
 const net=sum(closed.map(t=>t.pnl!)),initial=new D(account.initialBalance),netPct=net.div(initial).times(100).toNumber();
 const rs=closed.flatMap(t=>{const r=executionR(t,account);return r===null?[]:[r];});
 const rule=activeRule(account),target=rule?.profitTarget?Number(rule.profitTarget):null;
 const row={
  accountId:account.id,ops:closed.length,open:own.length-closed.length,
  winRate:wins+losses?wins/(wins+losses):null,
  net:{usd:net.toNumber(),pct:netPct,r:rs.length?sum(rs).toNumber():null},
  balance:initial.plus(lifetimeNet).toNumber(),
  target:target===null||!rule?.profitTarget?null:{targetPct:target,progressPct:Math.max(0,Math.min(100,target>0?lifetimeNet.div(initial).times(100).toNumber()/target*100:0)),reachedPct:lifetimeNet.div(initial).times(100).toNumber()},
  loss:lossRoom(ownLifetime,account),
  withdrawn:null as number|null,
 };
 // With stages, balance, target and limits belong to the active stage.
 const stages=stageData?.stages.filter(st=>st.accountId===account.id)||[],active=stages.find(st=>st.endedAt===null);
 if(!active)return row;
 const ledger=stageLedger(active,tradesByStage(ownLifetime,stages).get(active.id)!,stageData!.withdrawals,stageData!.today);
 const withdrawals=stageData!.withdrawals.filter(w=>w.accountId===account.id);
 return {...row,balance:ledger.balance,target:ledger.target,loss:active.stage==='breached'?null:ledger.loss,
  withdrawn:withdrawals.length?withdrawals.reduce((total,w)=>total+Number(w.amountReceived),0):null};
}
export type AccountBreakdown=ReturnType<typeof accountBreakdown>;

/** The account that has used the largest share of its max-loss limit. */
export function closestToLimit(rows:AccountBreakdown[]){
 return rows.filter(r=>r.loss).sort((a,b)=>b.loss!.usedPct-a.loss!.usedPct||a.loss!.room-b.loss!.room)[0]??null;
}

export interface CurveTrade {ideaId:string;tradeId:string;symbol:string;instrumentId:string|null;direction:Trade['direction'];time:string|null;usd:number;r:number|null;executions:{accountId:string;tradeId:string;usd:number;r:number|null}[]}
export interface CurvePoint {label:string;date:string|null;values:Record<string,{usd:number;pct:number;r:number}>;trade?:CurveTrade;index?:number}
/** Cumulative curve in $, % and R: one series per account plus "total". */
export function combinedCurve(trades:Trade[],accounts:TradingAccount[],countBy:CountBy,maxPoints=1500):CurvePoint[]{
 const byId=new Map(accounts.map(a=>[a.id,a])),units=buildUnits(trades,byId,countBy),capital=new D(scopeCapital(accounts));
 const running=new Map(accounts.map(a=>[a.id,{usd:new D(0),r:new D(0)}])),total={usd:new D(0),r:new D(0)};
 const snapshot=(label:string,date:string|null):CurvePoint=>{
  const values:CurvePoint['values']={total:{usd:total.usd.toNumber(),pct:capital.gt(0)?total.usd.div(capital).times(100).toNumber():0,r:total.r.toNumber()}};
  for(const a of accounts){const v=running.get(a.id)!;values[a.id]={usd:v.usd.toNumber(),pct:v.usd.div(a.initialBalance).times(100).toNumber(),r:v.r.toNumber()};}
  return {label,date,values};
 };
 const points=[snapshot('Start',null)];
 units.forEach((unit,index)=>{
  for(const t of unit.executions){const v=running.get(t.accountId)!;v.usd=v.usd.plus(t.pnl!);const r=executionR(t,byId.get(t.accountId)!);if(r!==null)v.r=v.r.plus(r);}
  total.usd=total.usd.plus(unit.usd);if(unit.r!==null)total.r=total.r.plus(unit.r);
  const first=unit.executions[0];
  points.push({...snapshot(unit.date??`#${index+1}`,unit.date),index:index+1,trade:{ideaId:unit.ideaId,tradeId:first.id,symbol:first.symbol,instrumentId:first.instrumentId??null,direction:first.direction,time:unit.tradeTime,usd:unit.usd,r:unit.r,
   executions:unit.executions.map(t=>({accountId:t.accountId,tradeId:t.id,usd:Number(t.pnl),r:executionR(t,byId.get(t.accountId)!)}))}});
 });
 if(points.length<=maxPoints)return points;
 const step=(points.length-1)/(maxPoints-1);
 return Array.from({length:maxPoints},(_,i)=>points[Math.round(i*step)]);
}

/** Most recent ideas (always grouped by idea) with the accounts they ran on. */
export function latestIdeas(trades:Trade[],accounts:TradingAccount[],limit=6){
 const byId=new Map(accounts.map(a=>[a.id,a])),groups=new Map<string,Trade[]>();
 for(const t of [...trades].filter(t=>byId.has(t.accountId)).sort(chronological)){const list=groups.get(t.ideaId)||[];list.push(t);groups.set(t.ideaId,list);}
 return [...groups.values()].slice(-limit).reverse().map(executions=>{
  const closed=executions.filter(t=>t.pnl!==null),first=executions[0];
  const rs=closed.flatMap(t=>{const r=executionR(t,byId.get(t.accountId)!);return r===null?[]:[r];});
  return {
   ideaId:first.ideaId,tradeId:first.id,symbol:first.symbol,direction:first.direction,date:first.date,tradeTime:first.tradeTime,strategy:first.strategy,
   accountIds:executions.map(t=>t.accountId),open:closed.length<executions.length,
   usd:closed.length?sum(closed.map(t=>t.pnl!)).toNumber():null,r:rs.length?mean(rs):null,
  };
 });
}

/**
 * Statistics for a scope in the existing Analytics shape. One account keeps
 * the exact single-account (workbook parity) calculation. Several accounts
 * become units on combined starting capital, with per-account outcomes and R.
 */
export function scopedAnalytics(trades:Trade[],accounts:TradingAccount[],countBy:CountBy){
 if(accounts.length===1)return calculateAnalytics(trades.filter(t=>t.accountId===accounts[0].id),accounts[0]);
 const byId=new Map(accounts.map(a=>[a.id,a])),units=buildUnits(trades,byId,countBy),info=new Map<string,Unit>();
 const synthetic:Trade[]=units.map((unit,index)=>{
  info.set(unit.key,unit);const first=unit.executions[0];
  return {...first,id:unit.key,sequence:index+1,pnl:String(unit.usd),
   grossPnl:sum(unit.executions.map(t=>t.grossPnl??t.pnl!)).toString(),commission:sum(unit.executions.map(t=>t.commission||'0')).toString(),riskPercent:null};
 });
 const open=trades.filter(t=>t.pnl===null&&byId.has(t.accountId));
 const openUnits=countBy==='idea'?[...new Map(open.filter(t=>!info.has(t.ideaId)).map(t=>[t.ideaId,t])).values()]:open;
 synthetic.push(...openUnits.map((t,i)=>({...t,sequence:units.length+i+1})));
 return calculateAnalytics(synthetic,{initialBalance:String(scopeCapital(accounts)),breakEvenBand:'0',baselineBreakEven:false,riskMetric:'planned'},{
  outcome:t=>info.get(t.id)!.outcome,realizedR:t=>info.get(t.id)?.r??null,
 });
}

/** Inclusive date bounds for a period, from the user's local "today". */
export function periodBounds(period:Period,today:string):{from:string|null;to:string|null}{
 if(period==='all')return {from:null,to:null};
 if(period==='month')return {from:`${today.slice(0,7)}-01`,to:today};
 if(period==='ytd')return {from:`${today.slice(0,4)}-01-01`,to:today};
 const date=new Date(`${today}T12:00:00Z`);date.setUTCDate(date.getUTCDate()-29);
 return {from:date.toISOString().slice(0,10),to:today};
}
export function inPeriod(trade:Pick<Trade,'date'>,bounds:{from:string|null;to:string|null}){
 if(!bounds.from&&!bounds.to)return true;
 if(!trade.date)return false;
 return (!bounds.from||trade.date>=bounds.from)&&(!bounds.to||trade.date<=bounds.to);
}

/**
 * Suggest executions that look like one idea copied across accounts: same
 * day, instrument and direction, entry within `windowMinutes`, different
 * accounts. Suggestions only; nothing is linked until the user confirms.
 */
export function suggestExecutionLinks(trades:Trade[],windowMinutes=10){
 const ideaSize=new Map<string,number>();
 for(const t of trades)ideaSize.set(t.ideaId,(ideaSize.get(t.ideaId)||0)+1);
 const minutes=(time:string|null)=>time?Number(time.slice(0,2))*60+Number(time.slice(3,5)):null;
 const groups=new Map<string,Trade[]>();
 for(const t of trades){
  if(!t.date||!t.symbol.trim()||ideaSize.get(t.ideaId)!==1)continue;
  const key=`${t.date}|${t.symbol.toUpperCase().replace(/[^A-Z0-9]/g,'')}|${t.direction}`;
  const list=groups.get(key)||[];list.push(t);groups.set(key,list);
 }
 const suggestions:{tradeIds:string[];accountIds:string[];symbol:string;date:string;tradeTime:string|null;direction:Trade['direction'];usd:number|null}[]=[];
 for(const list of groups.values()){
  const remaining=[...list].sort(chronological);
  while(remaining.length){
   const first=remaining.shift()!,start=minutes(first.tradeTime),cluster=[first];
   for(let i=0;i<remaining.length;){
    const candidate=remaining[i],time=minutes(candidate.tradeTime);
    const close=start===null||time===null?start===time:Math.abs(time-start)<=windowMinutes;
    if(close&&!cluster.some(t=>t.accountId===candidate.accountId)){cluster.push(candidate);remaining.splice(i,1);}else i++;
   }
   if(cluster.length>1){
    const closed=cluster.filter(t=>t.pnl!==null);
    suggestions.push({tradeIds:cluster.map(t=>t.id),accountIds:cluster.map(t=>t.accountId),symbol:first.symbol,date:first.date!,tradeTime:first.tradeTime,direction:first.direction,usd:closed.length?sum(closed.map(t=>t.pnl!)).toNumber():null});
   }
  }
 }
 return suggestions.sort((a,b)=>b.date.localeCompare(a.date)||(b.tradeTime??'').localeCompare(a.tradeTime??''));
}
