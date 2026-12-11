/**
 * Step 2 of "Iniciar sesión operativa": the trader's plan and rules, built
 * from blocks like the other two parts of a session format.
 *
 * - A format saved before the plan was editable has no plan blocks: it shows
 *   the default plan (title, today's rules from the saved plan, intention).
 * - Checklist items may carry a rule the app can check against the journal;
 *   other items are asked at close ("¿Respetaste: …?").
 * - Today's adjustments live in the session's own answers, never in the format.
 */
import {DEFAULT_RULES,type SessionRules} from './analytics/session';
import {TEMPLATE_TEXTS,type Answers,type AnswerValue,type Block,type PlanItem,type PlanRule,type RuleKey,type TemplateBody} from './session-templates';
import type {TradingAccount} from '@/types/trading';

type Lang='en'|'es';
export const PLAN_IDS={title:'plan-title',rules:'plan-rules',intention:'plan-intention'} as const;
/** The plan tab shows a "NEW" badge until this day (two weeks after release). */
export const PLAN_NEW_UNTIL='2026-12-25';

export const RULE_TEXTS:Record<Lang,Record<RuleKey,string>>={
 en:{maxTrades:'Maximum {value} trades in the session',riskPct:'Risk {value}% per account on each trade',newsBufferMin:'No trading {value} min before or after high-impact news',
  stopAfterLosses:'Stop after {value} losses in a row',allowedSetups:'Only plan setups: {value}',dailyLossPct:'Maximum daily loss {value}% · {account}',maxLossPct:'Maximum total loss {value}% · {account}'},
 es:{maxTrades:'Máximo {value} operaciones en la sesión',riskPct:'Riesgo de {value}% por cuenta en cada operación',newsBufferMin:'No operar {value} min antes ni después de noticias de alto impacto',
  stopAfterLosses:'Parar después de {value} pérdidas seguidas',allowedSetups:'Solo setups del plan: {value}',dailyLossPct:'Pérdida máxima diaria {value}% · {account}',maxLossPct:'Pérdida máxima total {value}% · {account}'},
};
/** Bounds of each numeric rule (the same as the session rules). */
export const RULE_BOUNDS:Record<Exclude<RuleKey,'allowedSetups'>,{min:number;max:number;step:number}>={
 maxTrades:{min:1,max:50,step:1},riskPct:{min:0.01,max:10,step:0.01},newsBufferMin:{min:1,max:240,step:1},stopAfterLosses:{min:1,max:20,step:1},
 dailyLossPct:{min:0.01,max:100,step:0.01},maxLossPct:{min:0.01,max:100,step:0.01},
};
const shown=(n:number)=>String(Number(n.toFixed(2)));
export function ruleText(rule:PlanRule,lang:Lang,accountName=''){
 const value=Array.isArray(rule.value)?rule.value.join(', '):shown(rule.value);
 return RULE_TEXTS[lang][rule.key].replace('{value}',value).replace('{account}',accountName).replace(/ · $/,'');
}
/** A rule sentence split around its value, to edit the value inline. */
export function ruleParts(key:RuleKey,lang:Lang,accountName=''):[string,string]{
 const [before,after='']=RULE_TEXTS[lang][key].replace('{account}',accountName).replace(/ · $/,'').split('{value}');
 return [before,after];
}
/** The text stored with a rule item (item texts are at most 60 characters; the rule itself is what is shown). */
export const ruleOption=(rule:PlanRule,lang:Lang,accountName='')=>ruleText(rule,lang,accountName).slice(0,60).trim();
export function clampRule(rule:PlanRule):PlanRule{
 if(rule.key==='allowedSetups')return {...rule,value:(Array.isArray(rule.value)?rule.value:[]).map(String).map(s=>s.trim()).filter(Boolean).slice(0,20)};
 const b=RULE_BOUNDS[rule.key],n=Number(rule.value),v=Number.isFinite(n)?Math.min(b.max,Math.max(b.min,n)):b.min;
 return {...rule,value:b.step===1?Math.round(v):v};
}

