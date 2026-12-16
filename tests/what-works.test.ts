import {describe,expect,test} from 'vitest';
import {bestAndWorst,baseline,groupUnits,heatmap,hourBucket,measureValue,rrBucket,weekday,type InsightUnit} from '@/lib/analytics/what-works';

let n=0;
const unit=(r:number|null,extra:Partial<InsightUnit>={}):InsightUnit=>({direction:'',key:`u${++n}`,date:'2026-12-03',time:'08:30',r,usd:(r??0)*100,
 outcome:r===null?'breakeven':r>0?'win':r<0?'loss':'breakeven',rewardRisk:2.5,setup:'NY Reversal',symbol:'GBPUSD',session:'London',accountIds:['a'],...extra});

describe('buckets',()=>{
 test('planned R:R buckets have closed lower bounds',()=>{
  expect([0.5,1,1.49,1.5,2,2.99,3,10,null].map(v=>rrBucket(v))).toEqual(['<1','1-1.5','1-1.5','1.5-2','2-3','2-3','>3','>3',null]);
 });
 test('entry hour buckets use the journal time as recorded',()=>{
  expect(['00:10','02:59','03:00','07:59','08:00','09:59','10:00','11:59','12:00','23:00',null].map(v=>hourBucket(v))).toEqual(['00-03','00-03','03-06','06-08','08-10','08-10','10-12','10-12','12+','12+',null]);
 });
 test('weekdays come from the date only, never shifted by a timezone',()=>{
  expect(['2026-11-30','2026-12-03','2026-12-06','bad',null].map(v=>weekday(v))).toEqual(['mon','thu','sun',null,null]);
 });
});

describe('groups and measures',()=>{
 const units=[unit(2,{rewardRisk:2.5}),unit(-1,{rewardRisk:2.5}),unit(3,{rewardRisk:2.2}),unit(-1,{rewardRisk:0.8}),unit(-1,{rewardRisk:0.5}),unit(0,{rewardRisk:null})];
 test('groups follow bucket order and measure expectancy, win rate, net and profit factor',()=>{
  const groups=groupUnits(units,'rr',3);
  expect(groups.map(g=>g.key)).toEqual(['<1','2-3']);
  expect(groups[1]).toMatchObject({count:3,wins:2,losses:1,expectancy:4/3,netR:4,profitFactor:5,small:false});
  expect(groups[0]).toMatchObject({count:2,winRate:0,expectancy:-1,profitFactor:0,small:true});
  expect(measureValue(groups[1],'winRate')).toBeCloseTo(2/3);
  expect([baseline('expectancy'),baseline('winRate'),baseline('profitFactor')]).toEqual([0,0.5,1]);
 });
 test('an execution-mode unit counts in each account; idea mode counts once',()=>{
  const multi=[unit(1,{accountIds:['a','b']}),unit(-1,{accountIds:['b']})];
  expect(groupUnits(multi,'account').map(g=>[g.key,g.count])).toEqual([['b',2],['a',1]]);
 });
 test('profit factor falls back to money when some units lack R',()=>{
  const mixed=[unit(2),{...unit(null),usd:-50,outcome:'loss' as const}];
  expect(groupUnits(mixed,'setup')[0].profitFactor).toBe(4);
 });
 test('best and worst prefer groups with enough sample',()=>{
  const g=groupUnits([...Array(10)].map(()=>unit(0.5,{setup:'A'})).concat([unit(3,{setup:'B'}),...[...Array(10)].map(()=>unit(-0.2,{setup:'C'}))]),'setup',10);
  expect(bestAndWorst(g)).toMatchObject({best:{key:'A'},worst:{key:'C'},small:1,total:3});
  expect(bestAndWorst(groupUnits([unit(1,{setup:'X'})],'setup',10))).toMatchObject({best:{key:'X',small:true},worst:null});
  // Only small losing groups: the worst is still shown, flagged as small.
  expect(bestAndWorst(groupUnits([...Array(10)].map(()=>unit(0.5,{setup:'A'})).concat([unit(-1,{setup:'B'})]),'setup',10)).worst).toMatchObject({key:'B',small:true});
 });
});

describe('heatmap',()=>{
 test('expectancy by hour bucket and weekday; weekends only when traded',()=>{
  const map=heatmap([unit(1,{date:'2026-11-30',time:'08:10'}),unit(-1,{date:'2026-11-30',time:'09:50'}),unit(2,{date:'2026-12-01',time:'13:00'}),unit(null,{date:'2026-12-02'})]);
  expect(map.days).toEqual(['mon','tue','wed','thu','fri']);
  expect(map.cell('08-10','mon')).toEqual({expectancy:0,count:2});
  expect(map.cell('12+','tue')).toEqual({expectancy:2,count:1});
  expect(map.cell('08-10','wed')).toBeNull();
  expect(heatmap([unit(1,{date:'2026-12-05'})]).days).toContain('sat');
 });
});
