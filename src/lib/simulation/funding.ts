import {numericDrawdown,type DrawdownKind} from '../analytics/drawdown';

/**
 * Simulador de fondeo (Part 3). Monte Carlo of a prop-firm evaluation: 1–2 phases, then a funded period
 * with payouts. Plain numbers in the inner loop (10 000 paths must finish in well under 3 s).
 *
 * Each simulated day: the number of trades is Binomial(max, average ÷ max) (so its mean is the average and it
 * never exceeds the maximum), each trade's R comes from the trader's own realized R (bootstrap) or from the
 * manual win rate / average win / average loss, and the P&L is R × risk, where risk = risk % × the phase's
 * starting balance (static for the whole phase).
 *
 * Rules after every trade, in this order: daily loss (from the day's starting balance), max loss (with the
 * drawdown model shared with the stage ledger), then target + minimum days. After the day: maximum days, only
 * when the phase has one ('timeout'). A phase without maximum days has no time limit: the path keeps trading
 * until it passes or fails. Reaching the target before the minimum days does not stop trading.
 * A boundary that is touched counts as reached (with a tolerance of 1e-9 × the account for floating point).
 *
 * Safety cap (not a firm rule): a path that has made SAFETY_TRADE_CAP trades in its challenge phases without
 * passing or failing stops and is counted as 'unresolved' (also after SAFETY_DAY_CAP days with almost no trades).
 *
 * Common random numbers: path i always uses the same random stream, and every day consumes exactly 2 × max
 * draws whatever happens, so day k of path i sees the same randomness at every risk level (best-risk sweep).
 */

export interface FundingPhase {targetPct:number;maxLossPct:number;dailyLossPct:number|null;drawdown:DrawdownKind;minDays:number;maxDays:number|null}
export interface FundedRules {maxLossPct:number;dailyLossPct:number|null;drawdown:DrawdownKind;splitPct:number;payoutEveryDays:14|30;firstPayoutDays:number}
export interface FundingInput {
 source:'trades'|'manual';
 /** Realized R of the trader's closed trades (source 'trades'). Never saved in a scenario. */
 sample:number[];
 winRate:number;avgWinR:number;avgLossR:number;
 riskPct:number;tradesPerDayAvg:number;tradesPerDayMax:number;
 accountSize:number;phases:FundingPhase[];funded:FundedRules;
 fee:number;budget:number;paths:number;fundedMonths:number;seed:number;
}
export type FailReason='daily'|'max'|'timeout'|'unresolved';
export interface PathOutcome {passedPhases:number;passed:boolean;reason:FailReason|null;daysToPass:number|null;fundedFailed:FailReason|null;payoutsGross:number;payouts:number;challengeTrades:number}

/** Internal safeguard, not a challenge rule: trades per path (all challenge phases) before it is 'unresolved'. */
export const SAFETY_TRADE_CAP=20000;
/** Days per path before it is 'unresolved' when almost no trades happen (average trades per day near 0). */
export const SAFETY_DAY_CAP=SAFETY_TRADE_CAP*20;
/** The fan chart keeps the first trading days only (memory); results always use every trade. */
export const FAN_WINDOW_DAYS=500;
/** Days a phase without maximum days takes in the fan window before the funded period. */
const FAN_OPEN_PHASE_DAYS=250;
export const TRADING_DAYS_PER_MONTH=21;
export const LOW_SAMPLE=30;
export const RISK_LEVELS=[0.25,0.5,0.75,1,1.25,1.5,1.75,2];

