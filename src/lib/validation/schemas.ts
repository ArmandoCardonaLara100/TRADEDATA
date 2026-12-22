import {fundingScenarioSchema} from '../simulation/funding-input';
import { z } from 'zod';
const decimal = (min:number,max:number)=>z.union([z.string().trim().min(1).regex(/^-?\d+(\.\d{1,8})?$/,'Use a number with up to 8 decimal places.'),z.number().finite()]).transform(String).refine(v=>Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max,`Must be between ${min} and ${max}.`);
const nullableDecimal=(min:number,max:number)=>z.preprocess(v=>v===''||v===undefined?null:v,decimal(min,max).nullable());
const optionalText=(max:number)=>z.string().trim().max(max).default('');
const evidenceLink=z.union([z.literal(''),z.url().max(2048).refine(v=>['https:','http:'].includes(new URL(v).protocol),'Use an HTTP or HTTPS link.')]);
const accountRuleSchema=z.object({
 phaseNumber:z.number().int().min(1).max(20).nullable(),
 profitTarget:decimal(0.01,100),maxLossLimit:decimal(0.01,100),dailyLossLimit:decimal(0.01,100),
 drawdownType:z.enum(['static','trailing','trailing_eod','trailing_intraday']),
}).refine(rule=>Number(rule.dailyLossLimit)<=Number(rule.maxLossLimit),{path:['dailyLossLimit'],message:'Daily loss cannot exceed the maximum loss limit.'});
export const accountIdentitySchema=z.object({
 name:z.string().trim().min(1).max(80),currency:z.enum(['USD','EUR','GBP','MXN']).default('USD'),
 initialBalance:decimal(0.01,1e12),breakEvenBand:decimal(0,1e9).default('15'),
});
export const accountSchema=accountIdentitySchema.extend({
 accountType:z.enum(['challenge','funded','own_capital','demo']),
 currentPhase:z.number().int().min(1).max(20).nullable().default(null),rules:z.array(accountRuleSchema).max(20).default([]),
 color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
 defaultRiskPercent:z.preprocess(v=>v===''?null:v,decimal(0.00000001,1).nullable()).optional(),
}).superRefine((account,context)=>{
 if(account.accountType==='challenge'){
  if(!account.rules.length)context.addIssue({code:'custom',path:['rules'],message:'Add at least one challenge phase.'});
  if(account.currentPhase===null||account.currentPhase>account.rules.length)context.addIssue({code:'custom',path:['currentPhase'],message:'Choose a valid current phase.'});
  account.rules.forEach((rule,index)=>{if(rule.phaseNumber!==index+1)context.addIssue({code:'custom',path:['rules',index,'phaseNumber'],message:'Challenge phases must be sequential.'});});
 }else if(account.accountType==='funded'){
  if(account.rules.length!==1||account.rules[0]?.phaseNumber!==null)context.addIssue({code:'custom',path:['rules'],message:'Funded accounts require one rule set.'});
  if(account.currentPhase!==null)context.addIssue({code:'custom',path:['currentPhase'],message:'Funded accounts do not have challenge phases.'});
 }else if(account.rules.length||account.currentPhase!==null)context.addIssue({code:'custom',path:['rules'],message:'Rules do not apply to this account type.'});
});
export const tradeSchema=z.object({
 accountId:z.string().uuid(),sequence:z.number().int().min(1).max(1e7).optional(),
 date:z.preprocess(v=>v===''||v===undefined?null:v,z.iso.date().nullable()),
 tradeTime:z.preprocess(v=>v===''||v===undefined?null:v,z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/).nullable()),
 symbol:optionalText(30),riskPercent:nullableDecimal(0,1),rewardRisk:nullableDecimal(0,1000),
 duration:z.preprocess(v=>v===''||v===undefined?null:v,z.coerce.number().min(0).max(1e7).nullable()),
 grossPnl:nullableDecimal(-1e12,1e12),pnl:nullableDecimal(-1e12,1e12).optional(),commission:z.preprocess(v=>v===''||v===undefined?0:v,decimal(-1e12,1e12)).transform(value=>{const absolute=value.startsWith('-')?value.slice(1):value;return /^0(?:\.0+)?$/.test(absolute)?'0':`-${absolute}`;}),notes:optionalText(10000),feelings:optionalText(5000),
 evidenceUrl:evidenceLink.default(''),additionalEvidenceUrls:z.array(evidenceLink).max(3).optional(),
 strategy:optionalText(80),setupGrade:z.enum(['','A+','A','B+','B']).default(''),
 mindset:z.enum(['','euphoria','trust','neutral','fear','fomo','anxiety']).default(''),
 direction:z.enum(['long','short','']).default(''),session:optionalText(40),tags:optionalText(250),version:z.number().int().positive().optional(),
 instrumentId:z.preprocess(v=>v===''?null:v,z.string().regex(/^[a-z0-9]{1,12}$/).nullable()).optional(),
 entryPrice:z.preprocess(v=>v===''?null:v,z.union([z.string().trim().regex(/^\d+(\.\d{1,10})?$/),z.number().positive().finite()]).transform(String).nullable()).optional(),
 exitPrice:z.preprocess(v=>v===''?null:v,z.union([z.string().trim().regex(/^\d+(\.\d{1,10})?$/),z.number().positive().finite()]).transform(String).nullable()).optional(),
 stopPrice:z.preprocess(v=>v===''?null:v,z.union([z.string().trim().regex(/^\d+(\.\d{1,10})?$/),z.number().positive().finite()]).transform(String).nullable()).optional(),
 targetPrice:z.preprocess(v=>v===''?null:v,z.union([z.string().trim().regex(/^\d+(\.\d{1,10})?$/),z.number().positive().finite()]).transform(String).nullable()).optional(),
});
export const simulationSchema=z.object({winProbability:z.number().min(0).max(1),rewardRisk:z.number().positive().max(100),riskPercent:z.number().min(.000001).max(1),target:z.number().positive().max(10),maxDrawdown:z.number().positive().max(1),accounts:z.number().int().min(1).max(1000),trades:z.number().int().min(1).max(2000),trailing:z.boolean(),seed:z.number().int().min(0).max(4294967295),initialBalance:z.number().positive().max(1e12)});
export const bankrollSchema=z.object({accountSize:z.number().positive().max(1e12),accounts:z.number().int().min(0).max(100000),accountCost:z.number().min(0).max(1e9),withdrawals:z.number().int().min(0).max(10000),withdrawalAmount:z.number().min(0).max(1e9),passRate:z.number().min(0).max(1)});
export const scenarioSchema=z.discriminatedUnion('kind',[
 z.object({name:z.string().trim().min(1).max(80),kind:z.literal('simulation'),input:simulationSchema}),
 z.object({name:z.string().trim().min(1).max(80),kind:z.literal('bankroll'),input:bankrollSchema}),
 z.object({name:z.string().trim().min(1).max(80),kind:z.literal('funding'),input:fundingScenarioSchema}),
]);
export const reviewSubmissionSchema=z.object({reviewText:z.string().trim().min(3,'Write at least 3 characters.').max(1600,'Keep your review under 1,600 characters.')});
export const reviewModerationSchema=z.object({action:z.enum(['approve','reject'])});
export const accountGroupSchema=z.object({name:z.string().trim().min(1).max(60),accountIds:z.array(z.uuid()).min(1).max(100)});
/** One idea: decision fields shared once, money and risk per account execution. */
export const tradeIdeaSchema=z.object({
 shared:z.record(z.string(),z.unknown()),
 executions:z.array(z.object({
  accountId:z.uuid(),riskPercent:z.unknown().optional(),grossPnl:z.unknown().optional(),commission:z.unknown().optional(),
  notes:z.unknown().optional(),lots:z.preprocess(v=>v===''||v===undefined?null:v,decimal(0.000001,100000).nullable()).optional(),
 })).min(1).max(50).refine(list=>new Set(list.map(e=>e.accountId)).size===list.length,'Each account can appear only once.'),
});
const wallClock=z.string().trim().regex(/^\d{4}-\d{2}-\d{2}[ T]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/,'Use a date and time.').transform(v=>v.replace('T',' '));
const optionalPct=z.preprocess(v=>v===''||v===undefined?null:v,decimal(0.00000001,100).nullable());
/** A phase change: first previewed, then confirmed with the preview's token. The boundary is a trade or a date and time. */
export const phaseChangeSchema=z.object({
 action:z.enum(['start','transition','edit','undo']),confirm:z.boolean().default(false),token:z.string().regex(/^[0-9a-f]{32}$/).nullable().default(null),
 keep:z.array(z.uuid()).max(5000).default([]),data:z.unknown().optional(),
});
/** "Dejar de seguir etapas": the type the account goes back to. */
export const stopTrackingSchema=z.object({accountType:z.enum(['challenge','funded','own_capital','demo','unclassified'])}).strict();
export const movePhaseSchema=z.union([z.object({stageId:z.uuid()}).strict(),z.object({excluded:z.boolean()}).strict(),z.object({accountId:z.uuid()}).strict()]);
/** Rules and start of an account stage (phase 1, phase 2, funded, breached). */
export const stageSchema=z.object({
 stage:z.string().regex(/^(phase_([1-9]|1[0-9]|20)|funded|breached)$/).optional(),
 startedAt:wallClock.optional(),boundaryTradeId:z.uuid().nullable().optional(),startingBalance:decimal(0.01,1e12),
 profitTargetPct:optionalPct,maxLossPct:decimal(0.00000001,100),dailyLossPct:optionalPct,
 drawdownType:z.enum(['static','trailing','trailing_eod','trailing_intraday']).default('static'),profitSplitPct:optionalPct,
 minTradingDays:z.preprocess(v=>v===''||v===undefined||v===null?null:v,z.coerce.number().int().min(0).max(365).nullable()).optional().transform(v=>v===null||v===undefined?'':String(v)),
 templateId:z.preprocess(v=>v===''?null:v,z.string().regex(/^[a-z0-9-]{2,60}$/).nullable()).optional(),note:z.string().trim().max(500).default(''),
}).refine(s=>s.dailyLossPct===null||Number(s.dailyLossPct)<=Number(s.maxLossPct),{path:['dailyLossPct'],message:'Daily loss cannot exceed the maximum loss limit.'});
export const withdrawalSchema=z.object({
 withdrawnAt:wallClock,grossProfitWithdrawn:decimal(0.01,1e12),amountReceived:decimal(0,1e12),
 resetsBalance:z.boolean().default(false),note:z.string().trim().max(500).default(''),
});
const price=z.preprocess(v=>v===''||v===undefined||v===null?null:v,z.union([z.string().trim().regex(/^\d+(\.\d{1,10})?$/),z.number().positive().finite()]).transform(String).refine(v=>Number(v)>0&&Number(v)<1e9).nullable());
/** Idea fields that only sessions write: planned levels and the session link. */
export const ideaLevelsSchema=z.object({sessionId:z.uuid().nullable().optional(),entryPrice:price.optional(),stopPrice:price.optional(),targetPrice:price.optional()});
const ruleToggle=<T extends z.ZodType>(value:T)=>z.object({enabled:z.boolean(),value});
export const sessionRulesSchema=z.object({
 maxTrades:ruleToggle(z.number().int().min(1).max(50)),riskPct:ruleToggle(z.number().min(0.01).max(10)),
 newsBufferMin:ruleToggle(z.number().int().min(1).max(240)),stopAfterLosses:ruleToggle(z.number().int().min(1).max(20)),
 allowedSetups:ruleToggle(z.array(z.string().trim().min(1).max(80)).max(20)),
});
const level=z.preprocess(v=>v===''||v===undefined?null:v,z.number().int().min(1).max(5).nullable());
/** A checklist item the app checks against the journal (plan and rules). */
const planRuleSchema=z.discriminatedUnion('key',[
 z.object({key:z.literal('maxTrades'),value:z.number().int().min(1).max(50)}),z.object({key:z.literal('riskPct'),value:z.number().min(0.01).max(10)}),
 z.object({key:z.literal('newsBufferMin'),value:z.number().int().min(1).max(240)}),z.object({key:z.literal('stopAfterLosses'),value:z.number().int().min(1).max(20)}),
 z.object({key:z.literal('allowedSetups'),value:z.array(z.string().trim().min(1).max(80)).min(1).max(20)}),
 z.object({key:z.literal('dailyLossPct'),value:z.number().min(0.01).max(100),accountId:z.uuid()}),z.object({key:z.literal('maxLossPct'),value:z.number().min(0.01).max(100),accountId:z.uuid()}),
]);
/** Template blocks and answers (trading-session journal). Bounded so a template stays small. */
const blockSchema=z.object({
 id:z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
 kind:z.enum(['section','field','markets','state','instruments','notes','scenarios','screenshot','summary','rules_broken','bias_review','followed_plan','execution','went_well','to_improve','lesson']),
 label:z.string().trim().min(1).max(120),help:z.string().trim().max(300).optional(),
 type:z.enum(['short_text','long_text','number','select','multi','checklist','rating','datetime','time','yes_no','instruments','image','link','media','markets']).optional(),
 required:z.boolean().optional(),options:z.array(z.string().trim().min(1).max(60)).max(12).optional(),
 unit:z.enum(['usd','pct','trades']).optional(),semanticKey:z.enum(['daily_max_loss','daily_target','max_trades']).optional(),
 rules:z.array(planRuleSchema.nullable()).max(12).optional(),
}).refine(b=>b.kind!=='field'||b.type,'A field needs a type.')
 .refine(b=>!b.rules||(b.type==='checklist'&&b.rules.length===(b.options?.length||0)),'Rules must match the checklist items.')
 .refine(b=>(!b.unit&&!b.semanticKey)||b.type==='number','Only number blocks have a unit.').refine(b=>!['select','multi','checklist'].includes(b.type||'')||(b.options?.length||0)>=1,'Add at least one option.');
