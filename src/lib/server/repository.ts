import {z} from 'zod';
import {supabaseServer} from '../supabase/server';
import {HttpError} from './http';
import {classify} from '../analytics/journal';
import {calendarMonthBounds} from '../analytics/calendar';
import {accountBreakdown,chronological,closestToLimit,combinedCurve,ideaOutcome,inPeriod,latestIdeas,periodBounds,scopedAnalytics,suggestExecutionLinks,summarizeScope} from '../analytics/multi-account';
import {resolveScope,type ResolvedScope} from '../scope';
import {accountSchema,accountGroupSchema,tradeSchema,tradeIdeaSchema,scenarioSchema,reviewSubmissionSchema,reviewModerationSchema} from '../validation/schemas';
import type {AccountGroup,AccountRule,AccountType,CountBy,DrawdownType,Period,SavedInstrument,SavedStrategy,Trade,TradingAccount,Units} from '@/types/trading';
import type {Json} from '../supabase/types';
import type {parseWorkbook} from '../import/workbook';
import type {ReviewSubmission,ReviewWorkspace,ReviewStatus} from '@/types/reviews';
import {allEvidencePaths,EVIDENCE_BUCKET} from '../evidence';

type DbError={code:string;message:string;details?:string};
export function check(error:DbError|null) {
 if(!error)return;
 if(error.code==='PT409')throw new HttpError(409,'This operation changed or was removed. Refresh before editing again.');
 if(error.code==='P0002')throw new HttpError(404,'Trading account not found.');
 if(error.code==='42501')throw new HttpError(403,'You do not have access to this record.');
 console.error('Database request failed:',error.code);
 throw new HttpError(500,'The database request failed. Your changes were not saved. Please try again.');
}
// Numeric fields are text in RLS-protected views, preserving input precision.
function ruleDto(raw:unknown):AccountRule {
 const rule=raw as {phase_number?:number|null;profitTarget?:string;maxLossLimit?:string;dailyLossLimit?:string;drawdownType?:DrawdownType};
 if(typeof rule?.profitTarget!=='string'||typeof rule.maxLossLimit!=='string'||typeof rule.dailyLossLimit!=='string'||!['static','trailing'].includes(rule.drawdownType||''))throw new Error('Invalid account rule response.');
 return {phaseNumber:rule.phase_number??null,profitTarget:rule.profitTarget,maxLossLimit:rule.maxLossLimit,dailyLossLimit:rule.dailyLossLimit,drawdownType:rule.drawdownType!};
}
const FALLBACK_COLORS=['#4c8dff','#36b88f','#f5a524','#a78bfa','#ed7186','#22c3d6','#e879c7','#94a3b8'];
function accountDto(raw:unknown,rules:AccountRule[]=[],index=0):TradingAccount {
 const a=raw as TradingAccount&{accountType?:AccountType|null;currentPhase?:number|null;color?:string|null;defaultRiskPercent?:string|null};
 if(!a?.id||typeof a.initialBalance!=='string')throw new Error('Invalid account response.');
 return {...a,accountType:a.accountType??null,currentPhase:a.currentPhase??null,rules,color:a.color||FALLBACK_COLORS[index%FALLBACK_COLORS.length],defaultRiskPercent:a.defaultRiskPercent??null};
}
function tradeDto(raw:unknown):Trade {
 const t=raw as Trade&{tradeTime?:string|null;grossPnl?:string|null;commission?:string|null;ideaId?:string|null};
 if(!t?.id||(t.pnl!==null&&typeof t.pnl!=='string')||(t.grossPnl!=null&&typeof t.grossPnl!=='string')||(t.commission!=null&&typeof t.commission!=='string'))throw new Error('Invalid operation response.');
 return {...t,tradeTime:t.tradeTime??null,grossPnl:t.grossPnl??t.pnl,commission:t.commission??'0',ideaId:t.ideaId||t.id};
}
function instrumentDto(raw:unknown):SavedInstrument {
 const item=raw as {id?:string;name?:string;created_at?:string;updated_at?:string};
 if(!item.id||!item.name||!item.created_at||!item.updated_at)throw new Error('Invalid saved instrument response.');
 return {id:item.id,name:item.name,createdAt:item.created_at,updatedAt:item.updated_at};
}
function strategyDto(raw:unknown):SavedStrategy {
 const item=raw as {id?:string;name?:string};
 if(!item.id||!item.name)throw new Error('Invalid saved strategy response.');
 return {id:item.id,name:item.name};
}
function reviewDto(raw:unknown):ReviewSubmission {
 const review=raw as {id?:string;user_id?:string;reviewer_name?:string;review_text?:string;status?:ReviewStatus;submitted_at?:string;approved_at?:string|null;approved_by?:string|null};
 if(!review?.id||!review.user_id||!review.reviewer_name||!review.review_text||!review.submitted_at||!['pending','approved','rejected'].includes(review.status||''))throw new Error('Invalid review response.');
 return {id:review.id,userId:review.user_id,reviewerName:review.reviewer_name,reviewText:review.review_text,status:review.status!,submittedAt:review.submitted_at,approvedAt:review.approved_at||null,approvedBy:review.approved_by||null};
}
export async function ownedAccount(userId:string,id:string){
 const db=await supabaseServer();
 const [accountResult,rulesResult]=await Promise.all([
  db.from('account_records').select('*').eq('user_id',userId).eq('id',id).maybeSingle(),
  db.from('account_rule_records').select('*').eq('user_id',userId).eq('account_id',id).order('phase_number'),
 ]);
 check(accountResult.error);check(rulesResult.error);if(!accountResult.data)throw new HttpError(404,'Trading account not found.');
 return accountDto(accountResult.data,(rulesResult.data||[]).map(ruleDto));
}
type Db=Awaited<ReturnType<typeof supabaseServer>>;
/** Accounts (with rules) and saved groups, both limited to the user by RLS and by user_id. */
async function loadAccountsAndGroups(db:Db,userId:string){
 const [accountsResult,rulesResult,groupsResult,membersResult]=await Promise.all([
  db.from('account_records').select('*').eq('user_id',userId).order('createdAt'),
  db.from('account_rule_records').select('*').eq('user_id',userId).order('phase_number'),
  db.from('account_groups').select('id,name').eq('user_id',userId).order('name'),
  db.from('account_group_members').select('group_id,account_id').eq('user_id',userId),
 ]);
 check(accountsResult.error);check(rulesResult.error);check(groupsResult.error);check(membersResult.error);
 const rulesByAccount=new Map<string,AccountRule[]>();
 for(const raw of rulesResult.data||[]){if(!raw.account_id)continue;const rules=rulesByAccount.get(raw.account_id)||[];rules.push(ruleDto(raw));rulesByAccount.set(raw.account_id,rules);}
 const accounts=(accountsResult.data||[]).map((raw,index)=>accountDto(raw,rulesByAccount.get(raw.id!)||[],index));
 const groups:AccountGroup[]=(groupsResult.data||[]).map(g=>({id:g.id,name:g.name,accountIds:accounts.filter(a=>(membersResult.data||[]).some(m=>m.group_id===g.id&&m.account_id===a.id)).map(a=>a.id)}));
 return {accounts,groups};
}
/** Every trade of the given accounts, paginated past PostgREST's row cap. */
async function loadTrades(db:Db,userId:string,accountIds:string[],range?:{start:string;end:string}){
 const records:Trade[]=[];if(!accountIds.length)return records;
 for(let offset=0;;offset+=1000){
  let query=db.from('trade_records').select('*').eq('user_id',userId).in('accountId',accountIds);
  if(range)query=query.gte('date',range.start).lt('date',range.end);
  const {data,error}=await query.order('id').range(offset,offset+999);
  check(error);records.push(...(data||[]).map(tradeDto));if((data?.length||0)<1000)break;
 }
 return records;
}
const isPeriod=(value:unknown):value is Period=>['all','month','30d','ytd'].includes(String(value));
const isCountBy=(value:unknown):value is CountBy=>value==='idea'||value==='execution';
const isUnits=(value:unknown):value is Units=>value==='usd'||value==='pct'||value==='r';
const validDay=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(`${value}T00:00:00Z`))?value:new Date().toISOString().slice(0,10);
function downsampleEquity<T extends {sequence:number;balance:number}>(original:T[]){
 if(original.length<=1500)return original;
 const step=Math.ceil(original.length/500),sample=[original[0]];
 for(let i=1;i<original.length;i+=step){const bucket=original.slice(i,i+step);const min=bucket.reduce((a,b)=>a.balance<b.balance?a:b),max=bucket.reduce((a,b)=>a.balance>b.balance?a:b);sample.push(...[min,max].sort((a,b)=>a.sequence-b.sequence));}
 sample.push(original.at(-1)!);return [...new Map(sample.map(p=>[p.sequence,p])).values()];
}
export interface WorkspaceOptions {scope?:string|null;countBy?:string|null;period?:string|null;today?:string|null}
export async function getWorkspace(userId:string,options:WorkspaceOptions={}){
 const db=await supabaseServer();
 const [{accounts,groups},preferencesResult,instrumentsResult,strategiesResult]=await Promise.all([
  loadAccountsAndGroups(db,userId),
  db.from('preferences').select('*').eq('user_id',userId).maybeSingle(),
  db.from('saved_instruments').select('*').eq('user_id',userId).order('name'),
  db.from('strategies').select('id,name').eq('user_id',userId).order('name'),
 ]);
 check(preferencesResult.error);check(instrumentsResult.error);check(strategiesResult.error);
 const preference=preferencesResult.data,instruments=(instrumentsResult.data||[]).map(instrumentDto),strategies=(strategiesResult.data||[]).map(strategyDto);
 const scope:ResolvedScope=resolveScope(options.scope??preference?.scope??preference?.selectedAccountId??'all',accounts,groups);
 const countBy:CountBy=isCountBy(options.countBy)?options.countBy:isCountBy(preference?.countBy)?preference.countBy:'idea';
 const units:Units=isUnits(preference?.units)?preference.units:'usd';
 const period:Period=isPeriod(options.period)?options.period:'all';
 const scoped=accounts.filter(a=>scope.accountIds.includes(a.id)),account=scoped[0]||null;
 const base={accounts,groups,scope,countBy,units,period,instruments,strategies,theme:preference?.theme||'system',account,scopedAccounts:scoped,mixedCurrency:new Set(scoped.map(a=>a.currency)).size>1};
 if(!account)return {...base,analytics:null,overview:null,recent:[] as Trade[]};
 const lifetime=await loadTrades(db,userId,scope.accountIds),bounds=periodBounds(period,validDay(options.today));
 const trades=lifetime.filter(t=>inPeriod(t,bounds));
 const analytics=scopedAnalytics(trades,scoped,countBy);analytics.equity=downsampleEquity(analytics.equity);
 const breakdown=scoped.map(a=>accountBreakdown(trades,a,lifetime));
 const overview={summary:summarizeScope(trades,scoped,countBy),breakdown,closest:closestToLimit(breakdown),curve:combinedCurve(trades,scoped,countBy),latestIdeas:latestIdeas(lifetime,scoped)};
 return {...base,analytics,overview,recent:[...lifetime].sort(chronological).slice(-6).reverse()};
}
export async function saveInstrument(userId:string,raw:unknown,id?:string){
 const name=z.string().trim().min(1).max(30).parse((raw as {name?:unknown})?.name),db=await supabaseServer();
 const result=id?await db.from('saved_instruments').update({name,updated_at:new Date().toISOString()}).eq('id',id).eq('user_id',userId).select('*').maybeSingle():await db.from('saved_instruments').insert({user_id:userId,name}).select('*').single();
 if(result.error?.code==='23505')throw new HttpError(409,'This instrument is already saved.');
 check(result.error);if(!result.data)throw new HttpError(404,'Saved instrument not found.');return instrumentDto(result.data);
}
export async function removeInstrument(userId:string,id:string){
 const db=await supabaseServer(),result=await db.from('saved_instruments').delete().eq('id',id).eq('user_id',userId).select('id');
 check(result.error);if(!result.data?.length)throw new HttpError(404,'Saved instrument not found.');
}
export async function saveStrategy(userId:string,raw:unknown){
 const name=z.string().trim().min(1).max(80).parse((raw as {name?:unknown})?.name),db=await supabaseServer();
 const existing=await db.from('strategies').select('id,name').eq('user_id',userId);
 check(existing.error);if((existing.data||[]).some(item=>item.name.toLocaleLowerCase()===name.toLocaleLowerCase()))throw new HttpError(409,'This strategy is already saved.');
 const result=await db.from('strategies').insert({user_id:userId,name}).select('id,name').single();
 if(result.error?.code==='23505')throw new HttpError(409,'This strategy is already saved.');
 check(result.error);return strategyDto(result.data);
}
export async function removeStrategy(userId:string,id:string){
 const db=await supabaseServer(),result=await db.from('strategies').delete().eq('id',id).eq('user_id',userId).select('id');
 check(result.error);if(!result.data?.length)throw new HttpError(404,'Saved strategy not found.');
}
async function savePresentation(db:Db,userId:string,id:string,data:{color?:string;defaultRiskPercent?:string|null}){
 const update:{color?:string;defaultRiskPercent?:string|null}={};
 if(data.color)update.color=data.color;
 if(data.defaultRiskPercent!==undefined)update.defaultRiskPercent=data.defaultRiskPercent;
 if(!Object.keys(update).length)return;
 const result=await db.from('trading_accounts').update(update as never).eq('id',id).eq('user_id',userId);check(result.error);
}
export async function createAccount(userId:string,raw:unknown){
 const {color,defaultRiskPercent,...data}=accountSchema.parse(raw),db=await supabaseServer();
 const result=await db.rpc('save_trading_account',{p_data:data as unknown as Json});
 check(result.error);await savePresentation(db,userId,result.data!,{color,defaultRiskPercent});return ownedAccount(userId,result.data!);
}
export async function updateAccount(userId:string,id:string,raw:unknown){
 const {color,defaultRiskPercent,...data}=accountSchema.parse(raw),db=await supabaseServer();
 const result=await db.rpc('save_trading_account',{p_data:data as unknown as Json,p_id:id});
 check(result.error);await savePresentation(db,userId,id,{color,defaultRiskPercent});return ownedAccount(userId,result.data!);
}
export async function removeAccount(userId:string,id:string){
 const db=await supabaseServer();const paths:string[]=[];
 for(let offset=0;;offset+=500){const r=await db.from('trades').select('evidencePath,additionalEvidencePaths').eq('accountId',id).eq('user_id',userId).range(offset,offset+499);check(r.error);paths.push(...(r.data||[]).flatMap(allEvidencePaths));if((r.data?.length||0)<500)break;}
 const {data,error}=await db.from('trading_accounts').delete().eq('id',id).eq('user_id',userId).select('id');
 check(error);if(!data?.length)throw new HttpError(404,'Trading account not found.');
 for(let offset=0;offset<paths.length;offset+=100)await db.storage.from(EVIDENCE_BUCKET).remove(paths.slice(offset,offset+100));
}
async function scopeFor(db:Db,userId:string,params:URLSearchParams){
 const {accounts,groups}=await loadAccountsAndGroups(db,userId);
 const requested=params.get('scope')||params.get('accountId');
 if(!requested)throw new HttpError(422,'Choose an account scope.');
 // A single requested account that is not the user's is a 404, never a silent fallback.
 if(!requested.includes(':')&&requested!=='all'&&requested!=='funded'&&!accounts.some(a=>a.id===requested))throw new HttpError(404,'Trading account not found.');
 const scope=resolveScope(requested,accounts,groups);
 return {scope,accounts:accounts.filter(a=>scope.accountIds.includes(a.id))};
}
/**
 * Journal list for a scope. Rows are filtered in SQL (search, dates), then
 * grouped into ideas or executions, outcome-filtered with each account's
 * own band, sorted and paginated.
 */
