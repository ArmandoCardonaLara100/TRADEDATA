import {readFileSync} from 'node:fs';
import {describe,expect,test} from 'vitest';
import {
 noEdgeBenchmark,noEdgeWinRate,pathSeed,rankPercentile,riskTable,rng,rSampler,runFunding,samplingMargin,simulatePath,lossesToFail,netMode,
 type FundingInput,type FundingPhase,
} from '@/lib/simulation/funding';
import {business,equationPrecision,fractionOfBudget,gaugeMax,noneTone,riskSentence,riskTags,showLowSample} from '@/lib/simulation/funding-view';
import {axisPercent,moneyDigits,number,percent,probability,setFormatLanguage,signedMoneyDigits,signedPoints} from '@/lib/format';
import {simulatorMessages} from '@/lib/simulator-messages';

/**
 * Part 1 (Dec 23): the simulator's results redesign. Tests A–D of the prompt on the real engine (10,000 paths,
 * fixed seed), plus the derived values every result block reads.
 */
const phase=(x:Partial<FundingPhase>={}):FundingPhase=>({targetPct:8,maxLossPct:10,dailyLossPct:null,drawdown:'static',minDays:0,maxDays:null,...x});
const base=(x:Partial<FundingInput>={}):FundingInput=>({source:'manual',sample:[],winRate:.5,avgWinR:1,avgLossR:1,riskPct:1,tradesPerDayAvg:2,tradesPerDayMax:3,accountSize:10000,
 phases:[phase()],funded:{maxLossPct:10,dailyLossPct:5,drawdown:'static',splitPct:80,payoutEveryDays:14,firstPayoutDays:14},fee:100,budget:300,paths:10000,fundedMonths:3,seed:20261222,...x});
/** The example of the approved design: 40 % wins, +1.8 R / −1 R, two phases, 5 % daily. */
const design=base({winRate:.4,avgWinR:1.8,phases:[phase({dailyLossPct:5}),phase({targetPct:5,dailyLossPct:5})]});

/** Exact first-passage probability (value iteration) in half-R steps: +up with p, −down otherwise. */
function exactPass(p:number,up:number,down:number,target:number,loss:number){
 let v=new Map<number,number>();for(let s=loss+1;s<target;s++)v.set(s,0);
 const at=(s:number)=>s>=target?1:s<=loss?0:v.get(s)!;
 for(let it=0;it<100000;it++){let d=0;const nv=new Map<number,number>();for(let s=loss+1;s<target;s++){const x=p*at(s+up)+(1-p)*at(s-down);d=Math.max(d,Math.abs(x-v.get(s)!));nv.set(s,x);}v=nv;if(d<1e-14)break;}
 return v.get(0)!;
}

describe('Test A — the approved math check still holds',()=>{
 test('50 %, ±1 R, risk 1 %, one phase, 8 % target, 10 % static, no daily, no max days → 55.6 % ± 1 pt, 0.0 % unresolved',()=>{
  const r=runFunding(base({tradesPerDayAvg:5,tradesPerDayMax:5,funded:{...base().funded,dailyLossPct:null}}),{fan:false});
  expect(exactPass(.5,2,2,16,-20)).toBeCloseTo(10/18,10);
  expect(Math.abs(r.pPass-10/18)).toBeLessThan(0.01);expect(r.reasons.unresolved).toBe(0);
 });
});

