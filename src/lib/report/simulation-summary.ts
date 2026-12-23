import type {SimulationResult} from '@/types/trading';
import type {FundingSummary,SimulationSummary} from './journal-model';
import type {FundingResult} from '@/lib/simulation/funding';
import type {FundingScenario} from '@/lib/simulation/funding-input';
export {fundingSummarySchema} from './journal-model';

/** Where the browser keeps the latest Monte Carlo run for the PDF (the server never stores it). */
export const LAST_SIMULATION_KEY='tradedata:last-simulation';

/** A compact copy of a simulation for the PDF: inputs, results and up to 40 paths of 120 points. */
export function summarizeSimulation(r:SimulationResult,ranAt=new Date()):SimulationSummary{
 const {seed:_seed,...input}=r.input;void _seed;
 const thin=(values:number[])=>{if(values.length<=120)return values;const step=(values.length-1)/119;return Array.from({length:120},(_,i)=>values[Math.round(i*step)]);};
 return {input,passRate:r.passRate,failRate:r.failRate,unresolvedRate:r.unresolvedRate,medianReturn:r.medianReturn,meanReturn:r.meanReturn,bestReturn:r.bestReturn,worstReturn:r.worstReturn,
  probabilityProfit:r.probabilityProfit,maxDrawdown:r.maxDrawdown,total:r.total,paths:r.paths.slice(0,40).map(p=>thin(p.values)),ranAt:ranAt.toISOString()};
}

/** Where the browser keeps the latest Simulador de fondeo run for the PDF (the server never stores it). */
export const LAST_FUNDING_KEY='tradedata:last-funding';
/** A compact copy of a funding run for the PDF: inputs, rates and the fan chart (5 / 50 / 95 %). No money. */
export function summarizeFunding(s:FundingScenario,r:FundingResult,ranAt=new Date()):FundingSummary{
 return {kind:'funding',source:r.sampleSize>0?'trades':'manual',sampleSize:r.sampleSize,winRate:s.winRate,avgWinR:s.avgWinR,avgLossR:s.avgLossR,riskPct:s.riskPct,
  tradesPerDayAvg:s.tradesPerDayAvg,tradesPerDayMax:s.tradesPerDayMax,phases:s.phases.map(p=>({...p})),paths:r.paths,pPass:r.pPass,ci:r.ci,reasons:{...r.reasons},
  medianDaysToPass:r.medianDaysToPass,fan:r.fan.slice(0,160).map(f=>({day:f.day,p5:f.p5,p50:f.p50,p95:f.p95})),ranAt:ranAt.toISOString()};
}
