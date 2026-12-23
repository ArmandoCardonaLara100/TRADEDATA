import {describe,expect,test} from 'vitest';
import {D} from '@/lib/calculations/decimal';
import {drawdownTracker,numericDrawdown,type DrawdownKind} from '@/lib/analytics/drawdown';
import {bankroll,bestRisk,expectedValue,rng,runFunding,simulatePath,wilson,type FundingInput,type FundingPhase} from '@/lib/simulation/funding';
import {realizedR} from '@/lib/analytics/risk';
import {rSample} from '@/lib/simulation/funding-input';

const phase=(x:Partial<FundingPhase>={}):FundingPhase=>({targetPct:8,maxLossPct:10,dailyLossPct:null,drawdown:'static',minDays:0,maxDays:null,...x});
const base=(x:Partial<FundingInput>={}):FundingInput=>({source:'manual',sample:[],winRate:.5,avgWinR:1,avgLossR:1,riskPct:1,tradesPerDayAvg:5,tradesPerDayMax:5,accountSize:10000,
 phases:[phase()],funded:{maxLossPct:10,dailyLossPct:null,drawdown:'static',splitPct:80,payoutEveryDays:14,firstPayoutDays:14},fee:0,budget:0,paths:10000,fundedMonths:3,seed:20261222,...x});
/** A scripted stream: the day's trade count draws come first (all below p → every trade happens), then the R draws. */
const scripted=(rs:number[],max:number)=>{let day=0,k=0;const per=2*max;return ()=>{const pos=k++%per;if(pos===0&&k>1)day++;if(pos<max)return 0;const idx=day*max+(pos-max);return idx<rs.length?rs[idx]:0.99;};};