/** The default plan of a format that has none yet, with the trader's saved rules. */
export function defaultPlan(saved:SessionRules,lang:Lang):Block[]{
 const L=TEMPLATE_TEXTS[lang];
 const numeric=(['maxTrades','riskPct','newsBufferMin','stopAfterLosses'] as const);
 let rules:PlanRule[]=numeric.filter(k=>saved[k].enabled).map(k=>({key:k,value:saved[k].value}));
 if(saved.allowedSetups.enabled&&saved.allowedSetups.value.length)rules.push({key:'allowedSetups',value:[...saved.allowedSetups.value]});
 // Every rule switched off: keep the saved values so the checklist is never empty.
 if(!rules.length)rules=numeric.map(k=>({key:k,value:saved[k].value}));
 return [
  {id:PLAN_IDS.title,kind:'section',label:L.planToday},
  {id:PLAN_IDS.rules,kind:'field',type:'checklist',label:L.dayRules,help:L.dayRulesHelp,required:true,options:rules.map(r=>ruleOption(r,lang)),rules},
  {id:PLAN_IDS.intention,kind:'field',type:'long_text',label:L.intentionToday,help:L.intentionHelp},
 ];
}
/** The plan blocks of a format: its own, or the default plan. */
export function planOf(template:Pick<TemplateBody,'plan'>|null|undefined,saved:SessionRules|null|undefined,lang:Lang):Block[]{
 return template?.plan??defaultPlan(saved??DEFAULT_RULES,lang);
}

const isPlanItems=(v:AnswerValue|undefined):v is PlanItem[]=>Array.isArray(v)&&v.every(i=>typeof i==='object'&&i!==null&&'on' in i);
/** Today's items of a checklist: the answer when there is one, otherwise every item of the format, ticked. */
export function planItems(block:Block,value:AnswerValue|undefined):PlanItem[]{
 if(isPlanItems(value))return value;
 return (block.options||[]).map((text,i)=>({text,rule:block.rules?.[i]??null,on:true}));
}
/** Answers a new session starts with: each checklist as saved in the format. */
export function initialPlanAnswers(blocks:Block[]):Answers{
 const out:Answers={};
 for(const b of blocks)if(b.kind==='field'&&b.type==='checklist')out[b.id]=planItems(b,undefined);
 return out;
}
const ticked=(blocks:Block[],answers:Answers)=>blocks.filter(b=>b.kind==='field'&&b.type==='checklist').flatMap(b=>planItems(b,answers[b.id]).filter(i=>i.on));
const numberAnswer=(v:AnswerValue|undefined)=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))?Number(v):null;

/**
 * The session rules of today's plan: ticked rule items and the "max trades"
 * number. When two set the same rule, the stricter one applies.
 */
export function rulesFromPlan(blocks:Block[],answers:Answers):SessionRules{
 const out:SessionRules={maxTrades:{enabled:false,value:DEFAULT_RULES.maxTrades.value},riskPct:{enabled:false,value:DEFAULT_RULES.riskPct.value},
  newsBufferMin:{enabled:false,value:DEFAULT_RULES.newsBufferMin.value},stopAfterLosses:{enabled:false,value:DEFAULT_RULES.stopAfterLosses.value},allowedSetups:{enabled:false,value:[]}};
 const set=(key:'maxTrades'|'riskPct'|'newsBufferMin'|'stopAfterLosses',value:number)=>{
  const v=clampRule({key,value}).value as number,strict=key==='newsBufferMin'?Math.max:Math.min;
  out[key]={enabled:true,value:out[key].enabled?strict(out[key].value,v):v};
 };
 for(const item of ticked(blocks,answers)){
  const r=item.rule;if(!r)continue;
  if(r.key==='allowedSetups'){const list=clampRule(r).value as string[];if(list.length)out.allowedSetups={enabled:true,value:[...new Set([...out.allowedSetups.value,...list])].slice(0,20)};}
  else if(r.key!=='dailyLossPct'&&r.key!=='maxLossPct')set(r.key,Number(r.value));
 }
 for(const b of blocks)if(b.kind==='field'&&b.type==='number'&&b.semanticKey==='max_trades'){const n=numberAnswer(answers[b.id]);if(n!==null&&n>=1)set('maxTrades',n);}
 return out;
}

/** The intention sentence of the default plan, kept in the session's intention column. */
export const planIntention=(answers:Answers)=>{const v=answers[PLAN_IDS.intention];return typeof v==='string'?v.trim().slice(0,300):'';};

