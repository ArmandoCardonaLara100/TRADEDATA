/**
 * Derived values for the simulator's result blocks (Dec 23 redesign). Pure functions of one FundingResult (plus
 * the inputs it ran with), so every block reads the same numbers and they can be tested without the interface.
 * Nothing here simulates: comparisons come from riskTable / noEdgeBenchmark in funding.ts.
 */
import {lossesToFail,type RiskRow} from './funding';

/** Risk per trade as a share of the real loss budget (risk % ÷ maximum loss %). Named only when exact. */
export type Fraction={kind:'named';key:'half'|'third'|'quarter'|'fifth'|'tenth'}|{kind:'percent';value:number};
const NAMED:[number,Extract<Fraction,{kind:'named'}>['key']][]=[[2,'half'],[3,'third'],[4,'quarter'],[5,'fifth'],[10,'tenth']];
export function fractionOfBudget(riskPct:number,maxLossPct:number):Fraction|null{
 if(!(riskPct>0)||!(maxLossPct>0))return null;
 const share=riskPct/maxLossPct;
 for(const [d,key] of NAMED)if(Math.abs(share*d-1)<1e-9)return {kind:'named',key};
 return {kind:'percent',value:share*100};
}

/** The losing-streak gauge: 0 … max(N, P95) + 3. */
export const gaugeMax=(lossesToFailN:number|null,p95:number)=>Math.max(lossesToFailN??0,p95)+3;

/**
 * Display precision for "pass % × payout − fee = EV" so the shown parts give the shown EV: the fewest decimals
 * (percent first, then money) whose rounded parts reproduce the rounded EV.
 */
export function equationPrecision(pPass:number,avgPayout:number,fee:number,ev:number){
 const r=(v:number,d:number)=>Math.round(v*10**d)/10**d;
 const options:[number,number][]=[[1,0],[2,0],[1,2],[2,2],[3,2],[4,2]];
 for(const [pct,money] of options){
  const lhs=r(pPass*100,pct)/100*r(avgPayout,money)-r(fee,money);
  if(Math.abs(r(lhs,money)-r(ev,money))<1e-9)return {pct,money,exact:true};
 }
 return {pct:4,money:2,exact:false};
}

/** Colour of "no cobras nada": > 10 % red, 2 – 10 % amber, < 2 % green. */
export const noneTone=(p:number)=>p>0.1?'loss':p>=0.02?'warning':'profit';

/**
 * Budget (Block 5). q = P(at least one payout per attempt); attempts assumed independent with the same q and fee.
 * P(no payout in n attempts) = (1 − q)^n; expected spend before the first payout = fee ÷ q.
 */
export function business(q:number,fee:number,budget:number){
 const attempts=fee>0?Math.floor(Math.max(0,budget)/fee+1e-9):null;
 const pNever=attempts===null?(q>0?0:1):Math.pow(1-q,attempts);
 const spend=fee<=0?0:q>0?fee/q:null;
 const cells=[1,3,5,10].map(n=>{const p=Math.pow(1-q,n);return {n,cost:n*fee,pNone:p,tone:noneTone(p)};});
 return {attempts,pNever,spend,cells,free:fee<=0};
}

/** Tags of the risk table: lowest = Pasivo, highest = Agresivo, highest EV = Más rentable, the user's = tu riesgo. */
export function riskTags(rows:RiskRow[],current:number,best:number){
 const lowest=rows[0]?.riskPct,highest=rows.at(-1)?.riskPct;
 return (risk:number)=>({passive:risk===lowest,aggressive:risk===highest&&rows.length>1,best:risk===best,current:risk===current});
}

/**
 * The sentence under the risk table, from the lowest-risk and best-EV rows. The design's wording ("pasas más
 * seguido / tardas más") is used only when it is true: the best row is faster and passes less often.
 */
export function riskSentence(rows:RiskRow[],best:number):{variant:'same'|'tradeoff'|'other';low:RiskRow;top:RiskRow}|null{
 if(!rows.length)return null;
 const low=rows[0],top=rows.find(r=>r.riskPct===best)??low;
 if(top.riskPct===low.riskPct)return {variant:'same',low,top};
 const faster=top.medianDaysToPass!==null&&low.medianDaysToPass!==null&&top.medianDaysToPass<low.medianDaysToPass;
 return {variant:faster&&top.pPass<low.pPass?'tradeoff':'other',low,top};
}

/** "Aguantas N pérdidas seguidas" with the current inputs (Phase 1's maximum loss). */
export const tolerance=(maxLossPct:number,riskPct:number)=>lossesToFail(maxLossPct,riskPct);

/** The amber "Muestra chica" chip: only with the trader's own trades, below 30 valid trades. */
export const showLowSample=(usingTrades:boolean,sampleSize:number)=>usingTrades&&sampleSize<30;