describe('Simulador de fondeo — spec tests',()=>{
 test('1. 50 % win, ±1R, risk 1 %, target 8 %, max loss 10 % static → 55.6 % ± 1 pt (gambler’s ruin: 10 ÷ 18)',()=>{
  const r=runFunding(base(),{fan:false});
  expect(Math.abs(r.pPass-10/18)).toBeLessThan(0.01);
  expect(r.reasons.unresolved).toBeLessThan(10);
  expect(r.ci[0]).toBeLessThan(r.pPass);expect(r.ci[1]).toBeGreaterThan(r.pPass);
 });
 test('2. Daily loss 2 % with 5 losing trades per day → every path fails on day 1',()=>{
  const r=runFunding(base({winRate:0,phases:[phase({dailyLossPct:2})]}),{fan:true});
  expect(r.passed).toBe(0);expect(r.reasons.daily).toBe(r.paths);
  // Every path stops on the first day (its curve has one point after the start).
  expect(r.sample).toHaveLength(90);expect(r.sample.every(path=>path.points.length===2&&path.end==='loss')).toBe(true);
  expect(r.sample[0].points[1]).toBeCloseTo(-2,6);
 });
 test('3. each drawdown model: static, end of day, real time (scripted trades)',()=>{
  // Day 1: +6 %, −3 %. Day 2: −5 %. Max loss 10 % (= $1 000 on $10 000), risk 1 % → R values in %.
  const S=10000,run=(drawdown:DrawdownKind,rs:number[])=>simulatePath(base({source:'trades',sample:[6,-3,-5,1],tradesPerDayAvg:2,tradesPerDayMax:2,phases:[phase({targetPct:50,drawdown,maxDays:3})]}),scripted(rs,2));
  // Uniform → index into the sample [6,−3,−5,1]: 0.1 → 6, 0.3 → −3, 0.6 → −5, 0.9 → 1.
  const seq=[0.1,0.3, 0.6,0.9, 0.9,0.9];
  // static: floor 9 000. After day 2: 10 000 + 600 − 300 − 500 = 9 800 → alive. Day 3 ends: +200 → timeout.
  expect(run('static',seq).reason).toBe('timeout');
  // real time: peak 10 600 → floor 9 600; day 2 −500 → 9 800 > 9 600 → alive… then (day 2, +100) 9 900 → timeout.
  expect(run('trailing_intraday',seq).reason).toBe('timeout');
  // A deeper fall breaks real time but not static: day 2 = −5 %, −3 % → 9 500 ≤ 9 600.
  const deep=[0.1,0.3, 0.6,0.3, 0.9,0.9];
  expect(run('static',deep).reason).toBe('timeout');
  expect(run('trailing_intraday',deep).reason).toBe('max');
  // end of day: day 1 closes at 10 300 → floor 9 300 on day 2; 9 500 > 9 300 → alive.
  expect(run('trailing_eod',deep).reason).toBe('timeout');
  void S;
 });
 test('3b. the simulator’s drawdown floors equal the stage ledger’s (Part 2 model)',()=>{
  const r=rng(7);
  for(const kind of ['static','trailing_eod','trailing_intraday'] as const)for(let run=0;run<50;run++){
   const slow=drawdownTracker(kind,new D(5000)),fast=numericDrawdown(kind,5000);let b=5000;
   for(let day=1;day<=8;day++){const n=1+Math.floor(r()*3);for(let j=0;j<n;j++){b=Math.round((b+(r()-0.45)*200)*100)/100;slow.move(new D(b),`2026-12-${String(day).padStart(2,'0')}`);fast.move(b);
     expect(fast.floor(500)).toBeCloseTo(slow.floor(new D(500),`2026-12-${String(day).padStart(2,'0')}`).toNumber(),6);}
    fast.closeDay();}
  }
 });
 test('4. seed: the same seed gives the same result; another seed a different one',()=>{
  const a=runFunding(base({paths:2000,phases:[phase(),phase({targetPct:5})]})),b=runFunding(base({paths:2000,phases:[phase(),phase({targetPct:5})]}));
  const strip=(r:typeof a)=>({...r,elapsedMs:0});
  expect(strip(a)).toEqual(strip(b));
  expect(runFunding(base({paths:2000,seed:1})).passed).not.toBe(a.passed);
 });
 test('5. P = 0.42, N = 3 → 80.5 % (1 − 0.58³)',()=>{
  expect(bankroll(0.42,100,300).pAny).toBeCloseTo(0.804888,6);expect(bankroll(0.42,100,300).attempts).toBe(3);
  expect(bankroll(0.42,100,300).for90).toBe(Math.ceil(Math.log(0.1)/Math.log(0.58)));
  // Edge cases: never passing, always passing, free attempts, budget below one fee.
  expect(bankroll(0,100,1000)).toEqual({attempts:10,pAny:0,for90:null});
  expect(bankroll(1,100,1000).for90).toBe(1);
  expect(bankroll(0.3,0,1000)).toEqual({attempts:null,pAny:1,for90:7});
  expect(bankroll(0.3,100,50).pAny).toBe(0);
 });
 test('6. Account 2.1: four R values (+2, +1, +2, −1), average +1.0, warning shown',()=>{
  const account={initialBalance:'6000',defaultRiskPercent:'0.01'} as never;
  // Risk $60 (1 % of 6 000) per trade.
  const trades=[120,60,120,-60].map((pnl,i)=>({id:`t${i}`,pnl:String(pnl),riskPercent:null,entryPrice:null,stopPrice:null,lots:null,commission:null,symbol:'XAUUSD',closedAt:'2026-12-0'+(i+1)}));
  const sample=rSample(trades as never,account);
  expect(trades.map(t=>realizedR(t as never,account))).toEqual([2,1,2,-1]);
  expect(sample.values).toEqual([2,1,2,-1]);
  const r=runFunding(base({source:'trades',sample:sample.values,paths:500}),{fan:false});
  expect(r.sampleMean).toBeCloseTo(1,10);expect(r.lowSample).toBe(true);expect(r.sampleSize).toBe(4);
 });
});

