import { D, mean, ratio, sum } from '../calculations/decimal';
import type { Outcome, Trade, TradingAccount } from '@/types/trading';
import { plannedR as plannedRFor, realizedR as realizedRFor } from './risk';

export function classify(pnl: string | number | null, band: string | number): Outcome {
 if (pnl === null) return 'open';
 const p = new D(pnl), b = new D(band);
 return p.gt(b) ? 'win' : p.lt(b.negated()) ? 'loss' : 'breakeven';
}

/** Average P&L of classified wins divided by 1% of the account's opening balance. */
export function calculateWinningRiskReward(
 trades: Pick<Trade,'pnl'>[],
 openingBalance: string | number | null | undefined,
 breakEvenBand: string | number,
) {
 if (openingBalance===null||openingBalance===undefined||String(openingBalance).trim()==='') return null;
 try {
  const initial=new D(openingBalance);
  if(!initial.isFinite()||initial.lte(0))return null;
  const wins=trades.filter(trade=>trade.pnl!==null&&classify(trade.pnl,breakEvenBand)==='win');
  if(!wins.length)return null;
  const value=sum(wins.map(trade=>trade.pnl!)).div(wins.length).div(initial.times('0.01'));
  return value.isFinite()?value.toNumber():null;
 } catch {
  return null;
 }
}

/** Optional overrides for combined (multi-account) analytics. */
export interface AnalyticsOptions {
 outcome?: (trade: Trade) => Exclude<Outcome,'open'>;
 realizedR?: (trade: Trade) => number | null;
 /** Equity just before the first trade in view (a filtered period): drawdown starts from it. Defaults to the starting balance. */
 openingEquity?: string | number;
}

/**
 * Account statistics. Returns are on starting capital; drawdown is peak-to-trough on equity
 * (redesign step 4: replaces the workbook's "points of starting capital"). See docs/IMPLEMENTATION.md.
 */
