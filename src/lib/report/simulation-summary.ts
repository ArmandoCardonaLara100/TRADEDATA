import type {SimulationResult} from '@/types/trading';
import type {SimulationSummary} from './journal-model';

/** Where the browser keeps the latest Monte Carlo run for the PDF (the server never stores it). */
export const LAST_SIMULATION_KEY='tradedata:last-simulation';

/** A compact copy of a simulation for the PDF: inputs, results and up to 40 paths of 120 points. */
export function summarizeSimulation(r:SimulationResult,ranAt=new Date()):SimulationSummary{
 const {seed:_seed,...input}=r.input;void _seed;
 const thin=(values:number[])=>{if(values.length<=120)return values;const step=(values.length-1)/119;return Array.from({length:120},(_,i)=>values[Math.round(i*step)]);};
 return {input,passRate:r.passRate,failRate:r.failRate,unresolvedRate:r.unresolvedRate,medianReturn:r.medianReturn,meanReturn:r.meanReturn,bestReturn:r.bestReturn,worstReturn:r.worstReturn,
  probabilityProfit:r.probabilityProfit,maxDrawdown:r.maxDrawdown,total:r.total,paths:r.paths.slice(0,40).map(p=>thin(p.values)),ranAt:ranAt.toISOString()};
}