describe('results math',()=>{
 test('EV = P × average payouts × split − fee; break-even = fee ÷ (payouts × split)',()=>{
  // Average trader payout already includes the split: gross 1 000 × 80 % = 800.
  expect(expectedValue(0.25,800,100)).toEqual({ev:100,breakEven:0.125});
  expect(expectedValue(0.25,0,100)).toEqual({ev:-100,breakEven:null});
 });
 test('Wilson interval contains the estimate and narrows with more paths',()=>{
  const [a,b]=wilson(5556,10000),[c,d]=wilson(556,1000);
  expect(a).toBeLessThan(.5556);expect(b).toBeGreaterThan(.5556);expect(d-c).toBeGreaterThan(b-a);
  expect(b-a).toBeLessThan(0.02);
 });
 test('funded payouts: a sure winner withdraws on schedule; split applies',()=>{
  const r=runFunding(base({winRate:1,paths:100,phases:[phase()],funded:{maxLossPct:10,dailyLossPct:null,drawdown:'static',splitPct:80,payoutEveryDays:30,firstPayoutDays:14}}),{fan:false});
  expect(r.pPass).toBe(1);expect(r.funded.avgPayout).toBeCloseTo(r.funded.avgPayoutGross*0.8,6);expect(r.funded.withPayout).toBe(100);
 });
 test('best risk is one of 0.25 … 2.00 % and is chosen by EV',()=>{
  const r=bestRisk(base({winRate:.45,avgWinR:2,paths:1000,fee:100,phases:[phase(),phase({targetPct:5})]}));
  expect(r.rows.map(x=>x.riskPct)).toEqual([0.25,0.5,0.75,1,1.25,1.5,1.75,2]);
  expect(r.by).toBe('ev');expect(r.rows.find(x=>x.riskPct===r.best)!.ev).toBe(Math.max(...r.rows.map(x=>x.ev)));
 });
 test('10 000 paths, two phases + 3 funded months: time measured',()=>{
  const t0=performance.now();const r=runFunding(base({winRate:.45,avgWinR:2,tradesPerDayAvg:2,tradesPerDayMax:4,phases:[phase({dailyLossPct:5}),phase({targetPct:5,dailyLossPct:5})]}));const ms=performance.now()-t0;
  console.info(`benchmark: 10000 paths in ${ms.toFixed(0)} ms (engine ${r.elapsedMs.toFixed(0)} ms)`);
  expect(ms).toBeLessThan(3000);
 });
});

describe('worker',()=>{
 test('8. the worker answers with progress, the result, then the best-risk sweep, all tagged with the request id',async()=>{
  const {handleFunding}=await import('@/workers/funding-messages');
  const replies:{id:number;type:string;share?:number}[]=[];
  handleFunding({id:7,input:base({paths:2000}),sweep:true},r=>replies.push(r as never));
  const types=replies.map(r=>r.type);
  expect(types.filter(t=>t==='result')).toHaveLength(1);expect(types.at(-1)).toBe('sweep');expect(replies.every(r=>r.id===7)).toBe(true);
  const shares=replies.filter(r=>r.type==='progress').map(r=>r.share!);expect(shares.length).toBeGreaterThan(2);expect(shares).toEqual([...shares].sort((a,b)=>a-b));
 });
 test('8b. a bad input answers with an error, not a crash',async()=>{
  const {handleFunding}=await import('@/workers/funding-messages');const replies:{type:string}[]=[];
  handleFunding({id:1,input:null as never,sweep:false},r=>replies.push(r));expect(replies.map(r=>r.type)).toEqual(['error']);
 });
});

