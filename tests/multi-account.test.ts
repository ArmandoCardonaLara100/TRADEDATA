import {describe,expect,test} from 'vitest';
import {
 accountBreakdown,buildUnits,closestToLimit,combinedCurve,executionR,ideaOutcome,inPeriod,latestIdeas,
 lossRoom,periodBounds,scopedAnalytics,summarizeScope,
} from '@/lib/analytics/multi-account';
import {calculateAnalytics} from '@/lib/analytics/journal';
import type {Trade,TradingAccount} from '@/types/trading';

let seq=0;
function trade(accountId:string,ideaId:string,pnl:string|null,extra:Partial<Trade>={}):Trade{
 seq++;
 return {id:`t${seq}`,accountId,ideaId,sequence:seq,date:'2026-11-20',tradeTime:`08:${String(seq).padStart(2,'0')}`,grossPnl:pnl,commission:'0',
  symbol:'GBPUSD',riskPercent:'0.005',rewardRisk:'2',duration:null,pnl,notes:'',feelings:'',evidenceUrl:'',additionalEvidenceUrls:[],
  evidencePath:'',additionalEvidencePaths:[],strategy:'NY Reversal',setupGrade:'',mindset:'',direction:'short',session:'',tags:'',
  sourceRow:null,version:1,...extra};
}
function account(id:string,size:string,extra:Partial<TradingAccount>={}):TradingAccount{
 return {id,name:id,currency:'USD',initialBalance:size,breakEvenBand:'15',sourceSheet:null,baselineBreakEven:false,riskMetric:'planned',
  createdAt:'2026-11-01',accountType:null,currentPhase:null,rules:[],color:'',defaultRiskPercent:null,...extra};
}

// $5K and $20K accounts risking 0.5%: 1R = $25 and $100.
const small=account('small','5000'),large=account('large','20000');
const X1=trade('small','X','50'),X2=trade('large','X','200');      // one idea, +2R on both
const Y=trade('large','Y','-100');                                  // -1R
const Z=trade('small','Z','-25');                                   // -1R
const open=trade('large','W',null);
const sample=[X1,X2,Y,Z,open];

describe('R normalization across account sizes',()=>{
 test('the same idea is +2R on a $5K and a $20K account',()=>{
  expect(executionR(X1,small)).toBe(2);
  expect(executionR(X2,large)).toBe(2);
 });
 test('account default risk is the 1R fallback; no risk means no R',()=>{
  const noRisk=trade('small','N','50',{riskPercent:null});
  expect(executionR(noRisk,small)).toBeNull();
  expect(executionR(noRisk,{...small,defaultRiskPercent:'0.01'})).toBe(1);
  expect(executionR({...noRisk,riskPercent:'0.0025'},{...small,defaultRiskPercent:'0.01'})).toBe(4);
 });
});

describe('idea vs execution dedupe',()=>{
 test('counts, win rate and expectancy dedupe by idea; $ always sums executions',()=>{
  const idea=summarizeScope(sample,[small,large],'idea'),execution=summarizeScope(sample,[small,large],'execution');
  expect(idea).toMatchObject({units:3,ideas:3,executions:4,open:1,wins:1,losses:2,breakEven:0});
  expect(execution).toMatchObject({units:4,ideas:3,executions:4,wins:2,losses:2});
  expect(idea.winRate).toBeCloseTo(1/3);
  expect(execution.winRate).toBe(.5);
  expect(idea.net.usd).toBe(125);
  expect(execution.net.usd).toBe(125);
  expect(idea.net.pct).toBe(.5); // 125 / 25,000
  expect(idea.net.r).toBe(0);    // +2R -1R -1R
  expect(execution.net.r).toBe(2);
  expect(idea.expectancy.r).toBe(0);
  expect(execution.expectancy.r).toBe(.5);
  expect(idea.expectancy.usd).toBeCloseTo(125/3);
  expect(idea.averageWinR).toBe(2);
 });
 test('an idea unit averages R and % across its executions',()=>{
  const units=buildUnits(sample,new Map([[small.id,small],[large.id,large]]),'idea');
  const x=units.find(u=>u.ideaId==='X')!;
  expect(x).toMatchObject({usd:250,r:2,pct:1,accountIds:['small','large'],outcome:'win'});
 });
 test('disagreeing executions are judged by average R against the average band in R',()=>{
  const map=new Map([[small.id,small],[large.id,large]]);
  // +$10 on small is 0.4R (inside its 0.6R band); +$100 on large is 1R (outside 0.15R).
  expect(ideaOutcome([trade('small','M','10'),trade('large','M','100')],map)).toBe('win');
  expect(ideaOutcome([trade('small','M','-10'),trade('large','M','10')],map)).toBe('breakeven');
  // Without risk on every execution: summed P&L against summed $ bands.
  expect(ideaOutcome([trade('small','M','20',{riskPercent:null}),trade('large','M','5',{riskPercent:null})],map)).toBe('breakeven');
  expect(ideaOutcome([trade('small','M','20',{riskPercent:null}),trade('large','M','11',{riskPercent:null})],map)).toBe('win');
 });
 test('units are chronological with undated trades last',()=>{
  const a=trade('small','A','1',{date:null}),b=trade('small','B','1',{date:'2026-01-02',tradeTime:'09:00'}),c=trade('small','C','1',{date:'2026-01-02',tradeTime:'08:00'});
  expect(buildUnits([a,b,c],new Map([[small.id,small]]),'execution').map(u=>u.key)).toEqual([c.id,b.id,a.id]);
 });
});

