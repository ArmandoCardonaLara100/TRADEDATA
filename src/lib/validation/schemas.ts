import { z } from 'zod';
const decimal = (min:number,max:number)=>z.union([z.string().trim().min(1).regex(/^-?\d+(\.\d{1,8})?$/,'Use a number with up to 8 decimal places.'),z.number().finite()]).transform(String).refine(v=>Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max,`Must be between ${min} and ${max}.`);
const nullableDecimal=(min:number,max:number)=>z.preprocess(v=>v===''||v===undefined?null:v,decimal(min,max).nullable());
const optionalText=(max:number)=>z.string().trim().max(max).default('');
const evidenceLink=z.union([z.literal(''),z.url().max(2048).refine(v=>['https:','http:'].includes(new URL(v).protocol),'Use an HTTP or HTTPS link.')]);
const accountRuleSchema=z.object({
 phaseNumber:z.number().int().min(1).max(20).nullable(),
 profitTarget:decimal(0.01,100),maxLossLimit:decimal(0.01,100),dailyLossLimit:decimal(0.01,100),
 drawdownType:z.enum(['static','trailing']),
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
});
export const simulationSchema=z.object({winProbability:z.number().min(0).max(1),rewardRisk:z.number().positive().max(100),riskPercent:z.number().min(.000001).max(1),target:z.number().positive().max(10),maxDrawdown:z.number().positive().max(1),accounts:z.number().int().min(1).max(1000),trades:z.number().int().min(1).max(2000),trailing:z.boolean(),seed:z.number().int().min(0).max(4294967295),initialBalance:z.number().positive().max(1e12)});
export const bankrollSchema=z.object({accountSize:z.number().positive().max(1e12),accounts:z.number().int().min(0).max(100000),accountCost:z.number().min(0).max(1e9),withdrawals:z.number().int().min(0).max(10000),withdrawalAmount:z.number().min(0).max(1e9),passRate:z.number().min(0).max(1)});
export const scenarioSchema=z.discriminatedUnion('kind',[
 z.object({name:z.string().trim().min(1).max(80),kind:z.literal('simulation'),input:simulationSchema}),
 z.object({name:z.string().trim().min(1).max(80),kind:z.literal('bankroll'),input:bankrollSchema}),
]);
export const reviewSubmissionSchema=z.object({reviewText:z.string().trim().min(3,'Write at least 3 characters.').max(1600,'Keep your review under 1,600 characters.')});
export const reviewModerationSchema=z.object({action:z.enum(['approve','reject'])});
export const accountGroupSchema=z.object({name:z.string().trim().min(1).max(60),accountIds:z.array(z.uuid()).min(1).max(100)});
/** One idea: decision fields shared once, money and risk per account execution. */
export const tradeIdeaSchema=z.object({
 shared:z.record(z.string(),z.unknown()),
 executions:z.array(z.object({
  accountId:z.uuid(),riskPercent:z.unknown().optional(),grossPnl:z.unknown().optional(),commission:z.unknown().optional(),
  notes:z.unknown().optional(),
 })).min(1).max(50).refine(list=>new Set(list.map(e=>e.accountId)).size===list.length,'Each account can appear only once.'),
});
const wallClock=z.string().trim().regex(/^\d{4}-\d{2}-\d{2}[ T]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/,'Use a date and time.').transform(v=>v.replace('T',' '));
const optionalPct=z.preprocess(v=>v===''||v===undefined?null:v,decimal(0.00000001,100).nullable());
/** Rules and start of an account stage (phase 1, phase 2, funded, breached). */
export const stageSchema=z.object({
 stage:z.string().regex(/^(phase_([1-9]|1[0-9]|20)|funded|breached)$/).optional(),
 startedAt:wallClock,startingBalance:decimal(0.01,1e12),
 profitTargetPct:optionalPct,maxLossPct:decimal(0.00000001,100),dailyLossPct:optionalPct,
 drawdownType:z.enum(['static','trailing']).default('static'),profitSplitPct:optionalPct,
 templateId:z.preprocess(v=>v===''?null:v,z.string().regex(/^[a-z0-9-]{2,60}$/).nullable()).optional(),note:z.string().trim().max(500).default(''),
}).refine(s=>s.dailyLossPct===null||Number(s.dailyLossPct)<=Number(s.maxLossPct),{path:['dailyLossPct'],message:'Daily loss cannot exceed the maximum loss limit.'});
export const withdrawalSchema=z.object({
 withdrawnAt:wallClock,grossProfitWithdrawn:decimal(0.01,1e12),amountReceived:decimal(0,1e12),
 resetsBalance:z.boolean().default(false),note:z.string().trim().max(500).default(''),
});
