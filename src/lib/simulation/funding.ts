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
 /**
  * No-edge benchmark: the same rules, risk, seed, paths and trade sizes, with the chance of a win set so the
  * expectancy is zero (p0 = average loss ÷ (average win + average loss)). Only the win probability changes.
  */
 benchmark?:boolean;
}
export type FailReason='daily'|'max'|'timeout'|'unresolved';
export interface PathOutcome {
 passedPhases:number;passed:boolean;reason:FailReason|null;daysToPass:number|null;fundedFailed:FailReason|null;payoutsGross:number;payouts:number;challengeTrades:number;
 /** Payout dates on which money was paid (balance above the start). */
 payoutEvents:number;
 /** Calendar days from the start of the funded period to the first payout (null: none). */
 firstPayoutDay:number|null;
 /** Longest run of losing trades (R < 0) in the challenge phases; any other trade (win or R = 0) ends a run. */
 longestLossStreak:number;
 /** Phase 1: days traded and how it ended. */
 phase1Days:number;phase1End:'pass'|FailReason;
}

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
/** Average win and average loss (positive magnitudes, in R) of the input's trade distribution. */
export function tradeSizes(input:FundingInput){
 if(input.source==='trades'&&input.sample.length){
  const wins=input.sample.filter(r=>r>0),losses=input.sample.filter(r=>r<0);
  return {avgWin:wins.length?wins.reduce((a,b)=>a+b,0)/wins.length:0,avgLoss:losses.length?-losses.reduce((a,b)=>a+b,0)/losses.length:0};
 }
 return {avgWin:input.avgWinR,avgLoss:input.avgLossR};
}
/** The zero-expectancy win probability p0 = avgLoss ÷ (avgWin + avgLoss); null when there are no wins or no losses. */
export function noEdgeWinRate(input:FundingInput){const {avgWin,avgLoss}=tradeSizes(input);return avgWin>0&&avgLoss>0?avgLoss/(avgWin+avgLoss):null;}
/** An R for one trade from one uniform draw. */
export function rSampler(input:FundingInput):(u:number)=>number{
 if(input.benchmark){
  const p0=noEdgeWinRate(input)??0;
  if(input.source==='trades'&&input.sample.length){
   // Same wins and losses as the trader's own (each drawn from its own group), same share of R = 0 trades;
   // only the chance of a win (among non-zero trades) becomes p0. Still one uniform draw per trade.
   const wins=input.sample.filter(r=>r>0),losses=input.sample.filter(r=>r<0),b=input.sample.filter(r=>r===0).length/input.sample.length;
   return u=>{if(u<b)return 0;const v=(u-b)/(1-b);return v<p0?wins[Math.min(wins.length-1,Math.floor(v/p0*wins.length))]:losses[Math.min(losses.length-1,Math.floor((v-p0)/(1-p0)*losses.length))];};
  }
  const w=input.avgWinR,l=input.avgLossR;return u=>u<p0?w:-l;
 }
 if(input.source==='trades'&&input.sample.length){const s=input.sample,n=s.length;return u=>s[Math.min(n-1,Math.floor(u*n))];}
 const p=input.winRate,w=input.avgWinR,l=input.avgLossR;return u=>u<p?w:-l;
}

/**
 * One path: phases, then the funded period. `curve` (optional) receives the cumulative P&L as % of the account
 * after each trading day, for the fan chart.
 */