describe('Test B — no-edge benchmark',()=>{
 const input=base({winRate:.4,avgWinR:1.5,avgLossR:1,phases:[phase({targetPct:6,maxLossPct:4})],funded:{...base().funded,dailyLossPct:null}});
 test('the exact first-passage probability under the engine’s rules is 39.66 %, inside 38 – 42 %',()=>{
  // Half-R units: +3 / −2, pass at ≥ +12 (6 %), fail at ≤ −8 (−4 %); touching a boundary counts (as in the engine).
  const exact=exactPass(.4,3,2,12,-8);
  expect(exact).toBeGreaterThan(0.38);expect(exact).toBeLessThan(0.42);expect(exact).toBeCloseTo(0.3966,4);
 });
 test('p0 = 1 ÷ (1.5 + 1) = 40 %, and the benchmark run (the real engine) passes 38 – 42 %, close to the exact value',()=>{
  expect(noEdgeWinRate(input)).toBeCloseTo(0.4,12);
  const b=noEdgeBenchmark(input)!;
  expect(b.pPass).toBeGreaterThan(0.38);expect(b.pPass).toBeLessThan(0.42);
  expect(Math.abs(b.pPass-exactPass(.4,3,2,12,-8))).toBeLessThan(0.015);
 });
 test('only the win probability changes: the benchmark equals the same run with win rate p0 (same draws)',()=>{
  const p0=noEdgeWinRate(design)!,b=noEdgeBenchmark(design)!,same=runFunding({...design,winRate:p0},{fan:false});
  expect(b.pPass).toBe(same.pPass);expect(b.phases).toEqual(same.phases.map(p=>p.rate));
 });
 test('with the trader’s own trades the benchmark keeps the wins, the losses and the 0 R share, and has zero expectancy',()=>{
  const sample=[2.4,1.1,-1,-0.5,-1.2,0,0.8,-1,3,0];
  const input2=base({source:'trades',sample});
  const pick=rSampler({...input2,benchmark:true}),K=200000;let sum=0,zeros=0;const seen=new Set<number>();
  for(let k=0;k<K;k++){const r=pick((k+0.5)/K);sum+=r;if(r===0)zeros++;seen.add(r);}
  expect(Math.abs(sum/K)).toBeLessThan(1e-3);expect(zeros/K).toBeCloseTo(0.2,3);
  for(const r of seen)expect(sample).toContain(r);
  expect(noEdgeBenchmark(base({source:'trades',sample:[1,2,0]}))).toBeNull();   // no losses: no benchmark
 });
});

