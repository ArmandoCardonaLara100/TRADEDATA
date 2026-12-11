import {describe,expect,test} from 'vitest';
import {DEFAULT_RULES,normalizeRules} from '@/lib/analytics/session';
import {PLAN_IDS,accountRules,dailyLossHits,dailyLossLimits,defaultPlan,initialPlanAnswers,itemsToConfirm,planItems,planOf,rulesFromPlan,withAccountRules,ruleOption,totalLossRules} from '@/lib/session-plan';
import {missingRequired,suggestions,type Answers,type Block,type PlanItem} from '@/lib/session-templates';
import {templateSchema,sessionStartSchema,answersSchema} from '@/lib/validation/schemas';
import type {TradingAccount} from '@/types/trading';

const ACCOUNT='11111111-1111-4111-8111-111111111111';
const account=(over:Partial<TradingAccount>={}):TradingAccount=>({id:ACCOUNT,name:'FundedNext 146864',currency:'USD',initialBalance:'5000',breakEvenBand:'15',sourceSheet:null,baselineBreakEven:false,riskMetric:'planned',createdAt:'',
 accountType:'funded',currentPhase:null,rules:[],color:'',defaultRiskPercent:'0.005',
 activeStage:{id:'s',accountId:ACCOUNT,stage:'funded',stageOrder:3,startedAt:'2026-12-01 00:00:00',endedAt:null,startingBalance:'5000',profitTargetPct:null,maxLossPct:'10',dailyLossPct:'5',drawdownType:'static',profitSplitPct:'80',templateId:null,note:''},...over});

describe('default plan',()=>{
 test('three blocks: title, today’s rules from the saved plan (required) and intention',()=>{
  const plan=defaultPlan(DEFAULT_RULES,'es');
  expect(plan.map(b=>[b.id,b.kind,b.type??null,b.label])).toEqual([[PLAN_IDS.title,'section',null,'Mi plan de hoy'],[PLAN_IDS.rules,'field','checklist','Reglas del día'],[PLAN_IDS.intention,'field','long_text','Intención de hoy']]);
  expect(plan[1].required).toBe(true);expect(plan[1].help).toBe('Se revisan solas al cerrar la sesión.');
  expect(plan[2].help).toBe('Una frase. Ej.: ejecutar mi plan, no perseguir el resultado.');
  expect(plan[1].rules).toEqual([{key:'maxTrades',value:2},{key:'riskPct',value:0.5},{key:'newsBufferMin',value:15},{key:'stopAfterLosses',value:2}]);
  expect(plan[1].options).toHaveLength(4);
 });
 test('keeps the trader’s saved rules (only those switched on) and setups',()=>{
  const saved=normalizeRules({maxTrades:{enabled:true,value:3},riskPct:{enabled:false,value:1},newsBufferMin:{enabled:false,value:15},stopAfterLosses:{enabled:true,value:1},allowedSetups:{enabled:true,value:['ORB','FVG']}});
  expect(defaultPlan(saved,'en')[1].rules).toEqual([{key:'maxTrades',value:3},{key:'stopAfterLosses',value:1},{key:'allowedSetups',value:['ORB','FVG']}]);
 });
 test('a format with its own plan keeps it; one without gets the default plan',()=>{
  const own:Block[]=[{id:'x',kind:'field',type:'long_text',label:'Mine'}];
  expect(planOf({plan:own},DEFAULT_RULES,'en')).toBe(own);
  expect(planOf({plan:null},DEFAULT_RULES,'en').map(b=>b.id)).toEqual([PLAN_IDS.title,PLAN_IDS.rules,PLAN_IDS.intention]);
  expect(planOf(undefined,null,'en')).toHaveLength(3);
 });
 test('the default plan and every suggestion pass the server’s format validation',()=>{
  for(const lang of ['es','en'] as const){
   const plan=[...defaultPlan(DEFAULT_RULES,lang),...suggestions('plan',lang).map((b,i)=>({...b,id:`s${i}`}))];
   expect(templateSchema.safeParse({name:'X',pre:[],plan,post:[]}).success).toBe(true);
  }
 });
});