/** mulberry32: small, fast and deterministic. */
export function rng(seed:number){let s=seed>>>0;return ()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
/** The stream of path i: independent of everything but the seed and i. */
export const pathSeed=(seed:number,i:number)=>(Math.imul((seed>>>0)^0x9E3779B9,0x85EBCA6B)^Math.imul(i+1,0xC2B2AE35))>>>0;

type Draw=()=>number;
/** An R for one trade from one uniform draw. */
function rSampler(input:FundingInput):(u:number)=>number{
 if(input.source==='trades'&&input.sample.length){const s=input.sample,n=s.length;return u=>s[Math.min(n-1,Math.floor(u*n))];}
 const p=input.winRate,w=input.avgWinR,l=input.avgLossR;return u=>u<p?w:-l;
}

/**
 * One path: phases, then the funded period. `curve` (optional) receives the cumulative P&L as % of the account
 * after each trading day, for the fan chart.
 */
export function simulatePath(input:FundingInput,draw:Draw,curve?:(day:number,cumulativePct:number)=>void):PathOutcome{
 const S=input.accountSize,max=Math.max(1,Math.floor(input.tradesPerDayMax)),p=Math.min(1,Math.max(0,input.tradesPerDayAvg/max));
 const pick=rSampler(input),risk=input.riskPct/100*S;
 const counts=new Float64Array(max),rs=new Float64Array(max);
 let cumulative=0,globalDay=0,daysUsed=0;
 const day=()=>{for(let j=0;j<max;j++)counts[j]=draw();for(let j=0;j<max;j++)rs[j]=draw();let n=0;for(let j=0;j<max;j++)if(counts[j]<p)n++;return n;};
 const out:PathOutcome={passedPhases:0,passed:false,reason:null,daysToPass:null,fundedFailed:null,payoutsGross:0,payouts:0,challengeTrades:0};
 const eps=1e-9*S;
 for(const phase of input.phases){
  let balance=S,tradingDays=0,done:null|'pass'|FailReason=null;
  const dd=numericDrawdown(phase.drawdown,S),maxLimit=phase.maxLossPct/100*S,dailyLimit=phase.dailyLossPct===null?Infinity:phase.dailyLossPct/100*S,target=S+phase.targetPct/100*S;
  for(let d=1;!done;d++){
   const n=day(),dayStart=balance;globalDay++;daysUsed++;
   if(n>0)tradingDays++;
   for(let j=0;j<n;j++){
    const pnl=pick(rs[j])*risk;balance+=pnl;cumulative+=pnl;dd.move(balance);out.challengeTrades++;
    if(balance<=dayStart-dailyLimit+eps){done='daily';break;}
    if(balance<=dd.floor(maxLimit)+eps){done='max';break;}
    if(balance>=target-eps&&tradingDays>=phase.minDays){done='pass';break;}
    if(out.challengeTrades>=SAFETY_TRADE_CAP){done='unresolved';break;}
   }
   dd.closeDay();curve?.(globalDay,cumulative/S*100);
   if(!done&&phase.maxDays!==null&&d>=phase.maxDays)done='timeout';
   if(!done&&daysUsed>=SAFETY_DAY_CAP)done='unresolved';
  }
  if(done!=='pass'){out.reason=done as FailReason;return out;}
  out.passedPhases++;
 }
 out.passed=true;out.daysToPass=daysUsed;
 // Funded: no target; payouts on the firm's schedule (calendar days ≈ trading days × 7 ÷ 5).
 const f=input.funded,dd=numericDrawdown(f.drawdown,S),maxLimit=f.maxLossPct/100*S,dailyLimit=f.dailyLossPct===null?Infinity:f.dailyLossPct/100*S;
 let balance=S,nextPayout=f.firstPayoutDays;const fundedDays=Math.round(input.fundedMonths*TRADING_DAYS_PER_MONTH);
 for(let d=1;d<=fundedDays;d++){
  const n=day(),dayStart=balance;globalDay++;let failed:FailReason|null=null;
  for(let j=0;j<n;j++){
   const pnl=pick(rs[j])*risk;balance+=pnl;cumulative+=pnl;dd.move(balance);
   if(balance<=dayStart-dailyLimit+eps){failed='daily';break;}
   if(balance<=dd.floor(maxLimit)+eps){failed='max';break;}
  }
  dd.closeDay();
  if(failed){out.fundedFailed=failed;curve?.(globalDay,cumulative/S*100);break;}
  if(d*7/5>=nextPayout){if(balance>S){out.payoutsGross+=balance-S;balance=S;dd.reset(S);}nextPayout+=f.payoutEveryDays;}
  curve?.(globalDay,cumulative/S*100);
 }
 out.payouts=out.payoutsGross*f.splitPct/100;
 return out;
}

/** Wilson score interval for a binomial proportion (95 %). */
export function wilson(successes:number,n:number,z=1.959964){
 if(n<=0)return [0,1] as [number,number];
 const p=successes/n,d=1+z*z/n,c=p+z*z/(2*n),m=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n));
 return [Math.max(0,(c-m)/d),Math.min(1,(c+m)/d)] as [number,number];
}
/** EV = P × average payouts × split − fee; break-even = fee ÷ (payouts × split). Payouts here are already the trader's share. */
export function expectedValue(pPass:number,avgTraderPayout:number,fee:number){
 return {ev:pPass*avgTraderPayout-fee,breakEven:avgTraderPayout>0?fee/avgTraderPayout:null};
}
/** Bankroll: attempts the budget pays for, chance of at least one pass, attempts for a 90 % chance. */
export function bankroll(pPass:number,fee:number,budget:number){
 const attempts=fee>0?Math.floor(budget/fee):null;
 const pAny=attempts===null?(pPass>0?1:0):attempts===0?0:1-Math.pow(1-pPass,attempts);
 const for90=pPass<=0?null:pPass>=1?1:Math.ceil(Math.log(0.1)/Math.log(1-pPass));
 return {attempts,pAny,for90};
}
/** Value at quantile q of a sorted array (linear interpolation). */
export function quantile(sorted:ArrayLike<number>,q:number){const n=sorted.length;if(!n)return 0;const i=(n-1)*q,lo=Math.floor(i),hi=Math.ceil(i);return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);}