describe('loss limits and per-account breakdown',()=>{
 const challenge=account('c','5000',{accountType:'challenge',currentPhase:1,rules:[{phaseNumber:1,profitTarget:'8',maxLossLimit:'8',dailyLossLimit:'4',drawdownType:'static'}]});
 const funded=account('f','10000',{accountType:'funded',rules:[{phaseNumber:null,profitTarget:'1',maxLossLimit:'10',dailyLossLimit:'5',drawdownType:'trailing'}]});
 test('static floor is starting balance minus the limit',()=>{
  expect(lossRoom([trade('c','1','-100')],challenge)).toMatchObject({limit:400,floor:4600,room:300,usedPct:25,roomPctOfSize:6,breached:false});
 });
 test('trailing floor follows the peak and locks at the starting balance',()=>{
  expect(lossRoom([trade('f','1','500'),trade('f','2','-200')],funded)).toMatchObject({floor:9500,room:800,usedPct:20});
  expect(lossRoom([trade('f','1','2000')],funded)).toMatchObject({floor:10000,room:2000,usedPct:0});
  expect(lossRoom([trade('f','1','-1000')],funded)).toMatchObject({room:0,breached:true,usedPct:100});
 });
 test('accounts without rules have no loss room or target',()=>{
  expect(lossRoom([],small)).toBeNull();
  expect(accountBreakdown([X1],small)).toMatchObject({target:null,loss:null,ops:1});
 });
 test('breakdown reports progress to target and the closest account',()=>{
  const trades=[trade('c','1','200'),trade('c','2','-100'),trade('f','3','-588')];
  const rows=[accountBreakdown(trades,challenge),accountBreakdown(trades,funded)];
  expect(rows[0]).toMatchObject({ops:2,winRate:.5,balance:5100,net:{usd:100,pct:2,r:4},target:{targetPct:8,progressPct:25,reachedPct:2}});
  expect(rows[1].target).toMatchObject({targetPct:1,progressPct:0});
  // A period filter changes the result but never the balance or the loss room.
  expect(accountBreakdown([],challenge,trades)).toMatchObject({ops:0,net:{usd:0},balance:5100,loss:{room:500}});
  expect(closestToLimit(rows)?.accountId).toBe('f');
 });
});