const blockList=z.array(blockSchema).max(40).refine(list=>new Set(list.map(b=>b.id)).size===list.length,'Block ids must be unique.');
export const templateSchema=z.object({name:z.string().trim().min(1).max(60),pre:blockList,plan:blockList.optional(),post:blockList,preset:z.string().regex(/^[a-z_]{1,30}$/).nullable().optional(),isDefault:z.boolean().optional()});
/** A chart photo in the user's "answers" folder: <user id>/answers/<uuid>.<ext>. */
export const ANSWER_IMAGE_PATH=/^[0-9a-f-]{36}\/answers\/[0-9a-f-]{36}\.(png|jpg|jpeg|webp|gif)$/;
const answerValue:z.ZodType=z.union([z.string().max(5000),z.number().finite(),z.boolean(),z.null(),z.array(z.string().max(300)).max(30),
 z.array(z.object({instrumentId:z.string().max(12),symbol:z.string().max(30),bias:z.string().max(10).nullable(),levels:z.string().max(300).default(''),note:z.string().max(1000).optional(),imagePath:z.string().regex(ANSWER_IMAGE_PATH).nullable().optional()})).max(20),
 z.array(z.object({text:z.string().trim().min(1).max(60),rule:planRuleSchema.nullable(),on:z.boolean()})).max(12),z.record(z.string().max(40),z.string().max(20))]);