export type LossLimit={id:string;label:string;value:number;unit:'amount'|'pct';accountId:string|null};
/** Daily loss limits of today's plan: "daily max loss" numbers and ticked account limits. */
export function dailyLossLimits(blocks:Block[],answers:Answers):LossLimit[]{
 const out:LossLimit[]=[];
 for(const b of blocks)if(b.kind==='field'&&b.type==='number'&&b.semanticKey==='daily_max_loss'){
  const n=numberAnswer(answers[b.id]);if(n!==null&&n>0)out.push({id:b.id,label:b.label,value:n,unit:b.unit==='pct'?'pct':'amount',accountId:null});
 }
 ticked(blocks,answers).forEach((item,i)=>{const r=item.rule;if(r?.key==='dailyLossPct'&&r.accountId&&Number(r.value)>0)out.push({id:`acct-${i}`,label:item.text,value:Number(r.value),unit:'pct',accountId:r.accountId});});
 return out;
}
/** Ticked "maximum total loss" items of account limits. */
export const totalLossRules=(blocks:Block[],answers:Answers)=>ticked(blocks,answers).filter(i=>i.rule?.key==='maxLossPct'&&i.rule.accountId);

export type AccountDay={accountId:string;name:string;currency:string;riskBase:number;todayNet:number};
export type LossHit={key:string;limitId:string;label:string;accountId:string;accountName:string;currency:string;limit:number;loss:number};
/** Accounts whose loss today reached a daily limit. A plan limit applies to each account of the session. */
export function dailyLossHits(limits:LossLimit[],days:AccountDay[]):LossHit[]{
 const hits:LossHit[]=[];
 for(const limit of limits)for(const day of days){
  if(limit.accountId&&limit.accountId!==day.accountId)continue;
  const amount=limit.unit==='pct'?day.riskBase*limit.value/100:limit.value;
  if(!(amount>0)||!(-day.todayNet>=amount-1e-9))continue;
  hits.push({key:`${limit.id}:${day.accountId}:${shown(limit.value)}`,limitId:limit.id,label:limit.label,accountId:day.accountId,accountName:day.name,currency:day.currency,limit:amount,loss:-day.todayNet});
 }
 return hits;
}

/** Ticked items the app can't check: asked at close. */
export function itemsToConfirm(blocks:Block[],answers:Answers){return ticked(blocks,answers).filter(i=>!i.rule).map(i=>i.text);}

/**
 * The real limits of an account to add as rules: daily and total loss of its
 * current stage and its default risk per trade. Missing limits are left out.
 */
export function accountRules(account:TradingAccount):PlanRule[]{
 const out:PlanRule[]=[],stage=account.activeStage;
 if(stage&&stage.stage!=='breached'){
  if(stage.dailyLossPct!==null&&Number(stage.dailyLossPct)>0)out.push({key:'dailyLossPct',value:Number(stage.dailyLossPct),accountId:account.id});
  if(Number(stage.maxLossPct)>0)out.push({key:'maxLossPct',value:Number(stage.maxLossPct),accountId:account.id});
 }
 if(account.defaultRiskPercent!==null&&Number(account.defaultRiskPercent)>0){const pct=Number(account.defaultRiskPercent)*100;if(pct>=0.01&&pct<=10)out.push({key:'riskPct',value:pct});}
 return out;
}
const sameRule=(a:PlanRule,b:PlanRule)=>a.key===b.key&&(a.accountId??null)===(b.accountId??null)&&(a.key==='riskPct'||a.key==='maxTrades'||a.key==='newsBufferMin'||a.key==='stopAfterLosses'||a.accountId!==undefined);
/** Adds an account's limits to a checklist, skipping rules it already has. */
export function withAccountRules(block:Block,rules:PlanRule[],text:(r:PlanRule)=>string,max:number){
 const options=[...(block.options||[])],list=[...(block.rules||options.map(()=>null))];
 let added=0,skipped=0;
 for(const r of rules){
  if(list.some(x=>x&&sameRule(x,r))){skipped++;continue;}
  if(options.length>=max){skipped++;continue;}
  options.push(text(r));list.push(r);added++;
 }
 return {block:{...block,options,rules:list},added,skipped};
}