describe('curves, latest ideas and scoped statistics',()=>{
 test('combined curve tracks each account and the total in $, % and R',()=>{
  const points=combinedCurve(sample,[small,large],'idea'),last=points.at(-1)!;
  expect(points).toHaveLength(4);
  expect(last.values.total).toEqual({usd:125,pct:.5,r:0});
  expect(last.values.small).toEqual({usd:25,pct:.5,r:1});
  expect(last.values.large).toEqual({usd:100,pct:.5,r:1});
  expect(combinedCurve(sample,[small,large],'execution').at(-1)!.values.total.r).toBe(2);
 });
 test('curve is downsampled but keeps its final point',()=>{
  const many=Array.from({length:50},(_,i)=>trade('small',`I${i}`,'1'));
  const points=combinedCurve(many,[small],'idea',10);
  expect(points).toHaveLength(10);
  expect(points.at(-1)!.values.total.usd).toBe(50);
 });
 test('latest ideas show how many accounts each idea ran on',()=>{
  const ideas=latestIdeas(sample,[small,large]);
  expect(ideas[0]).toMatchObject({ideaId:'W',open:true,usd:null});
  expect(ideas.find(i=>i.ideaId==='X')).toMatchObject({accountIds:['small','large'],usd:250,r:2});
 });
 test('one account keeps the exact single-account calculation',()=>{
  expect(scopedAnalytics([X1,Z],[small],'idea')).toEqual(calculateAnalytics([X1,Z],small));
 });
 test('several accounts combine capital and dedupe outcomes',()=>{
  const idea=scopedAnalytics(sample,[small,large],'idea'),execution=scopedAnalytics(sample,[small,large],'execution');
  expect(idea).toMatchObject({total:3,open:1,wins:1,losses:2,netProfit:125,balance:25125,totalR:0});
  expect(execution).toMatchObject({total:4,wins:2,losses:2,netProfit:125,totalR:2});
  expect(idea.roi).toBe(.5);
 });
});

describe('period filter',()=>{
 test('bounds are inclusive and undated trades only count for all time',()=>{
  expect(periodBounds('all','2026-12-03')).toEqual({from:null,to:null});
  expect(periodBounds('month','2026-12-03')).toEqual({from:'2026-12-01',to:'2026-12-03'});
  expect(periodBounds('ytd','2026-12-03')).toEqual({from:'2026-01-01',to:'2026-12-03'});
  expect(periodBounds('30d','2026-12-03')).toEqual({from:'2026-11-04',to:'2026-12-03'});
  expect(inPeriod({date:null},periodBounds('month','2026-12-03'))).toBe(false);
  expect(inPeriod({date:null},periodBounds('all','2026-12-03'))).toBe(true);
 });
});

import {resolveScope} from '@/lib/scope';
describe('account scope',()=>{
 const ids=['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc'];
 const owned=[{id:ids[0],accountType:'challenge' as const},{id:ids[1],accountType:'funded' as const},{id:ids[2],accountType:'funded' as const}];
 const groups=[{id:'g1',name:'NY',accountIds:[ids[0],ids[1],'dddddddd-dddd-4ddd-8ddd-dddddddddddd']}];
 test('resolves all, funded, groups and explicit selections',()=>{
  expect(resolveScope(null,owned,groups)).toEqual({key:'all',kind:'all',accountIds:ids,groupId:null});
  expect(resolveScope('funded',owned,groups).accountIds).toEqual([ids[1],ids[2]]);
  expect(resolveScope('g:g1',owned,groups)).toEqual({key:'g:g1',kind:'group',accountIds:[ids[0],ids[1]],groupId:'g1'});
  expect(resolveScope(`a:${ids[2]},${ids[0]}`,owned,groups)).toEqual({key:`a:${ids[0]},${ids[2]}`,kind:'accounts',accountIds:[ids[0],ids[2]],groupId:null});
  expect(resolveScope(ids[1],owned,groups).accountIds).toEqual([ids[1]]);
 });
 test('never includes accounts the user does not own',()=>{
  expect(resolveScope('a:dddddddd-dddd-4ddd-8ddd-dddddddddddd',owned,groups).kind).toBe('all');
  expect(resolveScope('g:missing',owned,groups).kind).toBe('all');
  expect(resolveScope('funded',[owned[0]],[]).kind).toBe('all');
 });
});

import {suggestExecutionLinks} from '@/lib/analytics/multi-account';
describe('link suggestions',()=>{
 test('matches same day, instrument and direction within the window on different accounts',()=>{
  const a=trade('small','s1','50',{symbol:'GBP/USD',tradeTime:'08:12:00'}),b=trade('large','s2','200',{symbol:'gbpusd',tradeTime:'08:15:00'});
  const late=trade('large','s3','10',{tradeTime:'09:30:00'}),sameAccount=trade('small','s4','10',{tradeTime:'08:13:00'});
  const otherSide=trade('large','s5','10',{tradeTime:'08:13:00',direction:'long'}),linked=trade('large','X','10',{tradeTime:'08:12:00'});
  const suggestions=suggestExecutionLinks([a,b,late,sameAccount,otherSide,linked,X1]);
  expect(suggestions).toHaveLength(1);
  expect(suggestions[0]).toMatchObject({tradeIds:[a.id,b.id],usd:250});
 });
});