export function calculateAnalytics(trades: Trade[], account: Pick<TradingAccount,'initialBalance'|'breakEvenBand'|'baselineBreakEven'|'riskMetric'>&{defaultRiskPercent?:string|null;riskBalance?:string}, options: AnalyticsOptions = {}) {
 const initial = new D(account.initialBalance);
 if (!initial.isFinite() || initial.lte(0)) throw new Error('Initial balance must be positive.');
 const ordered = [...trades].sort((a,b)=>a.sequence-b.sequence);
 const completed = ordered.filter(t=>t.pnl !== null);
 const outcomeOf = (t: Trade) => options.outcome ? options.outcome(t) : classify(t.pnl,account.breakEvenBand) as Exclude<Outcome,'open'>;
 const wins = completed.filter(t=>outcomeOf(t)==='win');
 const losses = completed.filter(t=>outcomeOf(t)==='loss');
 const breakEven = completed.filter(t=>outcomeOf(t)==='breakeven');
 const totalOf = (ts: Trade[]) => sum(ts.map(t=>t.pnl!)).toNumber();
 const net = sum(completed.map(t=>t.pnl!));
 const totalGrossResult=sum(completed.map(t=>t.grossPnl??t.pnl!)).toNumber();
 const totalCommissions=sum(completed.map(t=>t.commission||'0')).toNumber();
 // Drawdown % = (equity − previous equity peak) ÷ previous equity peak × 100, over the trades in view,
 // starting from the equity just before them. The money amount is kept for the recovery factor.
 const opening = options.openingEquity!==undefined&&new D(options.openingEquity).gt(0) ? new D(options.openingEquity) : initial;
 let cumulative = new D(0), peakEquity = opening, maxDrawdown = new D(0), maxDrawdownAmount = new D(0);
 const equity = [{sequence:0, label:'Start', balance:initial.toNumber(), pnl:0, growth:0, drawdown:0, date:null as string|null}];
 for (const trade of completed) {
  cumulative = cumulative.plus(trade.pnl!);
  const current = opening.plus(cumulative);
  peakEquity = D.max(peakEquity, current);
  const amount = current.minus(peakEquity);
  const drawdown = peakEquity.gt(0) ? amount.div(peakEquity).times(100) : new D(0);
  maxDrawdown = D.min(maxDrawdown,drawdown);maxDrawdownAmount = D.min(maxDrawdownAmount,amount);
  equity.push({sequence:trade.sequence,label:`#${trade.sequence}`,balance:initial.plus(cumulative).toNumber(),pnl:Number(trade.pnl),growth:cumulative.div(initial).times(100).toNumber(),drawdown:drawdown.toNumber(),date:trade.date});
 }
 const positive = completed.filter(t=>new D(t.pnl!).gt(0));
 const negative = completed.filter(t=>new D(t.pnl!).lt(0));
 const grossProfit = totalOf(positive), grossLoss = Math.abs(totalOf(negative));
 const realizedR = options.realizedR
  ? completed.flatMap(t=>{const r=options.realizedR!(t);return r===null?[]:[r];})
  : completed.flatMap(t=>{
     // The one definition of R (./risk): stop, else recorded risk %, else the account default; without any there is no R.
     const r=realizedRFor(t,{initialBalance:account.riskBalance??account.initialBalance,defaultRiskPercent:account.defaultRiskPercent??null});
     return r===null?[]:[r];
    });
 let currentWin=0,currentLoss=0,maxWin=0,maxLoss=0;
 const winStreaks:number[]=[],lossStreaks:number[]=[];
 for(const trade of completed) {
  const outcome=outcomeOf(trade);
  if(outcome==='win'){if(currentLoss)lossStreaks.push(currentLoss);currentLoss=0;maxWin=Math.max(maxWin,++currentWin);}
  else if(outcome==='loss'){if(currentWin)winStreaks.push(currentWin);currentWin=0;maxLoss=Math.max(maxLoss,++currentLoss);}
  else {if(currentWin)winStreaks.push(currentWin);if(currentLoss)lossStreaks.push(currentLoss);currentWin=0;currentLoss=0;}
 }
 if(currentWin)winStreaks.push(currentWin);if(currentLoss)lossStreaks.push(currentLoss);
 const grouped = new Map<string,{symbol:string;win:number;loss:number;breakeven:number;net:number;count:number}>();
 const monthly = new Map<string,{month:string;profit:number;loss:number;net:number}>();
 for(const t of completed){
  const key=t.symbol||'Unspecified',outcome=outcomeOf(t);
  const group=grouped.get(key)||{symbol:key,win:0,loss:0,breakeven:0,net:0,count:0};
  group[outcome]++;group.count++;group.net=new D(group.net).plus(t.pnl!).toNumber();grouped.set(key,group);
  if(t.date){const month=t.date.slice(0,7),m=monthly.get(month)||{month,profit:0,loss:0,net:0}; const p=Number(t.pnl);m.profit=new D(m.profit).plus(Math.max(p,0)).toNumber();m.loss=new D(m.loss).plus(Math.min(p,0)).toNumber();m.net=new D(m.net).plus(p).toNumber();monthly.set(month,m);}
 }
 const averageWin=mean(wins.map(t=>t.pnl!));
 const worksheetBreakEvenCount=breakEven.length+(account.baselineBreakEven?1:0);
 return {
  total:completed.length,open:ordered.length-completed.length,wins:wins.length,losses:losses.length,breakEven:breakEven.length,
  winRate:wins.length+losses.length ? wins.length/(wins.length+losses.length) : 0,
  lossRate:completed.length?losses.length/completed.length:0,breakEvenRate:completed.length?breakEven.length/completed.length:0,
  netProfit:net.toNumber(),totalGrossResult,totalCommissions,balance:initial.plus(net).toNumber(),roi:net.div(initial).times(100).toNumber(),
  winTotal:totalOf(wins),lossTotal:totalOf(losses),breakEvenTotal:totalOf(breakEven),
  averageWin,averageLoss:mean(losses.map(t=>t.pnl!)),averageBreakEven:mean(breakEven.map(t=>t.pnl!)),
  // Planned R only from a valid stop and take profit (./risk); null when no trade has one, so it is hidden.
  averagePlannedR:(()=>{const v=ordered.flatMap(t=>{const p=plannedRFor(t);return p===null?[]:[p];});return v.length?v.reduce((a,b)=>a+b,0)/v.length:null;})(),
  averageDuration:mean(ordered.flatMap(t=>t.duration===null?[]:[t.duration])),
  worksheetRisk:account.riskMetric==='average-win'?(averageWin===null?null:ratio(averageWin,60)):mean(ordered.flatMap(t=>t.rewardRisk===null?[]:[t.rewardRisk])),
  worksheetBreakEvenCount,worksheetBreakEvenAverage:ratio(totalOf(breakEven),worksheetBreakEvenCount),
  grossProfit,grossLoss,profitFactor:ratio(grossProfit,grossLoss),riskReward:options.realizedR?mean(wins.flatMap(t=>{const r=options.realizedR!(t);return r===null?[]:[r];})):calculateWinningRiskReward(completed,account.initialBalance,account.breakEvenBand),expectancy:ratio(net.toNumber(),completed.length),
  largestWin:positive.length?Math.max(...positive.map(t=>Number(t.pnl))):null,
  largestLoss:negative.length?Math.min(...negative.map(t=>Number(t.pnl))):null,
  averageR:mean(realizedR),totalR:sum(realizedR).toNumber(),maxDrawdown:maxDrawdown.toNumber(),
  maxDrawdownAmount:maxDrawdownAmount.toNumber(),
  currentDrawdown:equity.at(-1)!.drawdown,recoveryFactor:ratio(net.toNumber(),maxDrawdownAmount.abs().toNumber()),
  // Payoff ratio: average winning trade ÷ |average losing trade| (always positive).
  payoffRatio:(()=>{const w=averageWin,l=mean(losses.map(t=>t.pnl!));return w===null||l===null||l===0?null:Math.abs(w/l);})(),
  maxWinStreak:maxWin,maxLossStreak:maxLoss,averageWinStreak:mean(winStreaks),averageLossStreak:mean(lossStreaks),
  equity,bySymbol:[...grouped.values()],monthly:[...monthly.values()].sort((a,b)=>a.month.localeCompare(b.month)),
  undated:completed.filter(t=>!t.date).length,
 };
}
export type Analytics=ReturnType<typeof calculateAnalytics>;