describe('7. saved scenarios',()=>{
 test('the database accepts funding scenarios; an older Monte Carlo row is untouched and opens converted',async()=>{
  const {createSupabaseHarness}=await import('./supabase-harness');const {fromLegacy,fundingScenarioSchema,defaultScenario}=await import('@/lib/simulation/funding-input');
  const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
  const h=await createSupabaseHarness([a,b]);await h.migrate(f=>f<'20261225120000');
  // The shape of the production Monte Carlo scenario (values synthetic).
  const legacy={accounts:100,initialBalance:6000,maxDrawdown:.1,rewardRisk:2,riskPercent:.005,seed:20260922,target:.08,trades:100,trailing:false,winProbability:.35};
  const id=await h.asUser(a,async()=>(await h.db.query<{id:string}>(`insert into public.scenarios(user_id,name,kind,input) values($1,'Mi MC','simulation',$2::jsonb) returning id`,[a,JSON.stringify(legacy)])).rows[0].id);
  const before=await h.asUser(a,async()=>(await h.db.query('select * from public.scenarios where id=$1',[id])).rows[0]);
  await h.asUser(a,async()=>expect(h.db.query(`insert into public.scenarios(user_id,name,kind,input) values($1,'x','funding','{}'::jsonb)`,[a])).rejects.toThrow());
  await h.migrate(f=>f>='20261225120000');
  await h.db.exec((await import('node:fs')).readFileSync(new URL('../supabase/migrations/20261225120000_funding_scenarios.sql',import.meta.url),'utf8'));
  const after=await h.asUser(a,async()=>(await h.db.query('select * from public.scenarios where id=$1',[id])).rows[0]);
  expect(after).toEqual(before);
  const saved=fundingScenarioSchema.parse({...defaultScenario(null),seed:42});
  const fid=await h.asUser(a,async()=>(await h.db.query<{id:string}>(`insert into public.scenarios(user_id,name,kind,input) values($1,'Fondeo','funding',$2::jsonb) returning id`,[a,JSON.stringify(saved)])).rows[0].id);
  // Another user sees neither.
  expect(await h.asUser(b,async()=>(await h.db.query('select id from public.scenarios where id = any($1::uuid[])',[[id,fid]])).rows.length)).toBe(0);
  const round=await h.asUser(a,async()=>(await h.db.query<{input:unknown}>('select input from public.scenarios where id=$1',[fid])).rows[0].input);
  expect(fromLegacy('funding',round)).toEqual(saved);
  const converted=fromLegacy('simulation',legacy)!;
  expect(converted).toMatchObject({source:'manual',winRate:.35,avgWinR:2,avgLossR:1,riskPct:.5,accountSize:6000,seed:20260922,tradesPerDayAvg:1,tradesPerDayMax:1});
  expect(converted.phases).toEqual([{targetPct:8,maxLossPct:10,dailyLossPct:null,drawdown:'static',minDays:0,maxDays:100}]);
  expect(fromLegacy('bankroll',{accountSize:6000,accounts:5,accountCost:27.2,withdrawals:1,withdrawalAmount:120,passRate:.33})).toMatchObject({accountSize:6000,fee:27.2,budget:136});
  expect(fromLegacy('simulation',{nonsense:true})).toBeNull();
 },120000);
 test('the scenario API schema accepts the funding kind and refuses bad rules',async()=>{
  const {scenarioSchema}=await import('@/lib/validation/schemas');const {defaultScenario}=await import('@/lib/simulation/funding-input');
  expect(scenarioSchema.safeParse({name:'x',kind:'funding',input:defaultScenario(null)}).success).toBe(true);
  expect(scenarioSchema.safeParse({name:'x',kind:'funding',input:{...defaultScenario(null),tradesPerDayAvg:5,tradesPerDayMax:2}}).success).toBe(false);
  expect(scenarioSchema.safeParse({name:'x',kind:'funding',input:{...defaultScenario(null),phases:[]}}).success).toBe(false);
 });
});

describe('redirects (spec 3.1)',()=>{
 const target=async(run:()=>unknown)=>{try{await run();return null;}catch(e){return String((e as {digest?:string}).digest??e);}};
 test('/monte-carlo opens the simulator',async()=>{
  const page=(await import('@/app/(workspace)/monte-carlo/page')).default;
  expect(await target(()=>page())).toMatch(/NEXT_REDIRECT;[a-z]+;\/funding-simulator;/);
 });
 test('the old bankroll tab opens the simulator’s budget section; Cuentas fondeadas itself stays',async()=>{
  const page=(await import('@/app/(workspace)/funded-accounts/page')).default;
  expect(await target(()=>page({searchParams:Promise.resolve({tab:'bankroll'})}))).toMatch(/NEXT_REDIRECT;[a-z]+;\/funding-simulator#bankroll;/);
  expect(await target(()=>page({searchParams:Promise.resolve({})}))).toBeNull();
 });
});