export function simulatePath(input:FundingInput,draw:Draw,curve?:(day:number,cumulativePct:number)=>void,phase1Curve?:(day:number,cumulativePct:number)=>void):PathOutcome{
 const S=input.accountSize,max=Math.max(1,Math.floor(input.tradesPerDayMax)),p=Math.min(1,Math.max(0,input.tradesPerDayAvg/max));
 const pick=rSampler(input),risk=input.riskPct/100*S;
 const counts=new Float64Array(max),rs=new Float64Array(max);
 let cumulative=0,globalDay=0,daysUsed=0;
 const day=()=>{for(let j=0;j<max;j++)counts[j]=draw();for(let j=0;j<max;j++)rs[j]=draw();let n=0;for(let j=0;j<max;j++)if(counts[j]<p)n++;return n;};
 const out:PathOutcome={passedPhases:0,passed:false,reason:null,daysToPass:null,fundedFailed:null,payoutsGross:0,payouts:0,challengeTrades:0,payoutEvents:0,firstPayoutDay:null,longestLossStreak:0,phase1Days:0,phase1End:'unresolved'};
 const eps=1e-9*S;let streak=0;
 for(let k=0;k<input.phases.length;k++){const phase=input.phases[k];
  let balance=S,tradingDays=0,done:null|'pass'|FailReason=null;
  const dd=numericDrawdown(phase.drawdown,S),maxLimit=phase.maxLossPct/100*S,dailyLimit=phase.dailyLossPct===null?Infinity:phase.dailyLossPct/100*S,target=S+phase.targetPct/100*S;
  for(let d=1;!done;d++){
   const n=day(),dayStart=balance;globalDay++;daysUsed++;
   if(n>0)tradingDays++;
   for(let j=0;j<n;j++){
    const r=pick(rs[j]),pnl=r*risk;balance+=pnl;cumulative+=pnl;dd.move(balance);out.challengeTrades++;
    if(r<0){streak++;if(streak>out.longestLossStreak)out.longestLossStreak=streak;}else streak=0;
    if(balance<=dayStart-dailyLimit+eps){done='daily';break;}
    if(balance<=dd.floor(maxLimit)+eps){done='max';break;}
    if(balance>=target-eps&&tradingDays>=phase.minDays){done='pass';break;}
    if(out.challengeTrades>=SAFETY_TRADE_CAP){done='unresolved';break;}
   }
   dd.closeDay();curve?.(globalDay,cumulative/S*100);if(k===0)phase1Curve?.(d,cumulative/S*100);
   if(!done&&phase.maxDays!==null&&d>=phase.maxDays)done='timeout';
   if(!done&&daysUsed>=SAFETY_DAY_CAP)done='unresolved';
   if(done&&k===0){out.phase1Days=d;out.phase1End=done;}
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
  if(d*7/5>=nextPayout){if(balance>S){out.payoutsGross+=balance-S;balance=S;dd.reset(S);out.payoutEvents++;out.firstPayoutDay??=d*7/5;}nextPayout+=f.payoutEveryDays;}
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

/** Nearest-rank percentile of a sorted array: the smallest value with at least q of the values at or below it. */
export function rankPercentile(sorted:ArrayLike<number>,q:number){const n=sorted.length;if(!n)return 0;return sorted[Math.min(n-1,Math.max(0,Math.ceil(q*n)-1))];}

/**
 * The most frequent net result per attempt. Fixed bins: width = the fee (1 % of the account when the fee is 0),
 * starting at −fee, so every attempt that pays nothing back (net exactly −fee) falls in the first bin. The
 * result is the median of the values in the fullest bin (ties: the lower bin). Same inputs → same bins.
 */
export function netMode(sortedNet:ArrayLike<number>,fee:number,accountSize:number){
 const n=sortedNet.length;if(!n)return {value:0,share:0,width:0};
 const width=fee>0?fee:Math.max(1,accountSize/100),counts=new Map<number,number>();
 for(let i=0;i<n;i++){const k=Math.floor((sortedNet[i]+fee)/width+1e-9);counts.set(k,(counts.get(k)??0)+1);}
 let best=0,bestCount=-1;for(const [k,c] of [...counts.entries()].sort((a,b)=>a[0]-b[0]))if(c>bestCount){best=k;bestCount=c;}
 const inBin:number[]=[];for(let i=0;i<n;i++)if(Math.floor((sortedNet[i]+fee)/width+1e-9)===best)inBin.push(sortedNet[i]);
 return {value:inBin[Math.floor((inBin.length-1)/2)],share:bestCount/n,width};
}

/**
 * Monte Carlo sampling margin of the pass probability, in percentage points (95 %): 1.96 × √(p(1 − p)/N).
 * Near 0 % or 100 % (fewer than 10 passes or failures) the normal approximation is poor, so the wider half of
 * the Wilson interval is used instead.
 */
export function samplingMargin(passed:number,n:number){
 const p=n>0?passed/n:0;
 if(passed<10||n-passed<10){const [lo,hi]=wilson(passed,n);return {pp:Math.max(p-lo,hi-p)*100,method:'wilson' as const};}
 return {pp:1.959964*Math.sqrt(p*(1-p)/n)*100,method:'normal' as const};
}

/** Phase 1 of one of the first sample paths: cumulative % of the account after each day, and how it ended. */
export interface SamplePath {points:number[];end:'pass'|'loss'|'timeout'|'unresolved';truncated:boolean}
export const SAMPLE_PATHS=90;
/** Days of Phase 1 kept per sample path (the chart). Results always use every day. */
export const SAMPLE_DAYS=500;

export interface FundingResult {
 paths:number;passed:number;pPass:number;ci:[number,number];
 phases:{reached:number;passed:number;rate:number}[];
 /** Challenge failures by cause; together with `passed` they add up to `paths` (one cause per path). */
 reasons:Record<FailReason,number>;
 medianDaysToPass:number|null;
 funded:{
  /** Paths that passed every phase (= `passed`). */
  reached:number;
  /** Funded paths that hit a funded loss limit within the funded period. */
  failed:number;
  avgPayoutGross:number;
  /** Mean total paid to the trader (after the split) per funded path. */
  avgPayout:number;
  /** Funded paths with ≥ 1 payout, and with ≥ 3. */
  withPayout:number;with3:number;
  /** Payout events over all funded paths, and the trader's total. */
  payoutEvents:number;traderTotal:number;
  /** Median calendar days from funded start to the first payout, among paths with a payout. */
  medianFirstPayoutDays:number|null;
 };
 /** P(collect) = paths that pass and get ≥ 1 payout ÷ all paths. */
 pCollect:number;
 ev:number;breakEven:number|null;
 bankroll:{attempts:number|null;pAny:number;for90:number|null};
 /** Net result per attempt (trader payouts − fee), every path: mode, median and 95th percentile (nearest rank). */
 net:{mode:number;modeShare:number;binWidth:number;median:number;p95:number};
 /** Longest losing streak per path in the challenge phases (nearest rank over all paths). */
 streak:{median:number;p95:number};
 margin:{pp:number;method:'normal'|'wilson'};
 fan:{day:number;p5:number;p25:number;p50:number;p75:number;p95:number}[];
 /** Paths that went on after the fan window (the chart shows the first `fanWindow` days). */
 fanWindow:number;fanTruncated:number;
 /** Most challenge trades in one path, and paths stopped by the safety cap. */
 maxChallengeTrades:number;safetyCapHits:number;
 /** Phase 1 of paths 0 … 89 (same seed → same paths). */
 sample:SamplePath[];
 sampleSize:number;lowSample:boolean;sampleMean:number|null;
 riskPct:number;seed:number;elapsedMs:number;
}

/** The whole run. `fan` false skips the fan chart and the sample paths (risk sweep, benchmark). */
export function runFunding(input:FundingInput,{fan=true,onProgress}:{fan?:boolean;onProgress?:(share:number)=>void}={}):FundingResult{
 const started=performance.now(),N=Math.max(1,Math.floor(input.paths));
 const phaseCount=input.phases.length,horizon=Math.min(FAN_WINDOW_DAYS,input.phases.reduce((n,ph)=>n+(ph.maxDays??FAN_OPEN_PHASE_DAYS),0)+Math.round(input.fundedMonths*TRADING_DAYS_PER_MONTH));
 const days=fan?new Float32Array(N*horizon):null,lengths=fan?new Uint16Array(N):null;
 let fanTruncated=0,maxChallengeTrades=0,safetyCapHits=0;
 const sample:SamplePath[]=[];
 const phases=input.phases.map(()=>({reached:0,passed:0,rate:0})),reasons:Record<FailReason,number>={daily:0,max:0,timeout:0,unresolved:0};
 const passDays:number[]=[],firstPayouts:number[]=[],net=new Float64Array(N),streaks=new Float64Array(N);
 let passed=0,fundedFailed=0,gross=0,trader=0,withPayout=0,with3=0,payoutEvents=0;
 for(let i=0;i<N;i++){
  const draw=rng(pathSeed(input.seed,i));const points:number[]|null=fan&&i<SAMPLE_PATHS?[0]:null;
  let beyond=false;
  const o=simulatePath(input,draw,fan?(d,v)=>{if(d>horizon){beyond=true;return;}days![i*horizon+d-1]=v;lengths![i]=d;}:undefined,
   points?(d,v)=>{if(d<=SAMPLE_DAYS)points.push(Math.round(v*1000)/1000);}:undefined);
  if(points)sample.push({points,end:o.phase1End==='pass'?'pass':o.phase1End==='daily'||o.phase1End==='max'?'loss':o.phase1End,truncated:o.phase1Days>SAMPLE_DAYS});
  if(beyond)fanTruncated++;
  if(o.challengeTrades>maxChallengeTrades)maxChallengeTrades=o.challengeTrades;
  if(o.reason==='unresolved')safetyCapHits++;
  // Phase k (0-based) was reached when the k phases before it were passed.
  for(let k=0;k<phaseCount;k++){if(o.passedPhases>=k)phases[k].reached++;if(o.passedPhases>k)phases[k].passed++;}
  if(o.passed){passed++;passDays.push(o.daysToPass!);gross+=o.payoutsGross;trader+=o.payouts;payoutEvents+=o.payoutEvents;
   if(o.payoutEvents>0){withPayout++;firstPayouts.push(o.firstPayoutDay!);}if(o.payoutEvents>=3)with3++;if(o.fundedFailed)fundedFailed++;}
  else reasons[o.reason!]++;
  net[i]=o.payouts-input.fee;streaks[i]=o.longestLossStreak;
  if(onProgress&&i%500===499)onProgress((i+1)/N);
 }
 phases.forEach(ph=>{ph.rate=ph.reached?ph.passed/ph.reached:0;});
 passDays.sort((a,b)=>a-b);firstPayouts.sort((a,b)=>a-b);net.sort();streaks.sort();
 const pPass=passed/N,avgPayout=passed?trader/passed:0,{ev,breakEven}=expectedValue(pPass,avgPayout,input.fee);
 const mode=netMode(net,input.fee,input.accountSize);
 // Fan chart: a path that ended keeps its last value (its result does not change any more).
 const fanRows:FundingResult['fan']=[];
 if(days&&lengths){
  const longest=Math.max(...Array.from(lengths)),column=new Float32Array(N),step=Math.max(1,Math.ceil(longest/150));
  for(let d=1;d<=longest;d+=step){
   for(let i=0;i<N;i++){const L=lengths[i];column[i]=L===0?0:days[i*horizon+Math.min(d,L)-1];}
   column.sort();fanRows.push({day:d,p5:quantile(column,.05),p25:quantile(column,.25),p50:quantile(column,.5),p75:quantile(column,.75),p95:quantile(column,.95)});
  }
 }
 const src=input.source==='trades'?input.sample:[];
 return {paths:N,passed,pPass,ci:wilson(passed,N),phases,reasons,medianDaysToPass:passDays.length?quantile(passDays,.5):null,
  funded:{reached:passed,failed:fundedFailed,avgPayoutGross:passed?gross/passed:0,avgPayout,withPayout,with3,payoutEvents,traderTotal:trader,medianFirstPayoutDays:firstPayouts.length?quantile(firstPayouts,.5):null},
  pCollect:withPayout/N,ev,breakEven,bankroll:bankroll(pPass,input.fee,input.budget),
  net:{mode:mode.value,modeShare:mode.share,binWidth:mode.width,median:rankPercentile(net,.5),p95:rankPercentile(net,.95)},
  streak:{median:rankPercentile(streaks,.5),p95:rankPercentile(streaks,.95)},margin:samplingMargin(passed,N),
  fan:fanRows,fanWindow:horizon,fanTruncated,maxChallengeTrades,safetyCapHits,sample,
  sampleSize:src.length,lowSample:input.source==='trades'&&src.length<LOW_SAMPLE,sampleMean:src.length?src.reduce((a,b)=>a+b,0)/src.length:null,
  riskPct:input.riskPct,seed:input.seed,elapsedMs:performance.now()-started};
}

/** One row of the risk comparison. */
export interface RiskRow {riskPct:number;lossesToFail:number|null;pPass:number;medianDaysToPass:number|null;pCollect:number;ev:number}
/** floor(maximum loss % ÷ risk %), Phase 1's maximum loss; null when the risk is not positive. Rounded to 1e-9 so 10 ÷ 1 is 10. */
export const lossesToFail=(maxLossPct:number,riskPct:number)=>riskPct>0&&Number.isFinite(maxLossPct)?Math.floor(maxLossPct/riskPct+1e-9):null;
const rowOf=(r:FundingResult,maxLossPct:number):RiskRow=>({riskPct:r.riskPct,lossesToFail:lossesToFail(maxLossPct,r.riskPct),pPass:r.pPass,medianDaysToPass:r.medianDaysToPass,pCollect:r.pCollect,ev:r.ev});

/**
 * The risk comparison: the default levels plus the trader's own risk, same seed and paths (common random
 * numbers: path i sees the same randomness at every risk). The current risk's row is the main run itself, so it
 * matches every other block exactly. Best = highest EV (ties: the lower risk).
 */
export function riskTable(input:FundingInput,main:FundingResult,onProgress?:(share:number)=>void){
 const levels=[...new Set([...RISK_LEVELS,input.riskPct])].sort((a,b)=>a-b),maxLoss=input.phases[0]?.maxLossPct??NaN;
 const rows=levels.map((riskPct,k)=>{const row=riskPct===input.riskPct?rowOf(main,maxLoss):rowOf(runFunding({...input,riskPct},{fan:false}),maxLoss);onProgress?.((k+1)/levels.length);return row;});
 const best=rows.reduce((a,b)=>b.ev>a.ev?b:a);
 return {rows,best:best.riskPct,lowest:rows[0].riskPct,highest:rows[rows.length-1].riskPct,current:input.riskPct};
}

/** Best risk from 0.25 % to 2.00 % in steps of 0.25, chosen by EV (by pass probability when no payout is possible). Same seed: common random numbers. */
export function bestRisk(input:FundingInput,paths=input.paths,onProgress?:(share:number)=>void){
 const rows=RISK_LEVELS.map((riskPct,k)=>{const r=runFunding({...input,riskPct,paths},{fan:false});onProgress?.((k+1)/RISK_LEVELS.length);return {riskPct,pPass:r.pPass,ev:r.ev,avgPayout:r.funded.avgPayout};});
 const anyPayout=rows.some(r=>r.avgPayout>0);
 const best=rows.reduce((a,b)=>(anyPayout?b.ev>a.ev:b.pPass>a.pPass)?b:a);
 return {rows,best:best.riskPct,by:anyPayout?'ev' as const:'pass' as const};
}

/** The no-edge benchmark: the same run with p0; null when the trades have no wins or no losses. */
export function noEdgeBenchmark(input:FundingInput){
 const p0=noEdgeWinRate(input);if(p0===null)return null;
 const r=runFunding({...input,benchmark:true},{fan:false});
 return {winRate:p0,pPass:r.pPass,phases:r.phases.map(p=>p.rate)};
}