describe('Test C — one set of paths, consistent numbers',()=>{
 const r=runFunding(design);
 test('pass and collect use all paths; failure causes are exclusive and add up',()=>{
  expect(r.pPass).toBe(r.passed/r.paths);expect(r.pCollect).toBe(r.funded.withPayout/r.paths);
  expect(r.passed+Object.values(r.reasons).reduce((a,b)=>a+b,0)).toBe(r.paths);
  expect(r.funded.reached).toBe(r.passed);expect(r.funded.withPayout).toBeLessThanOrEqual(r.funded.reached);expect(r.funded.with3).toBeLessThanOrEqual(r.funded.withPayout);
 });
 test('the EV equation reconciles: EV = P(funded) × mean payout per funded path − fee, split applied once',()=>{
  expect(r.ev).toBeCloseTo(r.pPass*r.funded.avgPayout-100,9);
  expect(r.funded.avgPayout).toBeCloseTo(r.funded.traderTotal/r.funded.reached,9);
  expect(r.funded.avgPayout).toBeCloseTo(r.funded.avgPayoutGross*0.8,9);
  // Mean net result per attempt over every path is the same EV.
  let net=0;for(let i=0;i<r.paths;i++){const o=simulatePath(design,rng(pathSeed(design.seed,i)));net+=o.payouts-design.fee;}
  expect(net/r.paths).toBeCloseTo(r.ev,6);
  // The shown parts give the shown EV.
  const eq=equationPrecision(r.pPass,r.funded.avgPayout,100,r.ev);expect(eq.exact).toBe(true);
  const rr=(v:number,d:number)=>Math.round(v*10**d)/10**d;
  expect(rr(rr(r.pPass*100,eq.pct)/100*rr(r.funded.avgPayout,eq.money)-100,eq.money)).toBeCloseTo(rr(r.ev,eq.money),9);
 });
 test('conditional payout figures use funded paths and payout events',()=>{
  let events=0,trader=0,firsts:number[]=[];
  for(let i=0;i<r.paths;i++){const o=simulatePath(design,rng(pathSeed(design.seed,i)));if(!o.passed)continue;events+=o.payoutEvents;trader+=o.payouts;if(o.firstPayoutDay!==null)firsts.push(o.firstPayoutDay);}
  expect(r.funded.payoutEvents).toBe(events);expect(r.funded.traderTotal).toBeCloseTo(trader,6);expect(firsts.length).toBe(r.funded.withPayout);
  firsts.sort((a,b)=>a-b);const mid=(firsts.length-1)/2;expect(r.funded.medianFirstPayoutDays).toBeCloseTo((firsts[Math.floor(mid)]+firsts[Math.ceil(mid)])/2,9);
 });
 test('losing streaks: per path, over the same 10,000 paths; median and 95th percentile of one population',()=>{
  const streaks:number[]=[];for(let i=0;i<r.paths;i++)streaks.push(simulatePath(design,rng(pathSeed(design.seed,i))).longestLossStreak);
  streaks.sort((a,b)=>a-b);expect(r.streak.median).toBe(rankPercentile(streaks,.5));expect(r.streak.p95).toBe(rankPercentile(streaks,.95));
  expect(r.streak.p95).toBeGreaterThanOrEqual(r.streak.median);
 });
 test('streak rule: a loss extends the run; a win or a 0 R trade ends it',()=>{
  const sample=[-1,-1,0,-1,-1,-1,1,-1];let k=0;const draws=()=>{const pos=k++%4;if(pos<2)return 0;const idx=Math.floor((k-1)/4)*2+(pos-2);return idx<sample.length?(idx+0.5)/sample.length:0.99;};
  const o=simulatePath(base({source:'trades',sample,tradesPerDayAvg:2,tradesPerDayMax:2,phases:[phase({targetPct:50,maxLossPct:50,maxDays:4})]}),draws);
  expect(o.longestLossStreak).toBe(3);
 });
 test('funded burns count only funded paths that hit a funded loss limit',()=>{
  let burns=0;for(let i=0;i<r.paths;i++){const o=simulatePath(design,rng(pathSeed(design.seed,i)));if(o.passed&&o.fundedFailed)burns++;}
  expect(r.funded.failed).toBe(burns);
 });
 test('payout events: every 14 calendar days from day 14 while the account is up',()=>{
  const o=simulatePath(base({winRate:1,phases:[phase({targetPct:1})]}),rng(1));
  expect(o.passed).toBe(true);expect(o.firstPayoutDay).toBe(14);expect(o.payoutEvents).toBe(6);   // 63 trading days ≈ 88 calendar days
 });
 test('the 90 Phase 1 paths are the same for the same seed and change with the seed',()=>{
  const again=runFunding(design),other=runFunding({...design,seed:7});
  expect(r.sample).toHaveLength(90);expect(again.sample).toEqual(r.sample);expect(other.sample).not.toEqual(r.sample);
  for(const [i,p] of r.sample.entries()){const o=simulatePath(design,rng(pathSeed(design.seed,i)));expect(p.end).toBe(o.phase1End==='daily'||o.phase1End==='max'?'loss':o.phase1End);expect(p.points.length).toBe(Math.min(o.phase1Days,500)+1);}
 });
 test('the current-risk row of the risk table is the main run; the other rows use the same seed and paths',()=>{
  const table=riskTable(design,r),row=table.rows.find(x=>x.riskPct===design.riskPct)!;
  expect(row).toEqual({riskPct:1,lossesToFail:10,pPass:r.pPass,medianDaysToPass:r.medianDaysToPass,pCollect:r.pCollect,ev:r.ev});
  const again=runFunding({...design,riskPct:1},{fan:false});expect(again.pPass).toBe(r.pPass);expect(again.ev).toBe(r.ev);
  const odd=riskTable({...design,riskPct:0.8},runFunding({...design,riskPct:0.8},{fan:false}));
  expect(odd.rows.map(x=>x.riskPct)).toEqual([0.25,0.5,0.75,0.8,1,1.25,1.5,1.75,2]);
  expect(odd.rows.find(x=>x.riskPct===1)!.pPass).toBe(r.pPass);                       // common random numbers: reproducible
  expect(table.rows.find(x=>x.riskPct===table.best)!.ev).toBe(Math.max(...table.rows.map(x=>x.ev)));
 });
 test('net results: mode, median and 95th percentile of every attempt; failures sit in the −fee bin',()=>{
  const nets:number[]=[];for(let i=0;i<r.paths;i++)nets.push(simulatePath(design,rng(pathSeed(design.seed,i))).payouts-100);nets.sort((a,b)=>a-b);
  expect(r.net.median).toBe(rankPercentile(nets,.5));expect(r.net.p95).toBe(rankPercentile(nets,.95));
  expect(r.net.mode).toBe(-100);expect(r.net.binWidth).toBe(100);
  expect(netMode([-50,-50,10,20,30,40],50,10000).value).toBe(20);        // two in the −fee bin, four in [0, 50): that bin wins, its middle value
  expect(netMode([-50,-50,10,20,30],50,10000).value).toBe(20);
  expect(netMode([-50,-50,10,20],50,10000).value).toBe(-50);              // tie → the lower bin
 });
 test('inputs are not rounded before the engine uses them',()=>{
  const a=runFunding({...design,riskPct:0.333},{fan:false}),b=runFunding({...design,riskPct:0.33},{fan:false});
  expect(a.ev).not.toBe(b.ev);
 });
 test('the whole request (main run, benchmark, 9 risk levels) stays fast',()=>{
  const t0=performance.now();const main=runFunding(design);noEdgeBenchmark(design);riskTable(design,main);const ms=performance.now()-t0;
  console.info(`results request: ${ms.toFixed(0)} ms`);expect(ms).toBeLessThan(8000);
 });
});

