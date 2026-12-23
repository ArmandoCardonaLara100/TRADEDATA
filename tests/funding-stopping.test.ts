import {describe,expect,test} from 'vitest';
import {FAN_WINDOW_DAYS,SAFETY_TRADE_CAP,runFunding,simulatePath,type FundingInput,type FundingPhase} from '@/lib/simulation/funding';
import {simulatorMessages} from '@/lib/simulator-messages';
import {fill} from '@/lib/message-format';
import {axisPercent,setFormatLanguage} from '@/lib/format';

/**
 * Stopping conditions of the Simulador de fondeo (fix Dec 22): an empty "Días máximos" means no time limit;
 * the only other stop is the internal safety cap of 20 000 trades per path ('unresolved').
 */
const phase=(x:Partial<FundingPhase>={}):FundingPhase=>({targetPct:8,maxLossPct:10,dailyLossPct:100,drawdown:'static',minDays:0,maxDays:null,...x});
const input=(x:Partial<FundingInput>={}):FundingInput=>({source:'manual',sample:[],winRate:.5,avgWinR:1,avgLossR:1,riskPct:1,tradesPerDayAvg:1,tradesPerDayMax:1,accountSize:10000,
 phases:[phase()],funded:{maxLossPct:10,dailyLossPct:null,drawdown:'static',splitPct:80,payoutEveryDays:14,firstPayoutDays:14},fee:0,budget:0,paths:10000,fundedMonths:0,seed:20261222,...x});
/** One trade a day, R from the sample [+1, −1]: draw 0 → the day's trade happens, then 0.25 → +1 and 0.75 → −1. */
const script=(moves:number[])=>{let k=0;return ()=>{const pos=k++;if(pos%2===0)return 0;const m=moves[(pos-1)/2];return m===undefined?0.5:m>0?0.25:0.75;};};
const pm=(sample=[1,-1])=>input({source:'trades',sample});

