import {z} from 'zod';
import {realizedR} from '../analytics/risk';
import {drawdownKind} from '../analytics/drawdown';
import type {FirmTemplate,Trade,TradingAccount} from '@/types/trading';
import type {FundingInput,FundingPhase} from './funding';

/** Realized R of the closed trades whose risk is known (spec 3.2: "Mis trades"). Trades without a known risk are counted, not guessed. */
export function rSample(trades:Pick<Trade,'pnl'|'riskPercent'|'entryPrice'|'stopPrice'|'lots'|'commission'|'symbol'>[],account:Pick<TradingAccount,'initialBalance'|'defaultRiskPercent'>){
 const closed=trades.filter(t=>t.pnl!==null),values:number[]=[];let withoutR=0;
 for(const t of closed){const r=realizedR(t as never,account as never);if(r===null||!Number.isFinite(r))withoutR++;else values.push(Math.round(r*10000)/10000);}
 return {values,closed:closed.length,withoutR};
}

const dd=z.enum(['static','trailing_eod','trailing_intraday']);
const pct=(min:number,max:number)=>z.number().min(min).max(max);
export const fundingPhaseSchema=z.object({targetPct:pct(0.01,100),maxLossPct:pct(0.01,100),dailyLossPct:pct(0.01,100).nullable(),drawdown:dd,minDays:z.number().int().min(0).max(365),maxDays:z.number().int().min(1).max(365).nullable()});
/** A saved scenario: everything but the R sample (a "Mis trades" scenario reloads the trades of its account). */
export const fundingScenarioSchema=z.object({
 version:z.literal(1),source:z.enum(['trades','manual']),accountId:z.string().max(40).nullable(),templateId:z.string().max(60).nullable(),
 winRate:pct(0,1),avgWinR:z.number().min(0).max(100),avgLossR:z.number().min(0).max(100),
 riskPct:pct(0.01,10),tradesPerDayAvg:z.number().min(0.1).max(20),tradesPerDayMax:z.number().int().min(1).max(20),
 accountSize:z.number().positive().max(1e9),phases:z.array(fundingPhaseSchema).min(1).max(2),
 funded:z.object({maxLossPct:pct(0.01,100),dailyLossPct:pct(0.01,100).nullable(),drawdown:dd,splitPct:pct(1,100),payoutEveryDays:z.union([z.literal(14),z.literal(30)]),firstPayoutDays:z.number().int().min(0).max(365)}),
 fee:z.number().min(0).max(1e6),budget:z.number().min(0).max(1e8),seed:z.number().int().min(0).max(4294967295),
}).refine(v=>v.tradesPerDayAvg<=v.tradesPerDayMax,{message:'The average trades per day cannot be above the maximum.',path:['tradesPerDayAvg']});
export type FundingScenario=z.infer<typeof fundingScenarioSchema>;
export const SIM_PATHS=10000,SIM_FUNDED_MONTHS=3;

export function defaultScenario(account?:Pick<TradingAccount,'id'|'initialBalance'|'defaultRiskPercent'>|null):FundingScenario{
 const risk=account?.defaultRiskPercent?Number(account.defaultRiskPercent)*100:1;
 return {version:1,source:'trades',accountId:account?.id??null,templateId:null,winRate:.5,avgWinR:1.5,avgLossR:1,
  riskPct:Math.min(10,Math.max(0.01,Math.round(risk*100)/100)),tradesPerDayAvg:2,tradesPerDayMax:4,accountSize:account?Number(account.initialBalance):10000,
  phases:[{targetPct:8,maxLossPct:10,dailyLossPct:5,drawdown:'static',minDays:0,maxDays:null},{targetPct:5,maxLossPct:10,dailyLossPct:5,drawdown:'static',minDays:0,maxDays:null}],
  funded:{maxLossPct:10,dailyLossPct:5,drawdown:'static',splitPct:80,payoutEveryDays:14,firstPayoutDays:14},fee:100,budget:300,seed:20261222};
}
/** A firm template's rules on top of a scenario (account size and the trader's own inputs stay). */
export function applyTemplate(s:FundingScenario,t:FirmTemplate):FundingScenario{
 const phase=(p:FirmTemplate['phases'][number]):FundingPhase=>({targetPct:p.profitTargetPct??8,maxLossPct:p.maxLossPct,dailyLossPct:p.dailyLossPct,drawdown:drawdownKind(p.drawdownType),minDays:p.minTradingDays??0,maxDays:null});
 return {...s,templateId:t.id,phases:t.phases.slice(0,2).map(phase),
  funded:{...s.funded,maxLossPct:t.funded.maxLossPct,dailyLossPct:t.funded.dailyLossPct,drawdown:drawdownKind(t.funded.drawdownType),splitPct:t.funded.profitSplitPct??s.funded.splitPct}};
}
/** Engine input from a scenario and the R sample. */
export const engineInput=(s:FundingScenario,sample:number[]):FundingInput=>({...s,source:s.source==='trades'&&sample.length?'trades':'manual',sample,paths:SIM_PATHS,fundedMonths:SIM_FUNDED_MONTHS});

/**
 * Saved Monte Carlo and bankroll scenarios (before Part 3) open in the simulator. The stored rows are never
 * rewritten; they are read and converted here.
 * Monte Carlo: win probability / reward:risk / risk / target / max drawdown / trades → manual mode, one phase,
 * one trade a day for at most `trades` days. Bankroll: account size, fee, budget.
 */
export function fromLegacy(kind:string,raw:unknown):FundingScenario|null{
 const base=defaultScenario(null);
 if(kind==='simulation'){
  const r=z.object({winProbability:z.number(),rewardRisk:z.number(),riskPercent:z.number(),target:z.number(),maxDrawdown:z.number(),trades:z.number(),trailing:z.boolean(),seed:z.number(),initialBalance:z.number()}).safeParse(raw);
  if(!r.success)return null;const m=r.data;
  return fundingScenarioSchema.parse({...base,source:'manual',winRate:m.winProbability,avgWinR:m.rewardRisk,avgLossR:1,riskPct:Math.min(10,Math.max(0.01,m.riskPercent*100)),tradesPerDayAvg:1,tradesPerDayMax:1,
   accountSize:m.initialBalance,phases:[{targetPct:Math.min(100,m.target*100),maxLossPct:Math.min(100,m.maxDrawdown*100),dailyLossPct:null,drawdown:m.trailing?'trailing_intraday':'static',minDays:0,maxDays:Math.min(365,Math.max(1,Math.round(m.trades)))}],
   fee:0,budget:0,seed:Math.max(0,Math.round(m.seed))>>>0});
 }
 if(kind==='bankroll'){
  const r=z.object({accountSize:z.number(),accounts:z.number(),accountCost:z.number(),passRate:z.number()}).safeParse(raw);
  if(!r.success)return null;
  return fundingScenarioSchema.parse({...base,accountSize:r.data.accountSize,fee:r.data.accountCost,budget:r.data.accounts*r.data.accountCost});
 }
 if(kind==='funding'){const r=fundingScenarioSchema.safeParse(raw);return r.success?r.data:null;}
 return null;
}