describe('derived values of the blocks',()=>{
 test('real account: N = floor(max loss ÷ risk); fractions are named only when exact',()=>{
  expect(lossesToFail(10,1)).toBe(10);expect(lossesToFail(10,1.5)).toBe(6);expect(lossesToFail(10,0)).toBeNull();expect(lossesToFail(6,0.6)).toBe(10);
  expect(fractionOfBudget(1,10)).toEqual({kind:'named',key:'tenth'});expect(fractionOfBudget(2,10)).toEqual({kind:'named',key:'fifth'});expect(fractionOfBudget(5,10)).toEqual({kind:'named',key:'half'});
  expect(fractionOfBudget(1,3)).toEqual({kind:'named',key:'third'});expect(fractionOfBudget(2.5,10)).toEqual({kind:'named',key:'quarter'});
  const f=fractionOfBudget(1.5,10);expect(f!.kind).toBe('percent');expect((f as {value:number}).value).toBeCloseTo(15,9);expect(fractionOfBudget(1,0)).toBeNull();
  expect(gaugeMax(10,11)).toBe(14);expect(gaugeMax(10,6)).toBe(13);expect(gaugeMax(null,4)).toBe(7);
 });
 test('business: (1 − q)^n, fee ÷ q, and the edge cases',()=>{
  const b=business(0.59,100,300);expect(b.attempts).toBe(3);expect(b.pNever).toBeCloseTo(0.41**3,12);expect(b.spend).toBeCloseTo(100/0.59,9);
  expect(b.cells.map(c=>c.n)).toEqual([1,3,5,10]);expect(b.cells[3].pNone).toBeCloseTo(0.41**10,12);expect(b.cells[3].cost).toBe(1000);
  expect(business(0,100,300)).toMatchObject({attempts:3,pNever:1,spend:null});
  expect(business(0.5,100,50)).toMatchObject({attempts:0,pNever:1});
  expect(business(0.5,0,0)).toMatchObject({attempts:null,pNever:0,spend:0,free:true});
  expect([noneTone(0.41),noneTone(0.1),noneTone(0.069),noneTone(0.02),noneTone(0.0199)]).toEqual(['loss','warning','warning','warning','profit']);
 });
 test('risk tags and the footer sentence follow the rows',()=>{
  const row=(riskPct:number,pPass:number,days:number|null,ev:number)=>({riskPct,lossesToFail:null,pPass,medianDaysToPass:days,pCollect:0,ev});
  const rows=[row(0.25,0.99,192,259),row(1,0.68,28,826),row(1.5,0.58,14,879),row(2,0.51,9,835)];
  const tags=riskTags(rows,1,1.5);
  expect(tags(0.25)).toEqual({passive:true,aggressive:false,best:false,current:false});expect(tags(1)).toMatchObject({current:true,best:false});
  expect(tags(1.5)).toMatchObject({best:true});expect(tags(2)).toMatchObject({aggressive:true});
  expect(riskTags(rows,1.5,1.5)(1.5)).toMatchObject({best:true,current:true});
  expect(riskSentence(rows,1.5)!.variant).toBe('tradeoff');
  expect(riskSentence(rows,0.25)!.variant).toBe('same');
  expect(riskSentence([row(0.25,0.9,100,10),row(1,0.95,120,50)],1)!.variant).toBe('other');   // not faster: no "aunque fallas más"
 });
 test('sampling margin: 1.96 √(p(1 − p)/N) in points; Wilson near 0 % or 100 %',()=>{
  const m=samplingMargin(5560,10000);expect(m.method).toBe('normal');expect(m.pp).toBeCloseTo(1.959964*Math.sqrt(0.556*0.444/10000)*100,9);
  expect(samplingMargin(3,10000).method).toBe('wilson');expect(samplingMargin(10000,10000).pp).toBeGreaterThan(0);
 });
 test('the low-sample chip: only with own trades and fewer than 30',()=>{
  expect(showLowSample(true,4)).toBe(true);expect(showLowSample(true,30)).toBe(false);expect(showLowSample(false,4)).toBe(false);
 });
});