export async function listTrades(userId:string,params:URLSearchParams){
 const db=await supabaseServer(),{scope,accounts}=await scopeFor(db,userId,params);
 const byId=new Map(accounts.map(a=>[a.id,a])),countBy:CountBy=params.get('countBy')==='idea'?'idea':'execution';
 const page=Math.min(100000,Math.max(1,Math.floor(Number(params.get('page'))||1))),exporting=params.get('export')==='1',reporting=params.get('report')==='1';
 const search=(params.get('search')||'').slice(0,200).replace(/[\\%_]/g,'\\$&').replace(/"/g,'\\"');
 const sort=['sequence','date','pnl','symbol'].includes(params.get('sort')||'')?params.get('sort')!:'sequence';
 const ascending=params.get('direction')==='asc',outcome=params.get('outcome'),from=params.get('from'),to=params.get('to');
 const rows:Trade[]=[];
 for(let offset=0;;offset+=1000){
  let q=db.from('trade_records').select('*').eq('user_id',userId).in('accountId',scope.accountIds);
  if(search)q=q.or(['symbol','notes','strategy','tags'].map(c=>c+'.ilike."%'+search+'%"').join(','));
  if(from&&/^\d{4}-\d{2}-\d{2}$/.test(from))q=q.gte('date',from);
  if(to&&/^\d{4}-\d{2}-\d{2}$/.test(to))q=q.lte('date',to);
  const {data,error}=await q.order('id').range(offset,offset+999);
  check(error);rows.push(...(data||[]).map(tradeDto));if((data?.length||0)<1000)break;
  if(rows.length>50000)throw new HttpError(422,'Filter your export to 50,000 operations or fewer.');
 }
 const groups=new Map<string,Trade[]>();
 for(const t of rows){const key=countBy==='idea'?t.ideaId:t.id;const list=groups.get(key)||[];list.push(t);groups.set(key,list);}
 const units=[...groups.values()].map(executions=>{
  executions.sort((a,b)=>accounts.findIndex(x=>x.id===a.accountId)-accounts.findIndex(x=>x.id===b.accountId));
  const closed=executions.filter(t=>t.pnl!==null);
  const result=closed.length?(countBy==='idea'&&executions.length>1?ideaOutcome(executions,byId):classify(closed[0].pnl,byId.get(closed[0].accountId)!.breakEvenBand)):'open';
  return {executions,closed,result,pnl:closed.length?closed.reduce((total,t)=>total+Number(t.pnl),0):null,first:[...executions].sort(chronological)[0]};
 }).filter(unit=>!outcome||outcome==='all'||unit.result===outcome);
 const single=accounts.length===1,direction=ascending?1:-1;
 units.sort((a,b)=>{
  let order=0;
  if(sort==='pnl')order=(a.pnl??-Infinity)-(b.pnl??-Infinity);
  else if(sort==='symbol')order=a.first.symbol.localeCompare(b.first.symbol);
  else if(sort==='sequence'&&single)order=a.first.sequence-b.first.sequence;
  else order=chronological(a.first,b.first);
  return order*direction||chronological(a.first,b.first)*direction;
 });
 const total=units.length;
 if(reporting&&total>5000)throw new HttpError(422,'The PDF report supports up to 5,000 operations. Export CSV for larger histories.');
 const pageUnits=exporting?units:units.slice((page-1)*20,page*20);
 return {trades:pageUnits.flatMap(u=>u.executions),groups:pageUnits.map(u=>u.executions.map(t=>t.id)),total,page,pageSize:exporting?50000:20,countBy,scope};
}
export async function listCalendarTrades(userId:string,params:URLSearchParams,month:string):Promise<Trade[]> {
 const bounds=calendarMonthBounds(month);
 if(!bounds)throw new HttpError(422,'Choose a valid calendar month.');
 const db=await supabaseServer(),{scope}=await scopeFor(db,userId,params);
 return (await loadTrades(db,userId,scope.accountIds,bounds)).sort((a,b)=>(a.date??'').localeCompare(b.date??'')||chronological(a,b));
}
export async function saveTrade(userId:string,raw:unknown,id?:string){
 const data=tradeSchema.parse(raw);await ownedAccount(userId,data.accountId);
 if(id&&!data.version)throw new HttpError(422,'A record version is required.');
 const db=await supabaseServer(),result=await db.rpc('save_trade',{p_data:data as Json,...(id?{p_id:id}:{})});
 check(result.error);return tradeDto(result.data);
}
export async function removeTrade(userId:string,id:string,version:number){
 const db=await supabaseServer(),{data,error}=await db.from('trades').delete().eq('user_id',userId).eq('id',id).eq('version',version).select('id,evidencePath,additionalEvidencePaths');
 check(error);if(!data?.length)throw new HttpError(409,'This operation changed or was removed. Refresh and try again.');
 return allEvidencePaths(data[0]);
}
export async function removeEvidenceFiles(paths:string[]){
 if(!paths.length)return;
 const db=await supabaseServer(),{error}=await db.storage.from(EVIDENCE_BUCKET).remove(paths);
 if(error)console.error('Evidence cleanup failed:',error.message);
}
export async function saveScenario(userId:string,raw:unknown){
 const data=scenarioSchema.parse(raw),db=await supabaseServer();
 const result=await db.from('scenarios').insert({...data,user_id:userId}).select('*').single();check(result.error);return result.data;
}
export async function listScenarios(userId:string){
 const db=await supabaseServer(),records=[];
 for(let offset=0;;offset+=500){const r=await db.from('scenarios').select('*').eq('user_id',userId).order('createdAt',{ascending:false}).order('id').range(offset,offset+499);check(r.error);records.push(...r.data||[]);if((r.data?.length||0)<500)break;}
 return records;
}
export async function removeScenario(userId:string,id:string){
 const db=await supabaseServer(),{data,error}=await db.from('scenarios').delete().eq('user_id',userId).eq('id',id).select('id');
 check(error);if(!data?.length)throw new HttpError(404,'Scenario not found.');
}
export interface PreferencePatch {theme?:'light'|'dark'|'system';accountId?:string|null;scope?:string|null;countBy?:CountBy;units?:Units}
export async function savePreferences(userId:string,patch:PreferencePatch){
 const db=await supabaseServer(),update:Record<string,unknown>={user_id:userId,updated_at:new Date().toISOString()};
 if(patch.theme)update.theme=patch.theme;
 if(patch.accountId!==undefined){if(patch.accountId)await ownedAccount(userId,patch.accountId);update.selectedAccountId=patch.accountId;}
 if(patch.scope!==undefined){
  const {accounts,groups}=await loadAccountsAndGroups(db,userId),scope=resolveScope(patch.scope,accounts,groups);
  update.scope=scope.key;if(scope.accountIds.length===1)update.selectedAccountId=scope.accountIds[0];
 }
 if(patch.countBy)update.countBy=patch.countBy;
 if(patch.units)update.units=patch.units;
 const r=await db.from('preferences').upsert(update as {user_id:string});
 check(r.error);
}
export async function saveAccountGroup(userId:string,raw:unknown,id?:string){
 const data=accountGroupSchema.parse(raw),db=await supabaseServer();
 const result=await db.rpc('save_account_group',{p_name:data.name,p_account_ids:data.accountIds,...(id?{p_id:id}:{})});
 if(result.error?.code==='23505')throw new HttpError(409,'A group with this name already exists.');
 check(result.error);
 const {groups}=await loadAccountsAndGroups(db,userId);
 return groups.find(g=>g.id===result.data)!;
}
export async function removeAccountGroup(userId:string,id:string){
 const db=await supabaseServer(),{data,error}=await db.from('account_groups').delete().eq('id',id).eq('user_id',userId).select('id');
 check(error);if(!data?.length)throw new HttpError(404,'Group not found.');
}
/** One idea executed on several accounts. Each execution is validated like a single trade. */
export async function saveTradeIdea(userId:string,raw:unknown){
 const {shared,executions}=tradeIdeaSchema.parse(raw);
 const {accounts}=await loadAccountsAndGroups(await supabaseServer(),userId);
 if(executions.some(e=>!accounts.some(a=>a.id===e.accountId)))throw new HttpError(404,'Trading account not found.');
 const parsed=executions.map(e=>tradeSchema.parse({...shared,...e}));
 const sharedFields=tradeSchema.omit({accountId:true,riskPercent:true,grossPnl:true,pnl:true,commission:true,notes:true,feelings:true,evidenceUrl:true,additionalEvidenceUrls:true,duration:true,version:true,sequence:true}).parse(shared);
 const perExecution=parsed.map(p=>({accountId:p.accountId,riskPercent:p.riskPercent,grossPnl:p.grossPnl,commission:p.commission,notes:p.notes,feelings:p.feelings,evidenceUrl:p.evidenceUrl,additionalEvidenceUrls:p.additionalEvidenceUrls,duration:p.duration}));
 const db=await supabaseServer(),result=await db.rpc('save_trade_idea',{p_shared:sharedFields as unknown as Json,p_executions:perExecution as unknown as Json});
 check(result.error);return (result.data as unknown[]).map(tradeDto);
}
export async function linkExecutions(userId:string,raw:unknown){
 const {tradeIds}=z.object({tradeIds:z.array(z.uuid()).min(2).max(50)}).parse(raw),db=await supabaseServer();
 const result=await db.rpc('link_trade_executions',{p_trade_ids:tradeIds});
 if(result.error?.code==='22023')throw new HttpError(422,'An idea can have only one execution per account.');
 if(result.error?.code==='P0002')throw new HttpError(404,'Operation not found.');
 check(result.error);return {ideaId:result.data};
}
export async function unlinkExecution(userId:string,raw:unknown){
 const {tradeId}=z.object({tradeId:z.uuid()}).parse(raw),db=await supabaseServer();
 const result=await db.rpc('unlink_trade_execution',{p_trade_id:tradeId});
 if(result.error?.code==='P0002')throw new HttpError(404,'Operation not found.');
 check(result.error);return {ideaId:result.data};
}
export async function linkSuggestions(userId:string,params:URLSearchParams){
 const db=await supabaseServer(),{scope}=await scopeFor(db,userId,params);
 return suggestExecutionLinks(await loadTrades(db,userId,scope.accountIds)).slice(0,100);
}
export async function ideaExecutions(userId:string,ideaId:string){
 const db=await supabaseServer(),{data,error}=await db.from('trade_records').select('*').eq('user_id',userId).eq('ideaId',ideaId);
 check(error);return (data||[]).map(tradeDto).sort(chronological);
}
export async function importWorkbook(parsed:ReturnType<typeof parseWorkbook>){
 const db=await supabaseServer(),result=await db.rpc('import_workbook',{p_sheets:parsed as unknown as Json});
 check(result.error);return result.data;
}
export async function isReviewAdmin(userId:string){
 const db=await supabaseServer(),{data,error}=await db.from('user_roles').select('role').eq('user_id',userId).in('role',['review_admin','admin']).maybeSingle();
 check(error);return Boolean(data);
}
export async function getReviewWorkspace(userId:string):Promise<ReviewWorkspace>{
 const db=await supabaseServer();
 const roleResult=await db.from('user_roles').select('role').eq('user_id',userId).maybeSingle();check(roleResult.error);
 const legacyModerator=roleResult.data?.role==='review_admin';
 const query=db.from('review_submissions').select('*').order('submitted_at',{ascending:false});
 const reviews=legacyModerator?await query:await query.eq('user_id',userId);
 check(reviews.error);
 return {reviews:(reviews.data||[]).map(reviewDto),isAdmin:legacyModerator};
}
export async function getApprovedReviews(){
 const db=await supabaseServer(),{data,error}=await db.from('review_submissions').select('*').eq('status','approved').order('approved_at',{ascending:false}).limit(6);
 check(error);return (data||[]).map(reviewDto);
}
export async function submitReview(userId:string,raw:unknown){
 const {reviewText}=reviewSubmissionSchema.parse(raw),db=await supabaseServer();
 // The database trigger replaces these ownership and status values with the
 // authenticated user's profile data before RLS evaluates the insert.
 const {data,error}=await db.from('review_submissions').insert({user_id:userId,reviewer_name:'Submitting user',review_text:reviewText,status:'pending'}).select('*').single();
 check(error);return reviewDto(data);
}
export async function moderateReview(userId:string,id:string,raw:unknown){
  const {action}=reviewModerationSchema.parse(raw);
 if(!await isReviewAdmin(userId))throw new HttpError(403,'You do not have permission to moderate reviews.');
 const db=await supabaseServer();
 const target=await db.from('review_submissions').select('user_id').eq('id',id).maybeSingle();
 check(target.error);if(!target.data)throw new HttpError(404,'Review not found.');
 if(target.data.user_id===userId)throw new HttpError(403,'Administrators cannot moderate their own reviews.');
 const status:ReviewStatus=action==='approve'?'approved':'rejected';
 const {data,error}=await db.from('review_submissions').update({status}).eq('id',id).select('*').maybeSingle();
 check(error);if(!data)throw new HttpError(404,'Review not found.');return reviewDto(data);
}
export async function removeReview(userId:string,id:string){
 if(!await isReviewAdmin(userId))throw new HttpError(403,'You do not have permission to delete reviews.');
 const db=await supabaseServer();
 const target=await db.from('review_submissions').select('user_id').eq('id',id).maybeSingle();
 check(target.error);if(!target.data)throw new HttpError(404,'Review not found.');
 if(target.data.user_id===userId)throw new HttpError(403,'Administrators cannot delete their own reviews.');
 const {data,error}=await db.from('review_submissions').delete().eq('id',id).select('id');
 check(error);if(!data?.length)throw new HttpError(404,'Review not found.');
}