describe('Simulador de fondeo — stopping conditions',()=>{
 test('regression: 50 %, +1 R / −1 R, risk 1 %, 1 trade a day, target 8 %, max loss 10 %, static, daily 100 %, no maximum days → 10 ÷ 18',()=>{
  const cfg=input();
  expect(cfg.phases[0].maxDays).toBeNull();expect(cfg.paths).toBe(10000);
  const r=runFunding(cfg,{fan:false});
  expect(r.pPass).toBeGreaterThanOrEqual(0.546);expect(r.pPass).toBeLessThanOrEqual(0.566);
  expect(r.reasons.unresolved).toBe(0);expect(r.reasons.timeout).toBe(0);expect(r.reasons.daily).toBe(0);
  expect(r.reasons.max).toBe(r.paths-r.passed);
  expect(r.safetyCapHits).toBe(0);expect(r.maxChallengeTrades).toBeLessThan(SAFETY_TRADE_CAP);
 });
 test('1. empty Días máximos: a path still open after 300 days keeps going and passes (no hidden limit)',()=>{
  const moves=[...Array.from({length:300},(_,i)=>i%2?-1:1),...Array(8).fill(1)];
  const o=simulatePath(pm(),script(moves));
  expect(o.passed).toBe(true);expect(o.reason).toBeNull();expect(o.daysToPass).toBe(308);expect(o.challengeTrades).toBe(308);
 });
 test('2. configured Días máximos: the same path stops on that day as "se acabó el tiempo"',()=>{
  const moves=Array.from({length:300},(_,i)=>i%2?-1:1);
  const o=simulatePath({...pm(),phases:[phase({maxDays:30})]},script(moves));
  expect(o.passed).toBe(false);expect(o.reason).toBe('timeout');expect(o.challengeTrades).toBe(30);
 });
 test('3. reaching the target before the safety cap passes; the exact boundary counts',()=>{
  const o=simulatePath(pm(),script(Array(8).fill(1)));
  expect(o.passed).toBe(true);expect(o.challengeTrades).toBe(8);
  // Floating point: 2 × (0.05 % of 12 345.67) is 1e-12 below 0.1 % of it; the tolerance counts it as reached.
  const f=simulatePath({...pm(),accountSize:12345.67,riskPct:0.05,phases:[phase({targetPct:0.1})]},script([1,1]));
  expect(f.passed).toBe(true);expect(f.challengeTrades).toBe(2);
 });
 test('4. reaching the max loss before the safety cap fails with "max"',()=>{
  const o=simulatePath(pm(),script(Array(10).fill(-1)));
  expect(o.passed).toBe(false);expect(o.reason).toBe('max');expect(o.challengeTrades).toBe(10);
 });
 test('5. a path that can never end stops at exactly 20 000 trades',()=>{
  const r=runFunding(input({avgWinR:0,avgLossR:0,paths:3}),{fan:true});
  expect(r.passed).toBe(0);expect(r.reasons.unresolved).toBe(3);expect(r.safetyCapHits).toBe(3);expect(r.maxChallengeTrades).toBe(SAFETY_TRADE_CAP);
  // The fan chart keeps its window; the result does not depend on it.
  expect(r.fanWindow).toBeLessThanOrEqual(FAN_WINDOW_DAYS);expect(r.fanTruncated).toBe(3);
 });
 test('6. "Sin resolver" only for the safety cap: never for a configured maximum, never on time when it is empty',()=>{
  const capped=runFunding(input({avgWinR:0,avgLossR:0,paths:2}),{fan:false});
  expect(capped.reasons.timeout).toBe(0);expect(capped.reasons.unresolved).toBe(2);
  const limited=runFunding(input({avgWinR:0,avgLossR:0,paths:2,phases:[phase({maxDays:365})]}),{fan:false});
  expect(limited.reasons.unresolved).toBe(0);expect(limited.reasons.timeout).toBe(2);
  // With almost no trades per day the day safeguard also ends as 'unresolved', never 'timeout'.
  const idle=simulatePath(input({tradesPerDayAvg:0,tradesPerDayMax:1}),()=>0.5);
  expect(idle.reason).toBe('unresolved');
  // Two phases share the 20 000 trades of the path.
  const two=runFunding(input({avgWinR:0,avgLossR:0,paths:1,phases:[phase(),phase({targetPct:5})]}),{fan:false});
  expect(two.maxChallengeTrades).toBe(SAFETY_TRADE_CAP);expect(two.phases[1].reached).toBe(0);
 });
 test('7. the tooltip explains the safety cap in both languages; same keys',()=>{
  const es=fill(simulatorMessages.es['sim.reasonTip.unresolved'],{cap:SAFETY_TRADE_CAP.toLocaleString('es-MX')});
  const en=fill(simulatorMessages.en['sim.reasonTip.unresolved'],{cap:SAFETY_TRADE_CAP.toLocaleString('en-US')});
  expect(es).toContain('Una ruta llegó al límite de seguridad de 20,000 trades sin alcanzar el objetivo ni el límite de pérdida.');
  expect(es).toContain('no una regla de la firma');
  expect(en).toContain('internal safety limit of 20,000 trades');expect(en).toContain('not a firm rule');
  expect(simulatorMessages.es['sim.reasonTip.timeout']).toContain('Días máximos');
  expect(Object.keys(simulatorMessages.es).sort()).toEqual(Object.keys(simulatorMessages.en).sort());
 });
 test('chart axis: true minus sign and a space before %, no forced decimal',()=>{
  for(const lang of ['es','en'] as const){setFormatLanguage(lang);
   expect(axisPercent(-18)).toBe('\u221218\u00a0%');expect(axisPercent(12)).toBe('12\u00a0%');expect(axisPercent(2.5)).toBe('2.5\u00a0%');expect(axisPercent(0)).toBe('0\u00a0%');}
  setFormatLanguage('es');
 });
});