describe('today’s plan in a session',()=>{
 const plan=defaultPlan(DEFAULT_RULES,'en');
 test('starts with every checklist item ticked; unticking only changes the answer, never the format',()=>{
  const answers=initialPlanAnswers(plan),before=JSON.stringify(plan);
  const items=answers[PLAN_IDS.rules] as PlanItem[];
  expect(items.every(i=>i.on)).toBe(true);
  items[0]={...items[0],on:false};
  expect(JSON.stringify(plan)).toBe(before);
  expect(planItems(plan[1],answers[PLAN_IDS.rules]).filter(i=>i.on)).toHaveLength(3);
 });
 test('the session rules come from ticked rule items; unticked rules are off',()=>{
  const answers=initialPlanAnswers(plan),items=answers[PLAN_IDS.rules] as PlanItem[];
  items[0]={...items[0],rule:{key:'maxTrades',value:4}};items[2]={...items[2],on:false};
  const rules=rulesFromPlan(plan,answers);
  expect(rules.maxTrades).toEqual({enabled:true,value:4});expect(rules.newsBufferMin.enabled).toBe(false);expect(rules.riskPct).toEqual({enabled:true,value:0.5});
 });
 test('a "max trades" number answer applies; with a checklist rule too, the stricter one wins',()=>{
  const blocks:Block[]=[...plan,{id:'n',kind:'field',type:'number',label:'Máximo de trades hoy',unit:'trades',semanticKey:'max_trades'}];
  expect(rulesFromPlan(blocks,{...initialPlanAnswers(blocks),n:1}).maxTrades).toEqual({enabled:true,value:1});
  expect(rulesFromPlan(blocks,{...initialPlanAnswers(blocks),n:5}).maxTrades).toEqual({enabled:true,value:2});
  // A number block titled like a rule but without a meaning set does nothing.
  const untagged:Block[]=[{id:'m',kind:'field',type:'number',label:'Máximo de trades hoy'}];
  expect(rulesFromPlan(untagged,{m:1}).maxTrades.enabled).toBe(false);
 });
 test('a required checklist with nothing ticked blocks “Next”',()=>{
  const answers=initialPlanAnswers(plan);
  expect(missingRequired(plan,answers,{})).toEqual([]);
  answers[PLAN_IDS.rules]=(answers[PLAN_IDS.rules] as PlanItem[]).map(i=>({...i,on:false}));
  expect(missingRequired(plan,answers,{}).map(b=>b.id)).toEqual([PLAN_IDS.rules]);
 });
 test('ticked items without a rule are asked at close; rule items are checked automatically',()=>{
  const block:Block={id:'c',kind:'field',type:'checklist',label:'R',options:['Max 2 trades','No revenge trading','Wait for the 5m close'],rules:[{key:'maxTrades',value:2},null,null]};
  const answers:Answers={c:planItems(block,undefined).map((i,k)=>k===2?{...i,on:false}:i)};
  expect(itemsToConfirm([block],answers)).toEqual(['No revenge trading']);
 });
 test('session answers with today’s checklist pass the server’s answer validation',()=>{
  const answers=initialPlanAnswers(plan);answers[PLAN_IDS.intention]='Execute';
  expect(answersSchema.safeParse(answers).success).toBe(true);
  const body={localDate:'2026-12-11',rules:rulesFromPlan(plan,answers),accounts:[{accountId:ACCOUNT,riskPct:''}],template:{name:'X',pre:[],plan,post:[]},planAnswers:answers};
  expect(sessionStartSchema.safeParse(body).success).toBe(true);
 });
});