describe('Test D — formatting',()=>{
 test('probabilities: one decimal; two below 0.1 %; never 0.0 % for a real chance; never 100.0 % short of certain',()=>{
  for(const lang of ['es','en'] as const){setFormatLanguage(lang);
   expect(probability(0.683)).toBe('68.3\u00a0%');expect(probability(0.0006)).toBe('0.06\u00a0%');expect(probability(0.0001)).toBe('0.01\u00a0%');
   expect(probability(0.00003)).toBe('<\u00a00.01\u00a0%');expect(probability(0)).toBe('0.0\u00a0%');expect(probability(0.9996)).toBe('>\u00a099.9\u00a0%');expect(probability(1)).toBe('100.0\u00a0%');
  }
  setFormatLanguage('es');
 });
 test('signs: true minus, no "−0.0 %", no "−$0"',()=>{
  expect(axisPercent(-18)).toBe('−18\u00a0%');expect(percent(-0.04)).not.toContain('−0.0');expect(signedPoints(-0.04)).toBe('0.0');expect(signedPoints(33.12)).toBe('+33.1');expect(signedPoints(-4)).toBe('−4.0');
  expect(signedMoneyDigits(-0.2,'USD',0)).toBe('$0');expect(moneyDigits(-0.2,'USD',0)).toBe('$0');expect(signedMoneyDigits(826.4,'USD',0)).toBe('+$826');expect(signedMoneyDigits(-100,'USD',0)).toBe('−$100');
  expect(moneyDigits(1356,'USD',0)).toBe('$1,356');expect(number(10000,0)).toBe('10,000');
 });
 test('the headline reads as one sentence in both languages',()=>{
  const {en,es}=simulatorMessages,head=(m:typeof en)=>m['sim.r.headline'].replace('{pass}',m['sim.r.headPass'].replace('{n}','68')).replace('{collect}',m['sim.r.headCollect'].replace('{n}','59'));
  expect(head(es)).toBe('De cada 100 challenges que compres, 68 pasan y 59 te pagan al menos un retiro.');
  expect(head(en)).toBe('Out of every 100 challenges you buy, 68 pass and 59 pay you at least one payout.');
 });
 test('the simulator’s text has no "Monte Carlo", no hyphen-minus before numbers, and the same keys in both languages',()=>{
  const {en,es}=simulatorMessages;expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
  for(const v of [...Object.values(en),...Object.values(es)]){expect(v).not.toMatch(/monte\s*carlo/i);expect(v).not.toMatch(/(^|\s)-\d/);}
  const ui=readFileSync('src/features/simulator/funding-results.tsx','utf8');expect(ui).not.toMatch(/toFixed\(|toLocaleString\(/);
 });
});