export interface FundingResult {
 paths:number;passed:number;pPass:number;ci:[number,number];
 phases:{reached:number;passed:number;rate:number}[];
 reasons:Record<FailReason,number>;
 medianDaysToPass:number|null;
 funded:{reached:number;failed:number;avgPayoutGross:number;avgPayout:number;withPayout:number};
 ev:number;breakEven:number|null;
 bankroll:{attempts:number|null;pAny:number;for90:number|null};
 fan:{day:number;p5:number;p25:number;p50:number;p75:number;p95:number}[];
 /** Paths that went on after the fan window (the chart shows the first `fanWindow` days). */
 fanWindow:number;fanTruncated:number;
 /** Most challenge trades in one path, and paths stopped by the safety cap. */
 maxChallengeTrades:number;safetyCapHits:number;
 routes:number[][];
 sampleSize:number;lowSample:boolean;sampleMean:number|null;
 riskPct:number;seed:number;elapsedMs:number;
}

/** The whole run. `fan` false skips the fan chart and routes (best-risk sweep). */
export function runFunding(input:FundingInput,{fan=true,onProgress}:{fan?:boolean;onProgress?:(share:number)=>void}={}):FundingResult{
 const started=performance.now(),N=Math.max(1,Math.floor(input.paths));
 const phaseCount=input.phases.length,horizon=Math.min(FAN_WINDOW_DAYS,input.phases.reduce((n,ph)=>n+(ph.maxDays??FAN_OPEN_PHASE_DAYS),0)+Math.round(input.fundedMonths*TRADING_DAYS_PER_MONTH));
 const days=fan?new Float32Array(N*horizon):null,lengths=fan?new Uint16Array(N):null;
 let fanTruncated=0,maxChallengeTrades=0,safetyCapHits=0;
 const routes:number[][]=[];
 const phases=input.phases.map(()=>({reached:0,passed:0,rate:0})),reasons:Record<FailReason,number>={daily:0,max:0,timeout:0,unresolved:0};
 const passDays:number[]=[];let passed=0,fundedFailed=0,gross=0,trader=0,withPayout=0;
 for(let i=0;i<N;i++){
  const draw=rng(pathSeed(input.seed,i));let route:number[]|null=fan&&i<60?[0]:null;
  let beyond=false;
  const o=simulatePath(input,draw,fan?(d,v)=>{if(d>horizon){beyond=true;return;}days![i*horizon+d-1]=v;lengths![i]=d;if(route)route.push(Math.round(v*100)/100);}:undefined);
  if(route)routes.push(route);
  if(beyond)fanTruncated++;
  if(o.challengeTrades>maxChallengeTrades)maxChallengeTrades=o.challengeTrades;
  if(o.reason==='unresolved')safetyCapHits++;
  // Phase k (0-based) was reached when the k phases before it were passed.
  for(let k=0;k<phaseCount;k++){if(o.passedPhases>=k)phases[k].reached++;if(o.passedPhases>k)phases[k].passed++;}
  if(o.passed){passed++;passDays.push(o.daysToPass!);gross+=o.payoutsGross;trader+=o.payouts;if(o.payouts>0)withPayout++;if(o.fundedFailed)fundedFailed++;}
  else reasons[o.reason!]++;
  if(onProgress&&i%500===499)onProgress((i+1)/N);
 }
 phases.forEach(ph=>{ph.rate=ph.reached?ph.passed/ph.reached:0;});
 passDays.sort((a,b)=>a-b);
 const pPass=passed/N,avgPayout=passed?trader/passed:0,{ev,breakEven}=expectedValue(pPass,avgPayout,input.fee);
 // Fan chart: a path that ended keeps its last value (its result does not change any more).
 const fanRows:FundingResult['fan']=[];
 if(days&&lengths){
  const longest=Math.max(...Array.from(lengths)),column=new Float32Array(N),step=Math.max(1,Math.ceil(longest/150));
  for(let d=1;d<=longest;d+=step){
   for(let i=0;i<N;i++){const L=lengths[i];column[i]=L===0?0:days[i*horizon+Math.min(d,L)-1];}
   column.sort();fanRows.push({day:d,p5:quantile(column,.05),p25:quantile(column,.25),p50:quantile(column,.5),p75:quantile(column,.75),p95:quantile(column,.95)});
  }
 }
 const sample=input.source==='trades'?input.sample:[];
 return {paths:N,passed,pPass,ci:wilson(passed,N),phases,reasons,medianDaysToPass:passDays.length?quantile(passDays,.5):null,
  funded:{reached:passed,failed:fundedFailed,avgPayoutGross:passed?gross/passed:0,avgPayout,withPayout},
  ev,breakEven,bankroll:bankroll(pPass,input.fee,input.budget),fan:fanRows,fanWindow:horizon,fanTruncated,maxChallengeTrades,safetyCapHits,routes,
  sampleSize:sample.length,lowSample:input.source==='trades'&&sample.length<LOW_SAMPLE,sampleMean:sample.length?sample.reduce((a,b)=>a+b,0)/sample.length:null,
  riskPct:input.riskPct,seed:input.seed,elapsedMs:performance.now()-started};
}

/** Best risk from 0.25 % to 2.00 % in steps of 0.25, chosen by EV (by pass probability when no payout is possible). Same seed: common random numbers. */
export function bestRisk(input:FundingInput,paths=input.paths,onProgress?:(share:number)=>void){
 const rows=RISK_LEVELS.map((riskPct,k)=>{const r=runFunding({...input,riskPct,paths},{fan:false});onProgress?.((k+1)/RISK_LEVELS.length);return {riskPct,pPass:r.pPass,ev:r.ev,avgPayout:r.funded.avgPayout};});
 const anyPayout=rows.some(r=>r.avgPayout>0);
 const best=rows.reduce((a,b)=>(anyPayout?b.ev>a.ev:b.pPass>a.pPass)?b:a);
 return {rows,best:best.riskPct,by:anyPayout?'ev' as const:'pass' as const};
}