describe('daily max loss',()=>{
 const blocks:Block[]=[{id:'loss',kind:'field',type:'number',label:'Pérdida máxima hoy',unit:'usd',semanticKey:'daily_max_loss'},{id:'pct',kind:'field',type:'number',label:'Pérdida máxima (%)',unit:'pct',semanticKey:'daily_max_loss'}];
 const day=(todayNet:number)=>[{accountId:ACCOUNT,name:'One',currency:'USD',riskBase:5000,todayNet}];
 test('an amount limit is reached when today’s loss is at least the limit',()=>{
  const limits=dailyLossLimits(blocks,{loss:200});
  expect(dailyLossHits(limits,day(-199.99))).toEqual([]);
  const hits=dailyLossHits(limits,day(-200));
  expect(hits).toHaveLength(1);expect(hits[0]).toMatchObject({accountId:ACCOUNT,limit:200,loss:200,label:'Pérdida máxima hoy'});
 });
 test('a % limit uses the account’s risk base; the same event has the same key (one alert)',()=>{
  const limits=dailyLossLimits(blocks,{pct:2});
  const first=dailyLossHits(limits,day(-100)),later=dailyLossHits(limits,day(-140));
  expect(first[0].limit).toBe(100);expect(first[0].key).toBe(later[0].key);
 });
 test('no answer, a profit, or no meaning set: no alert',()=>{
  expect(dailyLossLimits(blocks,{})).toEqual([]);
  expect(dailyLossHits(dailyLossLimits(blocks,{loss:200}),day(300))).toEqual([]);
  expect(dailyLossLimits([{id:'x',kind:'field',type:'number',label:'Pérdida máxima del día'}],{x:100})).toEqual([]);
 });
});

describe('funded account rules',()=>{
 test('adds the account’s real limits: daily loss, total loss and risk per trade',()=>{
  expect(accountRules(account())).toEqual([{key:'dailyLossPct',value:5,accountId:ACCOUNT},{key:'maxLossPct',value:10,accountId:ACCOUNT},{key:'riskPct',value:0.5}]);
 });
 test('limits the account doesn’t have are not invented',()=>{
  expect(accountRules(account({defaultRiskPercent:null,activeStage:{...account().activeStage!,dailyLossPct:null}}))).toEqual([{key:'maxLossPct',value:10,accountId:ACCOUNT}]);
  expect(accountRules(account({defaultRiskPercent:null,activeStage:null}))).toEqual([]);
 });
 test('loading twice does not duplicate rules',()=>{
  const plan=defaultPlan(DEFAULT_RULES,'es')[1],text=(r:Parameters<typeof ruleOption>[0])=>ruleOption(r,'es','FundedNext 146864');
  const once=withAccountRules(plan,accountRules(account()),text,12);
  expect(once.added).toBe(2);expect(once.skipped).toBe(1); // risk per trade was already in the plan
  const twice=withAccountRules(once.block,accountRules(account()),text,12);
  expect(twice.added).toBe(0);expect(twice.block.options).toEqual(once.block.options);
  expect(once.block.options!.length).toBe(once.block.rules!.length);
  expect(templateSchema.safeParse({name:'X',pre:[],plan:[once.block],post:[]}).success).toBe(true);
  expect(totalLossRules([once.block],initialPlanAnswers([once.block]))).toHaveLength(1);
 });
});

describe('format validation',()=>{
 test('a unit and a meaning are only for number blocks; rules must match the items',()=>{
  const bad1={name:'X',pre:[],plan:[{id:'a',kind:'field',type:'long_text',label:'A',unit:'usd'}],post:[]};
  const bad2={name:'X',pre:[],plan:[{id:'a',kind:'field',type:'checklist',label:'A',options:['x','y'],rules:[null]}],post:[]};
  const bad3={name:'X',pre:[],plan:[{id:'a',kind:'field',type:'number',label:'A',semanticKey:'anything'}],post:[]};
  for(const body of [bad1,bad2,bad3])expect(templateSchema.safeParse(body).success).toBe(false);
 });
 test('formats saved before the plan (no plan key) still validate',()=>{
  expect(templateSchema.safeParse({name:'X',pre:[],post:[]}).success).toBe(true);
 });
});