export const answersSchema=z.record(z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),answerValue).refine(a=>Object.keys(a).length<=60&&JSON.stringify(a).length<=50000,'Answers are too long.');
export const sessionSnapshotSchema=z.object({id:z.string().max(40).optional(),name:z.string().max(60),pre:blockList,plan:blockList.optional(),post:blockList});
const sessionInstrument=z.object({instrumentId:z.preprocess(v=>v===''?null:v,z.string().regex(/^[a-z0-9]{1,12}$/).nullable()).optional(),symbol:z.string().trim().max(30).default(''),
 bias:z.enum(['bullish','neutral','bearish']).nullable().default(null),levels:z.string().trim().max(300).default(''),
 note:z.string().trim().max(1000).default(''),imagePath:z.string().regex(ANSWER_IMAGE_PATH).nullable().optional()}).refine(i=>i.instrumentId||i.symbol,'Choose an instrument.');
export const sessionStartSchema=z.object({
 localDate:z.iso.date(),markets:z.array(z.enum(['asia','london','new_york'])).max(3).default([]),
 rest:level,focus:level,emotional:level,intention:z.string().trim().max(300).default(''),rules:sessionRulesSchema,
 notes:z.string().trim().max(5000).default(''),shared:z.boolean().default(false),savePlan:z.boolean().default(false),
 scenarios:z.string().trim().max(3000).default(''),
 template:sessionSnapshotSchema.nullable().optional(),preAnswers:answersSchema.default({}),planAnswers:answersSchema.default({}),
 instruments:z.array(sessionInstrument).max(20).default([]),
 accounts:z.array(z.object({accountId:z.uuid(),riskPct:z.preprocess(v=>v===''||v===undefined?null:v,decimal(0.00000001,100).nullable())})).min(1,'Choose at least one account.').max(50)
  .refine(list=>new Set(list.map(a=>a.accountId)).size===list.length,'Each account can appear only once.'),
});
/** Edit a session: only the keys sent change. */
export const sessionUpdateSchema=z.object({
 markets:z.array(z.enum(['asia','london','new_york'])).max(3).optional(),rest:level.optional(),focus:level.optional(),emotional:level.optional(),
 intention:z.string().trim().max(300).optional(),notes:z.string().trim().max(5000).optional(),scenarios:z.string().trim().max(3000).optional(),
 instruments:z.array(sessionInstrument).max(20).optional(),
 followedPlan:z.enum(['yes','partially','no']).nullable().optional(),wentWell:z.string().trim().max(3000).optional(),toImprove:z.string().trim().max(3000).optional(),
 preAnswers:answersSchema.optional(),postAnswers:answersSchema.optional(),lesson:z.string().trim().max(1000).optional(),
 executionRating:z.number().int().min(1).max(5).nullable().optional(),postCompleted:z.boolean().optional(),
});
export const sessionCloseSchema=z.object({followedPlan:z.enum(['yes','partially','no']).nullable().default(null),wentWell:z.string().trim().max(3000).default(''),toImprove:z.string().trim().max(3000).default('')});
export const instrumentSpecSchema=z.object({symbol:z.string().trim().min(1).max(30),pointValue:decimal(0.0000000001,1e9),lotStep:decimal(0.000001,100).default('0.01')});
