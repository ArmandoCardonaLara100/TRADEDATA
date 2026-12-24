import type {ServerTimer} from './timing';
import {realizedR} from '../analytics/risk';
import {rSample} from '../simulation/funding-input';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import {readCsv,ImportFileError,MAX_COLUMNS} from '../import/csv';
import {readXlsx,combineSheets} from '../import/xlsx';
import {readNotion} from '../import/notion';
import {readPdf} from '../import/pdf';
import {readMetaTrader,symbolCandidates,MT_HEADERS} from '../import/metatrader';
import {PRESETS} from '../import/presets';
import {groupFills,FILL_HEADERS,FILL_MAPPING,FILL_NUMBER_FORMATS} from '../import/fills';
import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {TARGETS,REQUIRED,headerKey,suggestMapping,fold,type Mapping,type DateOrder,type Target} from '../import/fields';
import {detectDateFormat,readNumber,type NumberFormat} from '../import/normalize';
import {dateFormatFor,describeFields,numberFormatsFor,fileRow,needsRowFix,reportCsv,rowState,shownProblems,suggestFromFile,NUMERIC_TARGETS} from '../import/review';
import {markDuplicates,savedKeys,type SeenRows} from '../import/duplicates';
import {mapRow,duplicateKey,isDuplicate,type AutoFix,type MappedRow,type RowFix,type Problem} from '../import/map-rows';
import {importMessages} from '../import-messages';
import {sourceByKey,MAX_UPLOAD_BYTES} from '../import/sources';
import {instrumentById,instrumentForSymbol,symbolKey} from '../instruments';
import {defaultPointValue} from '../analytics/session';
import {supabaseServer} from '../supabase/server';
import {HttpError} from './http';
import {classify} from '../analytics/journal';
import {calendarMonthBounds} from '../analytics/calendar';
import {auditR,rSource} from '@/lib/analytics/r-multiple';
import type {Answers} from '@/lib/session-templates';
import {accountBreakdown,chronological,closestToLimit,combinedCurve,ideaOutcome,inPeriod,latestIdeas,periodBounds,scopedAnalytics,suggestExecutionLinks,summarizeScope} from '../analytics/multi-account';
import {resolveScope,type ResolvedScope} from '../scope';
import {accountStages,inStage,riskBases,stageOnDay,netBefore,stageAccount,phaseTrades,stageLedger,tradesByStage,nextStages,stagePhase,tradeMoment} from '../analytics/stages';
import {normalizeRules,normalizeSymbol,sessionStatus} from '../analytics/session';
import {dailyLossHits,dailyLossLimits,itemsToConfirm,planItems,totalLossRules} from '../session-plan';
import {toInsightUnit} from '../analytics/what-works';
import {addDays,currenciesFor,localParts,newsHistory,newsWindowHits,nextHighImpact,toLocal,validTimeZone,weekStart} from '../analytics/economic';
import {ensureCalendar,readEvents} from './economic-calendar';
import {buildUnits,executionR} from '../analytics/multi-account';
import {accountSchema,accountIdentitySchema,accountGroupSchema,stageSchema,phaseChangeSchema,movePhaseSchema,stopTrackingSchema,withdrawalSchema,ideaLevelsSchema,sessionStartSchema,sessionCloseSchema,sessionUpdateSchema,templateSchema,answersSchema,sessionRulesSchema,instrumentSpecSchema,tradeSchema,tradeIdeaSchema,scenarioSchema,reviewSubmissionSchema,reviewModerationSchema} from '../validation/schemas';
import type {AccountGroup,Bias,AccountRule,AccountStage,AccountType,AppNotification,CountBy,FirmTemplate,InstrumentSpec,Market,NotificationKind,NotificationPreference,NotificationType,TradingSession,SessionSummary,Withdrawal,DrawdownType,Period,SavedInstrument,SavedStrategy,Trade,TradingAccount,Units} from '@/types/trading';
import type {Json} from '../supabase/types';
import type {parseWorkbook} from '../import/workbook';
import type {ReviewSubmission,ReviewWorkspace,ReviewStatus} from '@/types/reviews';
import {allEvidencePaths,EVIDENCE_BUCKET} from '../evidence';

type DbError={code:string;message:string;details?:string};
export function check(error:DbError|null) {
 if(!error)return;
 // Community gate (Part 4): rules, 18+ or suspension, with the reason for the screen.
 const gate=/^(COMMUNITY_[A-Z]+): (.*)$/.exec(error.message??'');if(gate)throw new HttpError(403,gate[2],gate[1]);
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
 return {...t,tradeTime:t.tradeTime??null,grossPnl:t.grossPnl??t.pnl,commission:t.commission??'0',ideaId:t.ideaId||t.id,
  entryPrice:t.entryPrice??null,stopPrice:t.stopPrice??null,targetPrice:t.targetPrice??null,exitPrice:t.exitPrice??null,lots:t.lots??null,sessionId:t.sessionId??null,instrumentId:t.instrumentId??null,
  openedAt:t.openedAt??null,closedAt:t.closedAt??null,savedAt:t.savedAt??null,phaseId:t.phaseId??null,phaseStatus:t.phaseStatus??'auto',phaseReview:t.phaseReview??null};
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
function stageDto(raw:Record<string,unknown>):AccountStage{
 if(!raw.id||!raw.account_id||typeof raw.starting_balance!=='string'||typeof raw.started_at!=='string')throw new Error('Invalid stage response.');
 return {id:String(raw.id),accountId:String(raw.account_id),stage:String(raw.stage),stageOrder:Number(raw.stage_order),startedAt:String(raw.started_at),endedAt:(raw.ended_at as string)||null,
  startingBalance:raw.starting_balance as string,profitTargetPct:(raw.profit_target_pct as string)??null,maxLossPct:String(raw.max_loss_pct),dailyLossPct:(raw.daily_loss_pct as string)??null,
  drawdownType:raw.drawdown_type==='trailing'?'trailing':'static',profitSplitPct:(raw.profit_split_pct as string)??null,templateId:(raw.template_id as string)??null,note:String(raw.note??''),
  startsAt:(raw.starts_at as string)??null,endsAt:(raw.ends_at as string)??null,startedAfterTradeId:(raw.started_after_trade_id as string)??null,endedByTradeId:(raw.ended_by_trade_id as string)??null,needsZoneReview:raw.needs_zone_review===true,minTradingDays:(raw.min_trading_days as number|null)??null};
}
function withdrawalDto(raw:Record<string,unknown>):Withdrawal{
 if(!raw.id||typeof raw.gross_profit_withdrawn!=='string')throw new Error('Invalid withdrawal response.');
 return {id:String(raw.id),accountId:String(raw.account_id),stageId:String(raw.stage_id),withdrawnAt:String(raw.withdrawn_at),date:String(raw.date),grossProfitWithdrawn:raw.gross_profit_withdrawn as string,
  amountReceived:String(raw.amount_received),balanceBefore:String(raw.balance_before),balanceAfter:String(raw.balance_after),resetsBalance:Boolean(raw.resets_balance),note:String(raw.note??'')};
}
async function loadAccountsAndGroups(db:Db,userId:string){
 const [accountsResult,rulesResult,groupsResult,membersResult,stagesResult,withdrawalsResult,archivedResult]=await Promise.all([
  db.from('account_records').select('*').eq('user_id',userId).order('createdAt'),
  db.from('account_rule_records').select('*').eq('user_id',userId).order('phase_number'),
  db.from('account_groups').select('id,name').eq('user_id',userId).order('name'),
  db.from('account_group_members').select('group_id,account_id').eq('user_id',userId),
  db.from('account_stage_records').select('*').eq('user_id',userId).order('stage_order'),
  db.from('withdrawal_records').select('*').eq('user_id',userId).order('withdrawn_at'),
  db.from('trading_accounts').select('id,archived_at' as 'id').eq('user_id',userId),
 ]);
 check(accountsResult.error);check(archivedResult.error);
 // Archived accounts (spec 2.2.2) leave every list and scope; their data stays untouched.
 const archivedAt=new Map(((archivedResult.data||[]) as unknown as {id:string;archived_at:string|null}[]).filter(a=>a.archived_at).map(a=>[a.id,a.archived_at!]));check(rulesResult.error);check(groupsResult.error);check(membersResult.error);check(stagesResult.error);check(withdrawalsResult.error);
 const stages=(stagesResult.data||[]).map(raw=>stageDto(raw as Record<string,unknown>)),withdrawals=(withdrawalsResult.data||[]).map(raw=>withdrawalDto(raw as Record<string,unknown>));
 const rulesByAccount=new Map<string,AccountRule[]>();
 for(const raw of rulesResult.data||[]){if(!raw.account_id)continue;const rules=rulesByAccount.get(raw.account_id)||[];rules.push(ruleDto(raw));rulesByAccount.set(raw.account_id,rules);}
 const all=(accountsResult.data||[]).map((raw,index)=>({...accountDto(raw,rulesByAccount.get(raw.id!)||[],index),activeStage:stages.find(st=>st.accountId===raw.id&&st.endedAt===null)??null}));
 const accounts=all.filter(a=>!archivedAt.has(a.id));
 const archived=all.filter(a=>archivedAt.has(a.id)).map(a=>({...a,archivedAt:archivedAt.get(a.id)!}));
 const groups:AccountGroup[]=(groupsResult.data||[]).map(g=>({id:g.id,name:g.name,accountIds:accounts.filter(a=>(membersResult.data||[]).some(m=>m.group_id===g.id&&m.account_id===a.id)).map(a=>a.id)}));
 return {accounts,groups,stages,withdrawals,archived};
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
 return withPointValues(db,userId,records);
}
/** The user's instrument values (else the catalog) on each trade, so 1 R can be measured from the stop (analytics/risk). */
async function withPointValues(db:Db,userId:string,trades:Trade[]){
 if(!trades.length)return trades;
 const valueOf=await pointValues(db,userId);
 for(const t of trades)if(t.symbol)t.pointValue=valueOf(t.symbol,t.entryPrice?Number(t.entryPrice):null);
 return trades;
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
export interface WorkspaceOptions {scope?:string|null;countBy?:string|null;period?:string|null;today?:string|null;stage?:string|null}
export async function getWorkspace(userId:string,options:WorkspaceOptions={}){
 const db=await supabaseServer();
 const [{accounts,groups,stages,withdrawals,archived},preferencesResult,instrumentsResult,strategiesResult,openSessionResult,favoritesResult]=await Promise.all([
  loadAccountsAndGroups(db,userId),
  db.from('preferences').select('*').eq('user_id',userId).maybeSingle(),
  db.from('saved_instruments').select('*').eq('user_id',userId).order('name'),
  db.from('strategies').select('id,name').eq('user_id',userId).order('name'),
  db.from('trading_session_records').select('id,started_at,markets').eq('user_id',userId).is('ended_at',null).maybeSingle(),
  db.from('instrument_favorites').select('instrument_id').eq('user_id',userId),
 ]);
 check(preferencesResult.error);check(instrumentsResult.error);check(strategiesResult.error);check(openSessionResult.error);
 const openSession=openSessionResult.data?{id:openSessionResult.data.id!,startedAt:openSessionResult.data.started_at!,markets:(openSessionResult.data.markets||[]) as Market[]}:null;
 const preference=preferencesResult.data,instruments=(instrumentsResult.data||[]).map(instrumentDto),strategies=(strategiesResult.data||[]).map(strategyDto);
 const scope:ResolvedScope=resolveScope(options.scope??preference?.scope??preference?.selectedAccountId??'all',accounts,groups);
 const countBy:CountBy=isCountBy(options.countBy)?options.countBy:isCountBy(preference?.countBy)?preference.countBy:'idea';
 const units:Units=isUnits(preference?.units)?preference.units:'usd';
 const period:Period=isPeriod(options.period)?options.period:'all';
 const scoped=accounts.filter(a=>scope.accountIds.includes(a.id)),account=scoped[0]||null;
 // Per-stage statistics apply when exactly one account is selected.
 const accountStagesList=scoped.length===1?stages.filter(st=>st.accountId===scoped[0].id):[];
 const selectedStage=accountStagesList.find(st=>st.id===options.stage)??null;
 const base={accounts,groups,scope,countBy,units,period,instruments,strategies,theme:preference?.theme||'system',account,scopedAccounts:scoped,mixedCurrency:new Set(scoped.map(a=>a.currency)).size>1,
  stages:accountStagesList,stage:selectedStage?.id??null,openSession,favorites:(favoritesResult.data||[]).map(f=>f.instrument_id),guide:guideDto((preference as {guide?:unknown}|null)?.guide),progress:await guideProgress(db,userId),pendingFriends:await pendingFriendRequests(),timezone:validTimeZone(preference?.timezone)?preference!.timezone:'UTC',timezoneAuto:(preference as {timezone_auto?:boolean}|null)?.timezone_auto!==false,archivedAccounts:archived,profile:await profileDto(db,userId)};
 if(!account)return {...base,analytics:null,overview:null,recent:[] as Trade[]};
 const today=validDay(options.today),lifetime=await loadTrades(db,userId,scope.accountIds),bounds=periodBounds(period,today);
 // With a phase selected, only its trades count: the ones in the period, and the ones before it for the opening equity.
 const inView=selectedStage?tradesByStage(lifetime,accountStagesList).get(selectedStage.id)!:lifetime;
 const trades=inView.filter(t=>inPeriod(t,bounds));
 const statsAccounts=selectedStage?[stageAccount(scoped[0],selectedStage)]:scoped;
 // A period starts from the equity just before it (drawdown is measured from there).
 const priorNet=netBefore(inView,bounds.from);
 const openingEquity=priorNet?statsAccounts.reduce((n,a)=>n+Number(a.initialBalance),0)+priorNet:undefined;
 const analytics=scopedAnalytics(trades,statsAccounts,countBy,openingEquity);analytics.equity=downsampleEquity(analytics.equity);
 const breakdown=scoped.map(a=>accountBreakdown(trades,a,lifetime,{stages,withdrawals,today}));
 const overview={summary:summarizeScope(trades,scoped,countBy),breakdown,closest:closestToLimit(breakdown),curve:combinedCurve(trades,scoped,countBy),latestIdeas:latestIdeas(lifetime,scoped),rAudit:auditR(trades,scoped,countBy)};
 return {...base,analytics,overview,recent:[...lifetime].sort(chronological).slice(-6).reverse()};
}
/** The account page: stages, withdrawals, per-stage ledgers and templates. */
export async function getAccountStages(userId:string,accountId:string,today?:string|null,timer?:ServerTimer){
 const db=await supabaseServer(),step=<T,>(name:string,work:Promise<T>)=>timer?timer.step(name,work):work;
 // Independent reads run together (spec 1.1): accounts with stages, templates, this account's trades and where
 // the rule would place each trade (the review card proposes it; nothing is saved). Ownership is checked below.
 const [{accounts,stages,withdrawals},templatesResult,trades,proposals]=await Promise.all([
  step('accounts',loadAccountsAndGroups(db,userId)),step('templates',Promise.resolve(db.from('firm_templates').select('*').order('sort_order'))),
  step('trades',loadTrades(db,userId,[accountId])),step('proposals',Promise.resolve(db.rpc('phase_proposals',{p_account_id:accountId}))),
 ]);
 check(templatesResult.error);
 const account=accounts.find(a=>a.id===accountId);if(!account)throw new HttpError(404,'Trading account not found.');
 check(proposals.error);
 const own=stages.filter(st=>st.accountId===accountId),ownWithdrawals=withdrawals.filter(w=>w.accountId===accountId);
 const view=accountStages(account,trades,own,ownWithdrawals,validDay(today));
 const listed=phaseTrades(trades,own,account,new Map((proposals.data||[]).map(p=>[p.trade_id,{stageId:p.stage_id,certain:p.certain}])));
 const totals=new Map<string,{r:number;withR:number}>();for(const t of listed)if(t.stageId&&t.pnl!==null){const x=totals.get(t.stageId)||{r:0,withR:0};if(t.r!==null){x.r+=t.r;x.withR++;}totals.set(t.stageId,x);}
 const phaseCount=Math.max(account.rules.filter(r=>r.phaseNumber!==null).length,...own.map(st=>stagePhase(st.stage)??0),own.length?1:0);
 const templates:FirmTemplate[]=(templatesResult.data||[]).map(t=>firmTemplateDto(t as Record<string,unknown>));
 return {
  account,stages:own,withdrawals:ownWithdrawals,templates,phaseCount,
  ledgers:view.ledgers.map(({ledger})=>({...ledger,totalR:totals.get(ledger.stageId)?.withR?totals.get(ledger.stageId)!.r:null,points:ledger.points.length>600?ledger.points.filter((_,i,all)=>i%Math.ceil(all.length/600)===0||i===all.length-1):ledger.points})),
  activeStageId:view.active?.stage.id??null,withdrawn:view.withdrawn,
  next:nextStages(view.active?.stage??null,phaseCount),
  totalOperations:trades.filter(t=>t.pnl!==null).length,
  trades:listed,
 };
}
export type {PhaseTrade} from '../analytics/stages';
export interface PhaseMove {tradeId:string;sequence:number;symbol:string;direction:Trade['direction'];pnl:string|null;date:string|null;time:string|null;at:string|null;closeKnown:boolean;futureDated:boolean;certain:boolean;from:string;to:string;canKeep:boolean}
export interface PhaseChange {token:string;moves:PhaseMove[];review:number;boundaryAt:string|null;zone:string;saved:boolean;stageId:string;moved?:number}
/** Preview a phase change, or confirm exactly what was previewed. Nothing is saved without confirm. */
export async function changePhase(userId:string,accountId:string,raw:unknown){
 const change=phaseChangeSchema.parse(raw),data=change.action==='undo'?{}:stageSchema.parse(change.data);
 if(change.action!=='undo'&&change.action!=='edit'&&!(data as {stage?:string}).stage)throw new HttpError(422,'Choose the stage.');
 const db=await supabaseServer(),result=await db.rpc('change_account_phase',{p_account_id:accountId,p_action:change.action,p_data:data as unknown as Json,p_confirm:change.confirm,p_keep:change.keep,p_token:change.token});
 if(result.error?.code==='PT409')throw new HttpError(409,result.error.message);
 stageError(result.error);return result.data as unknown as PhaseChange;
}
/** Place one trade in a phase by hand, or confirm the one it is in. */
/**
 * One trade: place it in a phase (or confirm the one it is in), take it out of the funded record after the
 * burn (it stays in the journal), put it back, or move it to another of the user's accounts.
 */
export async function moveTradeToPhase(userId:string,tradeId:string,raw:unknown){
 const body=movePhaseSchema.parse(raw),db=await supabaseServer();
 const result='stageId' in body?await db.rpc('move_trade_to_phase',{p_trade_id:tradeId,p_stage_id:body.stageId})
  :'excluded' in body?await db.rpc('set_trade_excluded',{p_trade_id:tradeId,p_excluded:body.excluded})
  :await db.rpc('move_trade_to_account',{p_trade_id:tradeId,p_account_id:body.accountId});
 stageError(result.error);return result.data;
}
/** "Dejar de seguir etapas": the stages are archived (never deleted), the trades stay, the account takes the chosen type. */
export async function stopTrackingStages(userId:string,accountId:string,raw:unknown){
 const {accountType}=stopTrackingSchema.parse(raw),db=await supabaseServer(),result=await db.rpc('stop_tracking_stages',{p_account_id:accountId,p_type:accountType});
 stageError(result.error);return result.data;
}
/** The user confirms a boundary that was read without their saved time zone. */
export async function confirmPhaseBoundary(userId:string,stageId:string){
 const db=await supabaseServer(),result=await db.rpc('confirm_phase_boundary',{p_stage_id:stageId});
 stageError(result.error);return {stageId:result.data};
}
function stageError(error:{code:string;message:string}|null){
 if(error?.code==='22023')throw new HttpError(422,error.message);
 if(error?.code==='P0002')throw new HttpError(404,error.message);
 check(error);
}
/** Balance before the withdrawal comes from the journal, not from the browser. */
export async function recordWithdrawal(userId:string,accountId:string,raw:unknown){
 const data=withdrawalSchema.parse(raw),db=await supabaseServer();
 const {stages,withdrawals}=await loadAccountsAndGroups(db,userId);
 const own=stages.filter(st=>st.accountId===accountId),active=own.find(st=>st.endedAt===null);
 if(!active||active.stage!=='funded')throw new HttpError(422,'Withdrawals need an active funded stage.');
 const at=data.withdrawnAt.length===16?`${data.withdrawnAt}:00`:data.withdrawnAt;
 if(at<active.startedAt)throw new HttpError(422,'The withdrawal is before the funded stage started.');
 const trades=(await loadTrades(db,userId,[accountId])).filter(t=>{const moment=tradeMoment(t);return moment!==null&&moment<=at;});
 const earlier=withdrawals.filter(w=>w.accountId===accountId&&w.withdrawnAt<at);
 const before=stageLedger(active,tradesByStage(trades,own).get(active.id)!,earlier).balance;
 const result=await db.rpc('record_withdrawal',{p_account_id:accountId,p_data:{...data,balanceBefore:String(before)} as unknown as Json});
 stageError(result.error);return {withdrawalId:result.data};
}
export async function removeWithdrawal(userId:string,id:string){
 const db=await supabaseServer(),{data,error}=await db.from('withdrawals').delete().eq('id',id).eq('user_id',userId).select('id');
 check(error);if(!data?.length)throw new HttpError(404,'Withdrawal not found.');
}
function sessionDto(raw:Record<string,unknown>,instruments:Record<string,unknown>[],accounts:Record<string,unknown>[]):TradingSession{
 return {id:String(raw.id),startedAt:String(raw.started_at),endedAt:(raw.ended_at as string)||null,localDate:String(raw.local_date),markets:(raw.markets||[]) as Market[],
  rest:(raw.rest as number)??null,focus:(raw.focus as number)??null,emotional:(raw.emotional as number)??null,intention:String(raw.intention??''),rules:normalizeRules(raw.rules),
  notes:String(raw.notes??''),hasScreenshot:Boolean(raw.has_screenshot),shared:Boolean(raw.shared),followedPlan:(raw.followed_plan as TradingSession['followedPlan'])??null,
  wentWell:String(raw.went_well??''),toImprove:String(raw.to_improve??''),scenarios:String(raw.scenarios??''),
  template:(raw.template as TradingSession['template'])??null,preAnswers:(raw.pre_answers as Answers)??{},postAnswers:(raw.post_answers as Answers)??{},planAnswers:(raw.plan_answers as Answers)??{},lesson:String(raw.lesson??''),
  executionRating:(raw.execution_rating as number)??null,postCompletedAt:(raw.post_completed_at as string)??null,
  status:raw.post_completed_at?'postmarket_completed':raw.ended_at?'session_completed':'premarket_completed',
  instruments:instruments.filter(i=>i.session_id===raw.id).sort((a,b)=>Number(a.sort_order)-Number(b.sort_order)).map(i=>({symbol:String(i.symbol),instrumentId:(i.instrument_id as string)??null,bias:i.bias as Bias,levels:String(i.levels??''),note:String(i.note??''),imagePath:String(i.image_path??'')||null})),
  accounts:accounts.filter(a=>a.session_id===raw.id).map(a=>({accountId:String(a.account_id),riskPct:(a.risk_pct as string)??null}))};
}
async function loadSessionTrades(db:Db,userId:string,sessionIds:string[]){
 if(!sessionIds.length)return [] as Trade[];
 const {data,error}=await db.from('trade_records').select('*').eq('user_id',userId).in('sessionId',sessionIds);
 check(error);return (data||[]).map(tradeDto);
}
/**
 * Everything the session screens need: the saved plan, the open session (if
 * any) with its trades and rule status, each account's risk base and today's
 * daily-loss room, instrument specs and recent closed sessions.
 */
export async function getCurrentSession(userId:string,today?:string|null){
 const db=await supabaseServer(),day=validDay(today);
 const [{accounts,stages,withdrawals},plan,open,recent,specs]=await Promise.all([
  loadAccountsAndGroups(db,userId),
  db.from('trading_plans').select('*').eq('user_id',userId).maybeSingle(),
  db.from('trading_session_records').select('*').eq('user_id',userId).is('ended_at',null).maybeSingle(),
  db.from('trading_session_records').select('*').eq('user_id',userId).not('ended_at','is',null).order('started_at',{ascending:false}).limit(10),
  db.from('instrument_spec_records').select('*').eq('user_id',userId).order('symbol'),
 ]);
 check(plan.error);check(open.error);check(recent.error);check(specs.error);
 const sessionIds=[open.data?.id,...(recent.data||[]).map(r=>r.id)].filter((v):v is string=>Boolean(v));
 const [instrumentRows,accountRows,sessionTrades]=await Promise.all([
  sessionIds.length?db.from('session_instruments').select('*').eq('user_id',userId).in('session_id',sessionIds):Promise.resolve({data:[],error:null}),
  sessionIds.length?db.from('session_account_records').select('*').eq('user_id',userId).in('session_id',sessionIds):Promise.resolve({data:[],error:null}),
  loadSessionTrades(db,userId,sessionIds),
 ]);
 check(instrumentRows.error);check(accountRows.error);
 const toSession=(raw:Record<string,unknown>)=>sessionDto(raw,(instrumentRows.data||[]) as Record<string,unknown>[],(accountRows.data||[]) as Record<string,unknown>[]);
 // Risk is sized on the active stage's starting balance when the account tracks stages.
 const allTrades=await loadTrades(db,userId,accounts.map(a=>a.id));
 const accountInfo=accounts.map(account=>{
  const own=stages.filter(st=>st.accountId===account.id),active=own.find(st=>st.endedAt===null);
  const ledger=active?stageLedger(active,tradesByStage(allTrades.filter(t=>t.accountId===account.id),own).get(active.id)!,withdrawals,day):null;
  return {accountId:account.id,riskBase:Number(active?.startingBalance??account.initialBalance),balance:ledger?.balance??null,daily:ledger?.daily??null,breached:active?.stage==='breached'};
 });
 const session=open.data?toSession(open.data as Record<string,unknown>):null;
 const status=session?sessionStatus(sessionTrades.filter(t=>t.sessionId===session.id),accounts,normalizeRules(session.rules),new Map(accountInfo.map(i=>[i.accountId,i.riskBase]))):null;
 // Today's medium/high events in the user's timezone, for the premarket and the live view.
 const tz=await userTimezone(db,userId),todayIso=new Date().toISOString();
 const calendar=await ensureCalendar(addDays(day,-1),addDays(day,1),30);
 const todayEvents=calendar.status==='unavailable'?[]:toLocal(await readEvents(`${addDays(day,-1)}T00:00:00Z`,`${addDays(day,2)}T00:00:00Z`).catch(()=>[]),tz).filter(e=>e.date===day&&e.impact!=='low');
 const sessionCurrencies=session?currenciesFor(session.instruments.map(i=>i.symbol)):[];
 if(session&&status){const rules=normalizeRules(session.rules);if(rules.newsBufferMin.enabled)for(const hit of newsWindowHits(sessionTrades.filter(t=>t.sessionId===session.id),todayEvents,rules.newsBufferMin.value))status.violations.push({rule:'newsBuffer',detail:`${hit.event.time} ${hit.event.currency} ${hit.event.event}`});}
 // Today's plan daily loss limits reached (alert only: the session and the trades stay as they are).
 const lossAlerts=session?.template?.plan?dailyLossHits(dailyLossLimits(session.template.plan,session.planAnswers??{}),
  accounts.filter(a=>session.accounts.some(x=>x.accountId===a.id)).map(a=>({accountId:a.id,name:a.name,currency:a.currency,riskBase:accountInfo.find(i=>i.accountId===a.id)!.riskBase,
   todayNet:allTrades.filter(t=>t.accountId===a.id&&t.pnl!==null&&t.date===day).reduce((total,t)=>total+Number(t.pnl),0)}))):[];
 return {
  lesson:await lastLesson(userId),lossAlerts,
  plan:{rules:normalizeRules(plan.data?.rules),intention:plan.data?.intention||''},
  calendar:{status:calendar.status,timezone:tz,todayEvents,next:nextHighImpact(todayEvents,sessionCurrencies,todayIso)},
  session,status,trades:session?sessionTrades.filter(t=>t.sessionId===session.id).sort((a,b)=>chronological(b,a)):[],
  accountInfo,specs:(specs.data||[]).map(r=>({symbol:r.symbol!,pointValue:r.point_value!,lotStep:r.lot_step!})) as InstrumentSpec[],
  recent:(recent.data||[]).map(raw=>{const item=toSession(raw as Record<string,unknown>),own=sessionTrades.filter(t=>t.sessionId===item.id),closed=own.filter(t=>t.pnl!==null);
   return {...item,ideas:new Set(own.map(t=>t.ideaId)).size,netUsd:closed.reduce((total,t)=>total+Number(t.pnl),0)};}),
 };
}
function sessionError(error:{code:string;message:string}|null){
 if(error?.code==='22023')throw new HttpError(409,error.message);
 if(error?.code==='P0002')throw new HttpError(404,error.message);
 check(error);
}
export async function startSession(userId:string,raw:unknown){
 const data=sessionStartSchema.parse(raw),db=await supabaseServer();
 const result=await db.rpc('start_trading_session',{p_data:{...data,instruments:data.instruments.map(i=>({...i,symbol:i.symbol.toUpperCase()}))} as unknown as Json});
 if(result.error?.code==='22023'&&/catalog|instrument/i.test(result.error.message))throw new HttpError(422,result.error.message);
 sessionError(result.error);return {sessionId:result.data};
}
export async function closeSession(userId:string,id:string,raw:unknown){
 const data=sessionCloseSchema.parse(raw),db=await supabaseServer(),result=await db.rpc('close_trading_session',{p_id:id,p_data:data as unknown as Json});
 sessionError(result.error);return {sessionId:result.data};
}
/** Discard a session started by mistake: only while it has no trades. */
export async function discardSession(userId:string,id:string){
 const db=await supabaseServer(),trades=await db.from('trades').select('id').eq('user_id',userId).eq('sessionId',id).limit(1);
 check(trades.error);if(trades.data?.length)throw new HttpError(409,'This session has trades. Close it instead.');
 const removed=await db.from('trading_sessions').delete().eq('id',id).eq('user_id',userId).is('ended_at',null).select('id,screenshot_path');
 check(removed.error);if(!removed.data?.length)throw new HttpError(404,'Open session not found.');
 return removed.data[0].screenshot_path||'';
}
/**
 * Session history, newest first. Filters: from/to (local dates), q (searches
 * notes, intention, scenarios, review and instruments), page of 20.
 */
export async function listSessions(userId:string,params:URLSearchParams){
 const db=await supabaseServer(),day=/^\d{4}-\d{2}-\d{2}$/;
 const from=params.get('from')||'',to=params.get('to')||'',q=(params.get('q')||'').trim().slice(0,80),page=Math.max(1,Number(params.get('page'))||1),size=Math.min(200,Math.max(1,Number(params.get('size'))||20));
 let query=db.from('trading_session_records').select('*').eq('user_id',userId).order('local_date',{ascending:false}).order('started_at',{ascending:false});
 if(day.test(from))query=query.gte('local_date',from);
 if(day.test(to))query=query.lte('local_date',to);
 const {data,error}=await query.limit(1000);check(error);
 const ids=(data||[]).map(r=>r.id!);
 const [instrumentRows,accountRows,trades]=await Promise.all([
  ids.length?db.from('session_instruments').select('*').eq('user_id',userId).in('session_id',ids):Promise.resolve({data:[],error:null}),
  ids.length?db.from('session_account_records').select('*').eq('user_id',userId).in('session_id',ids):Promise.resolve({data:[],error:null}),
  loadSessionTrades(db,userId,ids),
 ]);
 check(instrumentRows.error);check(accountRows.error);
 const {accounts,stages}=await loadAccountsAndGroups(db,userId),byId=new Map(accounts.map(a=>[a.id,a]));
 let sessions:SessionSummary[]=(data||[]).map(raw=>{
  const item=sessionDto(raw as Record<string,unknown>,(instrumentRows.data||[]) as Record<string,unknown>[],(accountRows.data||[]) as Record<string,unknown>[]);
  const own=trades.filter(t=>t.sessionId===item.id),closed=own.filter(t=>t.pnl!==null);
  // Rules the journal can check for a past session (the news window needs that day's calendar: not counted here).
  const rules=normalizeRules(item.rules),checked=(['maxTrades','stopAfterLosses','allowedSetups','riskPct'] as const).filter(k=>rules[k].enabled&&(k!=='allowedSetups'||rules.allowedSetups.value.length>0));
  const status=sessionStatus(own,accounts,rules,riskBases(accounts,stages,item.localDate));
  const broken=[...new Set(status.violations.map(v=>v.rule))].filter(r=>(checked as readonly string[]).includes(r));
  const units=buildUnits(own,byId,'idea'),withR=units.filter(u=>u.r!==null);
  return {...item,ideas:new Set(own.map(t=>t.ideaId)).size,executions:own.length,netUsd:closed.length?closed.reduce((sum,t)=>sum+Number(t.pnl),0):null,
   totalR:withR.length?withR.reduce((n,u)=>n+u.r!,0):null,rulesChecked:checked.length,rulesBroken:broken};
 });
 const onlyAccount=params.get('account');if(onlyAccount)sessions=sessions.filter(s=>s.accounts.some(x=>x.accountId===onlyAccount));
 if(params.get('broken')==='1')sessions=sessions.filter(s=>(s.rulesBroken?.length??0)>0);
 if(q){const needle=q.toLowerCase();sessions=sessions.filter(s=>[s.notes,s.intention,s.scenarios,s.wentWell,s.toImprove,...s.instruments.flatMap(i=>[i.symbol,i.levels])].some(v=>v.toLowerCase().includes(needle)));}
 return {sessions:sessions.slice((page-1)*size,page*size),total:sessions.length,page,pageSize:size};
}
/** One session with its trades, for the detail view. */
export async function getSessionDetail(userId:string,id:string){
 const db=await supabaseServer(),{data,error}=await db.from('trading_session_records').select('*').eq('user_id',userId).eq('id',id).maybeSingle();
 check(error);if(!data)throw new HttpError(404,'Session not found.');
 const [instrumentRows,accountRows,trades]=await Promise.all([
  db.from('session_instruments').select('*').eq('user_id',userId).eq('session_id',id),
  db.from('session_account_records').select('*').eq('user_id',userId).eq('session_id',id),
  loadSessionTrades(db,userId,[id]),
 ]);
 check(instrumentRows.error);check(accountRows.error);
 const session=sessionDto(data as Record<string,unknown>,(instrumentRows.data||[]) as Record<string,unknown>[],(accountRows.data||[]) as Record<string,unknown>[]);
 // Performance and broken rules come from the journal; nothing is re-typed by the user.
 const {accounts,stages,withdrawals}=await loadAccountsAndGroups(db,userId),rules=normalizeRules(session.rules);
 const status=sessionStatus(trades,accounts,rules,riskBases(accounts,stages,session.localDate));
 const planBlocks=session.template?.plan??null,planAnswers=session.planAnswers??{};
 // Ticked plan items the journal can't check are asked at close ("Did you respect: …?").
 const confirm=planBlocks?itemsToConfirm(planBlocks,planAnswers):[];
 const newsItem=planBlocks?planBlocks.filter(b=>b.type==='checklist').flatMap(b=>planItems(b,planAnswers[b.id])).find(i=>i.on&&i.rule?.key==='newsBufferMin'):undefined;
 if(rules.newsBufferMin.enabled){try{const tz=await userTimezone(db,userId),day=session.localDate;
  const events=toLocal(await readEvents(`${addDays(day,-1)}T00:00:00Z`,`${addDays(day,2)}T00:00:00Z`),tz).filter(e=>e.date===day&&e.impact!=='low');
  for(const hit of newsWindowHits(trades,events,rules.newsBufferMin.value))status.violations.push({rule:'newsBuffer',detail:`${hit.event.time} ${hit.event.currency} ${hit.event.event}`});}
  catch{/* Without the calendar the news window can't be checked: ask instead. */if(newsItem)confirm.push(newsItem.text);}}
 if(planBlocks){
  const sessionAccounts=accounts.filter(a=>session.accounts.some(x=>x.accountId===a.id)),limits=dailyLossLimits(planBlocks,planAnswers),totals=totalLossRules(planBlocks,planAnswers);
  if(limits.length||totals.length){
   const all=await loadTrades(db,userId,accounts.map(a=>a.id)),day=session.localDate;
   const stageOn=(accountId:string)=>stageOnDay(stages,accountId,day);
   const riskBase=(a:TradingAccount)=>Number(stageOn(a.id)?.startingBalance??a.initialBalance);
   for(const hit of dailyLossHits(limits,sessionAccounts.map(a=>({accountId:a.id,name:a.name,currency:a.currency,riskBase:riskBase(a),
    todayNet:all.filter(t=>t.accountId===a.id&&t.pnl!==null&&t.date===day).reduce((total,t)=>total+Number(t.pnl),0)}))))
    status.violations.push({rule:'dailyMaxLoss',detail:`${hit.accountName}: ${hit.loss.toFixed(2)} ${hit.currency} / ${hit.limit.toFixed(2)}`});
   for(const item of totals){
    const account=accounts.find(a=>a.id===item.rule!.accountId),stage=account?stageOn(account.id):null;
    if(!account||!stage){confirm.push(item.text);continue;}
    const own=stages.filter(st=>st.accountId===account.id),upTo=all.filter(t=>t.accountId===account.id&&(t.date===null||t.date<=day));
    const ledger=stageLedger(stage,tradesByStage(upTo,own).get(stage.id)||[],withdrawals);
    if(ledger.loss.breached)status.violations.push({rule:'maxLossPct',detail:`${account.name}: ${ledger.loss.limit.toFixed(2)} ${account.currency}`});
   }
  }
 }
 const byId=new Map(accounts.map(a=>[a.id,a])),closed=trades.filter(t=>t.pnl!==null),units=buildUnits(trades,byId,'idea');
 const performance={trades:new Set(trades.map(t=>t.ideaId)).size,executions:trades.length,open:trades.length-closed.length,wins:units.filter(u=>u.outcome==='win').length,losses:units.filter(u=>u.outcome==='loss').length,
  netUsd:closed.reduce((s,t)=>s+Number(t.pnl),0),totalR:units.some(u=>u.r!==null)?units.reduce((s,u)=>s+(u.r??0),0):null};
 return {session,trades:trades.sort((a,b)=>chronological(a,b)),performance,violations:status.violations,confirm:[...new Set(confirm)]};
}
export async function updateSession(userId:string,id:string,raw:unknown){
 const data=sessionUpdateSchema.parse(raw),db=await supabaseServer();
 const payload={...data,...(data.instruments?{instruments:data.instruments.map(i=>({...i,symbol:i.symbol.toUpperCase()}))}:{})};
 const result=await db.rpc('update_trading_session',{p_id:id,p_data:payload as unknown as Json});
 if(result.error?.code==='22023')throw new HttpError(422,result.error.message);
 sessionError(result.error);return getSessionDetail(userId,id);
}
/**
 * Delete a session of one's own. Its trades stay in the journal (they only
 * lose the session link). An open session with trades must be closed first.
 */
export async function deleteSession(userId:string,id:string){
 const db=await supabaseServer(),current=await db.from('trading_sessions').select('id,ended_at,screenshot_path').eq('id',id).eq('user_id',userId).maybeSingle();
 check(current.error);if(!current.data)throw new HttpError(404,'Session not found.');
 if(!current.data.ended_at)return discardSession(userId,id);
 const removed=await db.from('trading_sessions').delete().eq('id',id).eq('user_id',userId).select('id');
 check(removed.error);if(!removed.data?.length)throw new HttpError(404,'Session not found.');
 return current.data.screenshot_path||'';
}
function templateDto(raw:Record<string,unknown>){return {id:String(raw.id),name:String(raw.name),preset:(raw.preset as string)??null,pre:(raw.pre_blocks??[]) as import('@/lib/session-templates').Block[],plan:(raw.plan_blocks??null) as import('@/lib/session-templates').Block[]|null,post:(raw.post_blocks??[]) as import('@/lib/session-templates').Block[],isDefault:Boolean(raw.is_default),usedCount:Number(raw.used_count??0),updatedAt:String(raw.updated_at)};}
export type SessionTemplate=ReturnType<typeof templateDto>;
export async function listTemplates(userId:string){
 const db=await supabaseServer(),{data,error}=await db.from('session_templates').select('*').eq('user_id',userId).order('is_default',{ascending:false}).order('updated_at',{ascending:false});
 check(error);return (data||[]).map(r=>templateDto(r as Record<string,unknown>));
}
/** The saved rules, used to build the default plan of a format that has none yet. */
export async function savedPlanRules(userId:string){
 const db=await supabaseServer(),{data,error}=await db.from('trading_plans').select('rules').eq('user_id',userId).maybeSingle();
 check(error);return normalizeRules(data?.rules);
}
/** Create or update a template. Making it the default clears the previous default. */
export async function saveTemplate(userId:string,raw:unknown,id?:string){
 const data=templateSchema.parse(raw),db=await supabaseServer();
 const count=await db.from('session_templates').select('id',{count:'exact',head:true}).eq('user_id',userId);check(count.error);
 if(!id&&(count.count??0)>=20)throw new HttpError(422,'You can keep up to 20 templates.');
 const makeDefault=data.isDefault===true||(!id&&(count.count??0)===0);
 if(makeDefault){const r=await db.from('session_templates').update({is_default:false}).eq('user_id',userId).eq('is_default',true).neq('id',id??'00000000-0000-0000-0000-000000000000');check(r.error);}
 const row={name:data.name,preset:data.preset??null,pre_blocks:data.pre as unknown as Json,post_blocks:data.post as unknown as Json,...(data.plan?{plan_blocks:data.plan as unknown as Json}:{}),updated_at:new Date().toISOString(),...(makeDefault?{is_default:true}:data.isDefault===false?{is_default:false}:{})};
 const result=id?await db.from('session_templates').update(row).eq('id',id).eq('user_id',userId).select('*').maybeSingle():await db.from('session_templates').insert({...row,user_id:userId}).select('*').single();
 check(result.error);if(!result.data)throw new HttpError(404,'Template not found.');
 return templateDto(result.data as Record<string,unknown>);
}
export async function deleteTemplate(userId:string,id:string){
 const db=await supabaseServer(),{data,error}=await db.from('session_templates').delete().eq('id',id).eq('user_id',userId).select('is_default');
 check(error);if(!data?.length)throw new HttpError(404,'Template not found.');
 // Keep a default when one is deleted. Sessions keep their own snapshot.
 if(data[0].is_default){const next=await db.from('session_templates').select('id').eq('user_id',userId).order('updated_at',{ascending:false}).limit(1).maybeSingle();if(next.data)await db.from('session_templates').update({is_default:true}).eq('id',next.data.id).eq('user_id',userId);}
}
/** Pre-market being filled in, saved as the user types. */
export async function getDraft(userId:string){
 const db=await supabaseServer(),{data,error}=await db.from('session_drafts').select('*').eq('user_id',userId).maybeSingle();
 check(error);return data?{templateId:data.template_id,data:data.data as Record<string,unknown>,updatedAt:data.updated_at}:null;
}
export async function saveDraft(userId:string,raw:unknown){
 const {templateId,data}=z.object({templateId:z.uuid().nullable().optional(),data:z.record(z.string(),z.unknown()).refine(v=>JSON.stringify(v).length<=50000,'The draft is too long.')}).parse(raw);
 if(data.preAnswers!==undefined)answersSchema.parse(data.preAnswers);
 const db=await supabaseServer(),updatedAt=new Date().toISOString();
 const r=await db.from('session_drafts').upsert({user_id:userId,template_id:templateId??null,data:data as unknown as Json,updated_at:updatedAt});check(r.error);
 return {updatedAt};
}
export async function deleteDraft(userId:string){const db=await supabaseServer(),r=await db.from('session_drafts').delete().eq('user_id',userId);check(r.error);}
/** The lesson written at the end of the last reviewed session, shown in the next pre-market. */
export async function lastLesson(userId:string){
 const db=await supabaseServer(),{data,error}=await db.from('trading_session_records').select('lesson,local_date').eq('user_id',userId).neq('lesson','').order('local_date',{ascending:false}).order('started_at',{ascending:false}).limit(1).maybeSingle();
 check(error);return data?{lesson:String(data.lesson),date:String(data.local_date)}:null;
}
export async function saveTradingPlan(userId:string,raw:unknown){
 const body=raw as {rules?:unknown;intention?:unknown},rules=sessionRulesSchema.parse(body?.rules),intention=z.string().trim().max(300).default('').parse(body?.intention);
 const db=await supabaseServer(),result=await db.from('trading_plans').upsert({user_id:userId,rules:rules as unknown as Json,intention,updated_at:new Date().toISOString()});
 check(result.error);return {rules,intention};
}
export async function saveInstrumentSpec(userId:string,raw:unknown){
 const data=instrumentSpecSchema.parse(raw),symbol=normalizeSymbol(data.symbol);
 if(!symbol)throw new HttpError(422,'Enter an instrument.');
 const db=await supabaseServer(),result=await db.from('instrument_specs').upsert({user_id:userId,symbol,point_value:data.pointValue,lot_step:data.lotStep,updated_at:new Date().toISOString()});
 check(result.error);return {symbol,pointValue:data.pointValue,lotStep:data.lotStep};
}
const NOTIFICATION_KINDS:NotificationKind[]=['journal','weekly_recap','premarket','news','risk','friend_request','friend_activity','platform','community_comment','community_reply','community_useful','community_moderation'];
const DEFAULT_TIMES:Partial<Record<NotificationKind,string>>={weekly_recap:'16:00',premarket:'06:30'};
const TAB_TYPES:Record<string,NotificationType[]>={friends:['friend_request','friend_activity'],reminders:['reminder','news_alert','risk_alert'],platform:['platform'],community:['community']};
export async function listNotifications(userId:string,params:URLSearchParams){
 const db=await supabaseServer(),tab=params.get('tab')||'all',limit=Math.min(50,Math.max(1,Number(params.get('limit'))||30));
 let query=db.from('notifications').select('*').eq('user_id',userId).order('created_at',{ascending:false}).limit(limit);
 if(TAB_TYPES[tab])query=query.in('type',TAB_TYPES[tab]);
 const [items,unread]=await Promise.all([query,db.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',userId).is('read_at',null)]);
 check(items.error);check(unread.error);
 return {items:(items.data||[]).map((n):AppNotification=>({id:n.id,type:n.type as NotificationType,payload:(n.payload||{}) as Record<string,unknown>,link:n.link,readAt:n.read_at,createdAt:n.created_at})),unread:unread.count||0};
}
export async function unreadNotifications(userId:string){
 const db=await supabaseServer(),{count,error}=await db.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',userId).is('read_at',null);
 check(error);return {unread:count||0};
}
export async function markNotificationsRead(userId:string,raw:unknown){
 const {ids}=z.object({ids:z.array(z.uuid()).max(100).nullable().default(null)}).parse(raw??{}),db=await supabaseServer();
 const result=await db.rpc('mark_notifications_read',ids?{p_ids:ids}:{});check(result.error);return {updated:result.data};
}
export async function removeNotification(userId:string,id:string){
 const db=await supabaseServer(),{error}=await db.from('notifications').delete().eq('id',id).eq('user_id',userId);check(error);
}
export async function getNotificationPreferences(userId:string):Promise<NotificationPreference[]>{
 const db=await supabaseServer(),{data,error}=await db.from('notification_preferences').select('*').eq('user_id',userId);check(error);
 return NOTIFICATION_KINDS.map(kind=>{const row=(data||[]).find(r=>r.kind===kind);
  return {kind,enabled:row?row.enabled:kind!=='friend_activity',time:row?.time??DEFAULT_TIMES[kind]??null,channels:(row?.channels||['in_app']) as NotificationPreference['channels']};});
}
export async function saveNotificationPreferences(userId:string,raw:unknown){
 const items=z.array(z.object({kind:z.enum(NOTIFICATION_KINDS as [NotificationKind,...NotificationKind[]]),enabled:z.boolean(),
  time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().default(null),channels:z.array(z.enum(['in_app','email','browser_push'])).max(3).default(['in_app'])})).max(20).parse(raw);
 const db=await supabaseServer(),now=new Date().toISOString();
 const result=await db.from('notification_preferences').upsert(items.map(i=>({user_id:userId,kind:i.kind,enabled:i.enabled,time:i.time,channels:i.channels.includes('in_app')?i.channels:['in_app',...i.channels],updated_at:now})));
 check(result.error);return getNotificationPreferences(userId);
}
/**
 * After trades change: alert once per stage when 70% (and 90%) of the max
 * loss is used, and once per day when 70% of the daily limit is used.
 */
export async function checkRiskAlerts(userId:string,accountIds:string[],today?:string|null){
 if(!accountIds.length)return;
 const db=await supabaseServer(),day=validDay(today),{accounts,stages,withdrawals}=await loadAccountsAndGroups(db,userId);
 const trades=await loadTrades(db,userId,accountIds);
 for(const account of accounts.filter(a=>accountIds.includes(a.id))){
  const own=stages.filter(st=>st.accountId===account.id),active=own.find(st=>st.endedAt===null);
  if(!active||active.stage==='breached')continue;
  const ledger=stageLedger(active,tradesByStage(trades.filter(t=>t.accountId===account.id),own).get(active.id)!,withdrawals,day);
  const alerts:{level:string;payload:Record<string,unknown>}[]=[];
  for(const level of [90,70])if(ledger.loss.usedPct>=level){alerts.push({level:`${active.id}:max:${level}`,payload:{accountId:account.id,accountName:account.name,limit:'max',usedPct:Math.round(ledger.loss.usedPct),room:ledger.loss.room.toFixed(2)}});break;}
  if(ledger.daily&&ledger.daily.limit>0){const used=Math.max(0,-ledger.daily.todayNet)/ledger.daily.limit*100;
   if(used>=70)alerts.push({level:`${active.id}:daily:${day}`,payload:{accountId:account.id,accountName:account.name,limit:'daily',usedPct:Math.round(used),room:Math.max(0,ledger.daily.room).toFixed(2)}});}
  for(const alert of alerts){const result=await db.rpc('create_own_risk_alert',{p_payload:alert.payload as unknown as Json,p_dedupe:alert.level});if(result.error)console.error('Risk alert failed:',result.error.code);}
 }
}
function friendError(error:{code:string;message:string}|null){
 if(error)check(error.message?.startsWith('COMMUNITY_')?error:null);
 if(error?.code==='P0002')throw new HttpError(404,error.message);
 if(error?.code==='22023')throw new HttpError(422,error.message);
 if(error?.code==='23505')throw new HttpError(409,error.message);
 if(error?.code==='54000')throw new HttpError(429,error.message);
 if(error?.code==='42501')throw new HttpError(403,error.message);
 check(error);
}
async function rpc<T>(name:string,args:Record<string,unknown>={}):Promise<T>{
 const db=await supabaseServer(),result=await (db.rpc as unknown as (n:string,a:Record<string,unknown>)=>Promise<{data:unknown;error:{code:string;message:string}|null}>)(name,args);
 friendError(result.error);return result.data as T;
}
export const friendsOverview=()=>rpc<Record<string,unknown>>('friends_overview');
export async function pendingFriendRequests(){try{return await rpc<number>('pending_friend_requests');}catch{return 0;}}
/** Accepts "@user", "user", an invite code or a full invite link. */
export async function sendFriendRequest(raw:unknown){
 let handle=z.object({handle:z.string().trim().min(1).max(300)}).parse(raw).handle;
 try{const url=new URL(handle);handle=url.searchParams.get('invite')||handle;}catch{/* Not a link. */}
 return {id:await rpc<string>('send_friend_request',{p_handle:handle.slice(0,60)})};
}
export async function respondFriend(id:string,raw:unknown){
 const {action}=z.object({action:z.enum(['accept','decline','cancel','remove','block'])}).parse(raw);
 return {action:await rpc<string>('respond_friend',{p_id:id,p_action:action})};
}
export async function setFriendPermissions(friendId:string,raw:unknown){
 const data=z.object({journal:z.boolean(),statistics:z.boolean(),accounts:z.boolean(),calendar:z.boolean(),premarkets:z.boolean(),showAmounts:z.boolean(),overview:z.boolean(),monteCarlo:z.boolean(),sessions:z.boolean()}).partial().parse(raw);
 await rpc('set_friend_permissions',{p_friend:friendId,p_data:data});return {ok:true};
}
export async function setUsername(raw:unknown){return {username:await rpc<string>('set_username',{p_username:z.object({username:z.string().max(40)}).parse(raw).username})};}
export async function friendFeed(params:URLSearchParams){
 const kind=['premarket','trade','recap'].includes(params.get('kind')||'')?params.get('kind'):null,before=params.get('before');
 return {posts:await rpc<unknown[]>('friend_feed',{p_kind:kind,p_before:before&&!Number.isNaN(Date.parse(before))?before:null,p_limit:20})};
}
export async function reactToPost(postId:string,raw:unknown){
 const {action,body}=z.object({action:z.enum(['like','unlike','save','unsave','comment']),body:z.string().max(1000).optional()}).parse(raw);
 await rpc('react_to_post',{p_post:postId,p_action:action,p_body:body??null});return {ok:true};
}
export async function deletePost(postId:string){await rpc('delete_post',{p_post:postId});}
export async function deleteComment(commentId:string){await rpc('delete_comment',{p_comment:commentId});}
export async function shareToFeed(raw:unknown){
 const data=z.discriminatedUnion('type',[z.object({type:z.literal('trade'),ideaId:z.uuid()}),z.object({type:z.literal('recap'),weekStart:z.iso.date(),note:z.string().max(600).default('')})]).parse(raw);
 return {postId:data.type==='trade'?await rpc<string>('share_trade_idea',{p_idea:data.ideaId}):await rpc<string>('share_weekly_recap',{p_week_start:data.weekStart,p_note:data.note})};
}
export async function friendProfile(friendId:string,month?:string|null){
 return rpc<Record<string,unknown>>('friend_profile',{p_friend:friendId,p_month:month&&/^\d{4}-\d{2}(-\d{2})?$/.test(month)?(month.length===7?`${month}-01`:month):null});
}
export const FRIEND_MODULES=['overview','journal','statistics','calendar','monte_carlo','sessions'] as const;
export type FriendModule=typeof FRIEND_MODULES[number];
/** Read-only data of one module of a friend; the database checks friendship and permission. */
export async function friendDataset(friendId:string,module:string){
 return rpc<Record<string,unknown>>('friend_dataset',{p_friend:friendId,p_module:z.enum(FRIEND_MODULES).parse(module)});
}
export async function requestFriendAccess(friendId:string,raw:unknown){
 const {modules,message}=z.object({modules:z.array(z.enum(FRIEND_MODULES)).min(1).max(6),message:z.string().trim().max(300).default('')}).parse(raw);
 return {id:await rpc<string>('request_friend_access',{p_owner:friendId,p_modules:modules,p_message:message})};
}
export async function respondAccessRequest(id:string,raw:unknown){
 const {action,modules}=z.object({action:z.enum(['approve','decline','cancel']),modules:z.array(z.enum(FRIEND_MODULES)).min(1).max(6).optional()}).parse(raw);
 return {action:await rpc<string>('respond_access_request',{p_id:id,p_action:action,p_modules:modules??null})};
}
/** Storage path of a friend's trade image, or null when not allowed. */
export const friendEvidencePath=(friendId:string,tradeId:string,slot:number)=>rpc<string|null>('friend_evidence_path',{p_friend:friendId,p_trade:tradeId,p_slot:slot});
export const friendSessionScreenshotPath=(friendId:string,sessionId:string)=>rpc<string|null>('friend_session_screenshot_path',{p_friend:friendId,p_session:sessionId});
export async function setInstrumentFavorite(userId:string,raw:unknown){
 const {instrumentId,favorite}=z.object({instrumentId:z.string().regex(/^[a-z0-9]{1,12}$/),favorite:z.boolean()}).parse(raw),db=await supabaseServer();
 const result=favorite?await db.from('instrument_favorites').upsert({user_id:userId,instrument_id:instrumentId}):await db.from('instrument_favorites').delete().eq('user_id',userId).eq('instrument_id',instrumentId);
 if(result.error?.code==='23503')throw new HttpError(404,'Instrument not found.');
 check(result.error);
 const list=await db.from('instrument_favorites').select('instrument_id').eq('user_id',userId);check(list.error);
 return {favorites:(list.data||[]).map(f=>f.instrument_id)};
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
 if((raw as {identityOnly?:unknown})?.identityOnly===true){
  // Accounts with stage history: type and rules belong to the stages.
  const db=await supabaseServer(),{stages}=await loadAccountsAndGroups(db,userId);
  if(stages.filter(st=>st.accountId===id).length<2)throw new HttpError(422,'Use the full account form for this account.');
  const {color,defaultRiskPercent,...identity}=accountIdentitySchema.extend({color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),defaultRiskPercent:z.preprocess(v=>v===''?null:v,z.string().regex(/^\d+(\.\d{1,8})?$/).refine(v=>Number(v)>0&&Number(v)<=1).nullable()).optional()}).parse(raw);
  const result=await db.rpc('save_trading_account',{p_data:{...identity,accountType:'demo',currentPhase:null,rules:[]} as unknown as Json,p_id:id});
  check(result.error);await savePresentation(db,userId,id,{color,defaultRiskPercent});return ownedAccount(userId,id);
 }
 const {color,defaultRiskPercent,...data}=accountSchema.parse(raw),db=await supabaseServer();
 const result=await db.rpc('save_trading_account',{p_data:data as unknown as Json,p_id:id});
 check(result.error);await savePresentation(db,userId,id,{color,defaultRiskPercent});return ownedAccount(userId,result.data!);
}
export async function removeAccount(userId:string,id:string){
 const db=await supabaseServer();const paths:string[]=[];
 for(let offset=0;;offset+=500){const r=await db.from('trades').select('evidencePath,additionalEvidencePaths').eq('accountId',id).eq('user_id',userId).range(offset,offset+499);check(r.error);paths.push(...(r.data||[]).flatMap(allEvidencePaths));if((r.data?.length||0)<500)break;}
 const {data,error}=await db.from('trading_accounts').delete().eq('id',id).eq('user_id',userId).select('id');
 check(error);if(!data?.length)throw new HttpError(404,'Trading account not found.');
 await removeEvidenceFiles(paths);
}
async function scopeFor(db:Db,userId:string,params:URLSearchParams){
 const {accounts,groups,stages}=await loadAccountsAndGroups(db,userId);
 const requested=params.get('scope')||params.get('accountId');
 if(!requested)throw new HttpError(422,'Choose an account scope.');
 // A single requested account that is not the user's is a 404, never a silent fallback.
 if(!requested.includes(':')&&requested!=='all'&&requested!=='funded'&&!accounts.some(a=>a.id===requested))throw new HttpError(404,'Trading account not found.');
 const scope=resolveScope(requested,accounts,groups);
 return {scope,accounts:accounts.filter(a=>scope.accountIds.includes(a.id)),stages};
}
/**
 * Journal list for a scope. Rows are filtered in SQL (search, dates), then
 * grouped into ideas or executions, outcome-filtered with each account's
 * own band, sorted and paginated.
 */
export async function listTrades(userId:string,params:URLSearchParams){
 const db=await supabaseServer(),{scope:fullScope,accounts:scopeAccounts}=await scopeFor(db,userId,params);
 // Journal "Cuenta" filter: one account inside the current scope.
 const onlyAccount=params.get('account');
 const accounts=onlyAccount&&scopeAccounts.some(a=>a.id===onlyAccount)?scopeAccounts.filter(a=>a.id===onlyAccount):scopeAccounts;
 const scope={...fullScope,accountIds:accounts.map(a=>a.id)};
 const byId=new Map(accounts.map(a=>[a.id,a])),countBy:CountBy=params.get('countBy')==='idea'?'idea':'execution';
 const page=Math.min(100000,Math.max(1,Math.floor(Number(params.get('page'))||1))),exporting=params.get('export')==='1',reporting=params.get('report')==='1';
 const search=(params.get('search')||'').slice(0,200).replace(/[\\%_]/g,'\\$&').replace(/"/g,'\\"');
 const sort=['sequence','date','pnl','symbol'].includes(params.get('sort')||'')?params.get('sort')!:'sequence';
 const ascending=params.get('direction')==='asc',outcome=params.get('outcome'),from=params.get('from'),to=params.get('to');
 // risk=estimated (uses the account default) or risk=missing (no R at all): the Overview's "Fix" links.
 const riskFilter=['estimated','missing','unrecorded'].includes(params.get('risk')||'')?params.get('risk'):null;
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
 await withPointValues(db,userId,rows);
 const groups=new Map<string,Trade[]>();
 const keep=(t:Trade)=>{if(!riskFilter)return true;if(t.pnl===null)return false;const source=rSource(t,byId.get(t.accountId)!);return riskFilter==='missing'?source==='none':riskFilter==='estimated'?source==='default':source!=='trade';};
 for(const t of rows.filter(keep)){const key=countBy==='idea'?t.ideaId:t.id;const list=groups.get(key)||[];list.push(t);groups.set(key,list);}
 const units=[...groups.values()].map(executions=>{
  executions.sort((a,b)=>accounts.findIndex(x=>x.id===a.accountId)-accounts.findIndex(x=>x.id===b.accountId));
  const closed=executions.filter(t=>t.pnl!==null);
  const result=closed.length?(countBy==='idea'&&executions.length>1?ideaOutcome(executions,byId):classify(closed[0].pnl,byId.get(closed[0].accountId)!.breakEvenBand)):'open';
  return {executions,closed,result,pnl:closed.length?closed.reduce((total,t)=>total+Number(t.pnl),0):null,first:[...executions].sort(chronological)[0]};
 });
 // Options for the instrument and setup filters: everything in scope, before filtering.
 const options={symbols:[...new Set(units.map(u=>u.first.symbol).filter(Boolean))].sort(),setups:[...new Set(units.map(u=>u.first.strategy.trim()).filter(Boolean))].sort((x,y)=>x.localeCompare(y))};
 const symbolFilter=params.get('symbol'),sideFilter=params.get('side'),setupFilter=params.get('setup');
 const shown=units.filter(unit=>(!outcome||outcome==='all'||unit.result===outcome)
  &&(!symbolFilter||unit.first.symbol===symbolFilter)&&(!sideFilter||unit.first.direction===sideFilter)&&(!setupFilter||unit.first.strategy.trim()===setupFilter));
 // Summary of everything the filters keep (not just this page). A trade shared by several accounts counts once
 // when counting by trade; its R is the average of its accounts' R (analytics/r-multiple).
 const closedUnits=shown.filter(u=>u.result!=='open'),wins=closedUnits.filter(u=>u.result==='win').length,losses=closedUnits.filter(u=>u.result==='loss').length;
 const unitR=(u:typeof shown[number])=>{const rs=u.closed.flatMap(t=>{const r=executionR(t,byId.get(t.accountId)!);return r===null?[]:[r];});return rs.length?rs.reduce((x,y)=>x+y,0)/rs.length:null;};
 const rs=closedUnits.map(unitR).filter((r):r is number=>r!==null);
 const summary={closed:closedUnits.length,wins,losses,winRate:wins+losses?wins/(wins+losses):null,net:closedUnits.reduce((n,u)=>n+(u.pnl??0),0),totalR:rs.length?rs.reduce((x,y)=>x+y,0):null};
 units.length=0;units.push(...shown);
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
 return {trades:pageUnits.flatMap(u=>u.executions),groups:pageUnits.map(u=>u.executions.map(t=>t.id)),total,page,pageSize:exporting?50000:20,countBy,scope,summary,options};
}
/** Import provenance of one of the user's trades: the import that created it (RLS and user_id keep it to the owner). */
export async function tradeProvenance(userId:string,tradeId:string){
 if(!/^[0-9a-f-]{36}$/i.test(tradeId))return null;
 const db=await supabaseServer();
 const row=await db.from('import_rows').select('job_id').eq('user_id',userId).eq('trade_id',tradeId).limit(1).maybeSingle();check(row.error);
 if(!row.data)return null;
 const job=await db.from('import_jobs').select('file_name,imported_at,status').eq('user_id',userId).eq('id',row.data.job_id).maybeSingle();check(job.error);
 return job.data&&job.data.imported_at?{fileName:String(job.data.file_name),importedAt:String(job.data.imported_at)}:null;
}
async function userTimezone(db:Db,userId:string){
 const {data}=await db.from('preferences').select('timezone').eq('user_id',userId).maybeSingle();
 return validTimeZone(data?.timezone)?data!.timezone:'UTC';
}
/**
 * The economic calendar for one week in the user's timezone, the user's
 * instruments and currencies, the next high-impact event and how the user
 * has traded on news days over the last 90 days.
 */
export async function getAgenda(userId:string,params:URLSearchParams){
 const db=await supabaseServer(),requestedTz=params.get('tz'),tz=validTimeZone(requestedTz)?requestedTz:await userTimezone(db,userId);
 const now=new Date(),today=localParts(now.toISOString(),tz).date,requested=params.get('week');
 const week=weekStart(requested&&/^\d{4}-\d{2}-\d{2}$/.test(requested)?requested:today),end=addDays(week,7);
 const historyFrom=addDays(today,-90);
 const currentWeek=week===weekStart(today);
 const [weekFetch,historyFetch]=await Promise.all([ensureCalendar(addDays(week,-1),addDays(week,8),currentWeek?10:360),ensureCalendar(addDays(historyFrom,-1),addDays(today,1),24*60)]);
 const [weekEvents,historyEvents,{accounts},instruments,recentTrades,open]=await Promise.all([
  readEvents(`${addDays(week,-1)}T00:00:00Z`,`${addDays(end,1)}T00:00:00Z`).catch(()=>[]),
  readEvents(`${addDays(historyFrom,-1)}T00:00:00Z`,`${addDays(today,1)}T00:00:00Z`).catch(()=>[]),
  loadAccountsAndGroups(db,userId),
  db.from('saved_instruments').select('name').eq('user_id',userId),
  db.from('trades').select('symbol').eq('user_id',userId).gte('date',historyFrom).limit(2000),
  db.from('trading_session_records').select('id').eq('user_id',userId).is('ended_at',null).maybeSingle(),
 ]);
 check(instruments.error);check(recentTrades.error);check(open.error);
 const sessionSymbols=open.data?.id?((await db.from('session_instruments').select('symbol').eq('user_id',userId).eq('session_id',open.data.id)).data||[]).map(r=>r.symbol):[];
 const myInstruments=[...new Set([...(instruments.data||[]).map(i=>normalizeSymbol(i.name)),...(recentTrades.data||[]).map(t=>normalizeSymbol(t.symbol)),...sessionSymbols.map(normalizeSymbol)].filter(Boolean))].sort();
 const myCurrencies=currenciesFor(myInstruments);
 const events=toLocal(weekEvents,tz).filter(e=>e.date>=week&&e.date<end);
 const lifetime=await loadTrades(db,userId,accounts.map(a=>a.id));
 const units=buildUnits(lifetime.filter(t=>t.date&&t.date>=historyFrom),new Map(accounts.map(a=>[a.id,a])),'idea').map(u=>({date:u.date,r:u.r,usd:u.usd}));
 const status=weekFetch.status==='unavailable'&&!events.length?'unavailable':weekFetch.status;
 return {
  week,timezone:tz,today,events,currencies:[...new Set(events.map(e=>e.currency).filter(Boolean))].sort(),myInstruments,myCurrencies,
  next:nextHighImpact(toLocal(weekEvents,tz),myCurrencies,now.toISOString()),
  history:{from:historyFrom,available:historyFetch.status!=='unavailable',...newsHistory(units,toLocal(historyEvents,tz),myCurrencies,historyFrom)},
  status,fetchedAt:weekFetch.fetchedAt,
 };
}
/** Closed units for "¿Qué te funciona?" in the scope and period; grouping happens on the client. */
export async function listInsightUnits(userId:string,params:URLSearchParams){
 const db=await supabaseServer(),{accounts,stages}=await scopeFor(db,userId,params);
 const countBy:CountBy=params.get('countBy')==='execution'?'execution':'idea',period:Period=isPeriod(params.get('period'))?params.get('period') as Period:'all';
 const bounds=periodBounds(period,validDay(params.get('today'))),lifetime=await loadTrades(db,userId,accounts.map(a=>a.id));
 // A selected phase applies to one account, exactly as in the workspace.
 const trades=(accounts.length===1?inStage(lifetime,stages.filter(s=>s.accountId===accounts[0].id),params.get('stage')):lifetime).filter(t=>inPeriod(t,bounds));
 return {units:buildUnits(trades,new Map(accounts.map(a=>[a.id,a])),countBy).map(toInsightUnit),countBy,accounts:accounts.length,period};
}
/** The most recent month with a dated trade in the scope (the calendar opens there), or null. */
export async function latestTradeMonth(userId:string,params:URLSearchParams){
 const db=await supabaseServer(),{scope}=await scopeFor(db,userId,params);
 if(!scope.accountIds.length)return null;
 const {data,error}=await db.from('trade_records').select('date').eq('user_id',userId).in('accountId',scope.accountIds).not('date','is',null).order('date',{ascending:false}).limit(1).maybeSingle();check(error);
 return data?.date?String(data.date).slice(0,7):null;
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
/** Delete evidence files no remaining trade references (executions of one trade share images). */
export async function removeEvidenceFiles(paths:string[]){
 const unique=[...new Set(paths.filter(Boolean))];if(!unique.length)return;
 const db=await supabaseServer(),free=await db.rpc('unreferenced_evidence_paths',{p_paths:unique});
 if(free.error){console.error('Evidence reference check failed:',free.error.code);return;}
 const removable=(free.data||[]) as string[];
 for(let offset=0;offset<removable.length;offset+=100){const {error}=await db.storage.from(EVIDENCE_BUCKET).remove(removable.slice(offset,offset+100));if(error)console.error('Evidence cleanup failed:',error.message);}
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
export interface PreferencePatch {timezoneAuto?:boolean;theme?:'light'|'dark'|'system';accountId?:string|null;scope?:string|null;countBy?:CountBy;units?:Units;timezone?:string;guide?:Partial<Omit<GuideState,'nav'>>&{nav?:Partial<NavState>}}
/** What the user guide remembers per account: welcome seen, tours finished or skipped, tips on/off. */
/** `full`: the 12-step tour, finished or skipped (with the step reached and the tour version). */
export interface FullTourState {status:'completed'|'skipped';lastStep:number;version:number}
/** overviewHidden: "¿Qué incluye TradeData?" hidden (true), shown again from Help (false), or not decided (null: shown while it applies). */
/** The menu: descriptions on/off (null = not chosen yet: on for the first 14 days), icon rail, folded sections. */
export interface NavState {descriptions:boolean|null;rail:boolean;closed:string[]}
/** Journal filters the user left set (redesign step 4), restored on their next visit. */
export interface JournalFilters {outcome?:string;symbol?:string;side?:string;setup?:string;from?:string;to?:string;account?:string}
export interface GuideState {welcomeSeen:boolean;tours:Record<string,'done'|'skipped'>;tips:boolean;checklistHidden:boolean;full:FullTourState|null;nav:NavState;overviewHidden:boolean|null;journalFilters:JournalFilters;statsTab:StatsTab|null;settingsTab:SettingsTab|null}
export type StatsTab='summary'|'instrument'|'time'|'setup'|'risk';
export const SETTINGS_TABS=['profile','accounts','alerts','appearance','data','help'] as const;type SettingsTab=typeof SETTINGS_TABS[number];
const STATS_TABS:StatsTab[]=['summary','instrument','time','setup','risk'];
export const defaultGuide=():GuideState=>({welcomeSeen:false,tours:{},tips:true,checklistHidden:false,full:null,nav:{descriptions:null,rail:false,closed:[]},overviewHidden:null,journalFilters:{},statsTab:null,settingsTab:null});
const NAV_SECTIONS=new Set(['trading','tools','community','account']);
function journalFiltersDto(raw:unknown):JournalFilters{const f=(raw&&typeof raw==='object'?raw:{}) as Record<string,unknown>;const out:JournalFilters={};
 for(const k of ['outcome','symbol','side','setup','from','to','account'] as const){const v=f[k];if(typeof v==='string'&&v&&v.length<=80)out[k]=v;}return out;}
function navDto(raw:unknown):NavState{const n=(raw&&typeof raw==='object'?raw:{}) as Partial<NavState>;return {descriptions:typeof n.descriptions==='boolean'?n.descriptions:null,rail:n.rail===true,closed:Array.isArray(n.closed)?[...new Set(n.closed.filter(x=>typeof x==='string'&&NAV_SECTIONS.has(x)))]:[]};}
function guideDto(raw:unknown):GuideState{const g=(raw&&typeof raw==='object'?raw:{}) as Partial<GuideState>;const tours=g.tours&&typeof g.tours==='object'?Object.fromEntries(Object.entries(g.tours).filter(([k,v])=>/^[a-z_-]{1,30}$/.test(k)&&(v==='done'||v==='skipped'))):{};const f=g.full as Partial<FullTourState>|null|undefined;
 const full=f&&(f.status==='completed'||f.status==='skipped')&&Number.isInteger(f.lastStep)&&Number.isInteger(f.version)?{status:f.status,lastStep:Number(f.lastStep),version:Number(f.version)}:null;
 return {welcomeSeen:g.welcomeSeen===true,tours,tips:g.tips!==false,checklistHidden:g.checklistHidden===true,full,nav:navDto(g.nav),overviewHidden:typeof g.overviewHidden==='boolean'?g.overviewHidden:null,journalFilters:journalFiltersDto(g.journalFilters),statsTab:STATS_TABS.includes(g.statsTab as StatsTab)?g.statsTab as StatsTab:null,settingsTab:SETTINGS_TABS.includes(g.settingsTab as SettingsTab)?g.settingsTab as SettingsTab:null};}
/** Facts for the "Getting started" checklist. */
async function guideProgress(db:Db,userId:string){
 const [templates,closed,trades]=await Promise.all([
  db.from('session_templates').select('id',{count:'exact',head:true}).eq('user_id',userId),
  db.from('trading_sessions').select('id',{count:'exact',head:true}).eq('user_id',userId).not('ended_at','is',null),
  // Saved trades only (an import's rows count once they are imported), for "¿Qué incluye TradeData?".
  db.from('trades').select('id',{count:'exact',head:true}).eq('user_id',userId),
 ]);
 return {templates:templates.count??0,closedSessions:closed.count??0,trades:trades.count??0};
}
function firmTemplateDto(raw:Record<string,unknown>):FirmTemplate{const t=raw as Record<string,never>&{id:string;firm:string;program:string;note:string;source_name?:string;source_urls?:string[];verified_on?:string|null;unverified?:string[];rules_note?:string};
 return {id:t.id,firm:t.firm,program:t.program,note:t.note,phases:t.phases as FirmTemplate['phases'],funded:t.funded as FirmTemplate['funded'],sourceName:t.source_name??'',sourceUrls:t.source_urls??[],verifiedOn:t.verified_on??null,unverified:t.unverified??[],rulesNote:t.rules_note??''};}
/**
 * Simulador de fondeo (spec 3.2): the realized R of one account's closed trades (numbers only, no trade
 * details), the firm templates, and the active phase's rules for prefilling. Ownership checked first.
 */
export async function simulatorSample(userId:string,accountId:string|null){
 const db=await supabaseServer();
 if(!accountId){const templatesResult=await db.from('firm_templates').select('*').order('sort_order');check(templatesResult.error);
  return {accountId:null,currency:'USD',r:[] as number[],closed:0,withoutR:0,templates:(templatesResult.data||[]).map(t=>firmTemplateDto(t as Record<string,unknown>)),stage:null};}
 const account=await ownedAccount(userId,accountId);
 const [trades,templatesResult,stageResult]=await Promise.all([
  loadTrades(db,userId,[account.id]),
  db.from('firm_templates').select('*').order('sort_order'),
  db.from('account_stage_records').select('*').eq('user_id',userId).eq('account_id',account.id).is('ended_at',null).maybeSingle(),
 ]);
 check(templatesResult.error);check(stageResult.error);
 const sample=rSample(trades,account),stage=stageResult.data?stageDto(stageResult.data as Record<string,unknown>):null;
 return {accountId:account.id,currency:account.currency,initialBalance:account.initialBalance,defaultRiskPercent:account.defaultRiskPercent??null,
  r:sample.values,closed:sample.closed,withoutR:sample.withoutR,templates:(templatesResult.data||[]).map(t=>firmTemplateDto(t as Record<string,unknown>)),
  stage:stage&&stage.stage!=='breached'?{stage:stage.stage,templateId:stage.templateId,profitTargetPct:stage.profitTargetPct,maxLossPct:stage.maxLossPct,dailyLossPct:stage.dailyLossPct,drawdownType:stage.drawdownType,minTradingDays:stage.minTradingDays??null,profitSplitPct:stage.profitSplitPct}:null};
}
/** Perfil (spec 2.2.1): name, username and picture of the signed-in user only. */
async function profileDto(db:Db,userId:string){
 const {data,error}=await db.from('profiles').select('name,username,avatar_data,created_at' as 'name').eq('id',userId).maybeSingle();check(error);
 const row=(data||{}) as {name?:string|null;username?:string|null;avatar_data?:string|null;created_at?:string|null};
 return {name:row.name??'',username:row.username??null,avatar:row.avatar_data??null,createdAt:row.created_at??null};
}
const AVATAR=/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export async function saveProfile(userId:string,raw:unknown){
 const data=z.object({name:z.string().trim().min(1,'Write your name.').max(80).optional(),avatar:z.string().max(70000).regex(AVATAR,'Use a JPG, PNG or WebP picture.').nullable().optional()}).strict().parse(raw);
 const db=await supabaseServer(),update:Record<string,unknown>={};
 if(data.name!==undefined)update.name=data.name;
 if(data.avatar!==undefined)update.avatar_data=data.avatar;
 if(Object.keys(update).length){const r=await db.from('profiles').update(update as never).eq('id',userId).select('id');check(r.error);if(!r.data?.length)throw new HttpError(404,'Profile not found.');}
 // The name in the menu comes from the sign-in record; keep both the same.
 if(data.name!==undefined){const u=await db.auth.updateUser({data:{name:data.name}});if(u.error)throw new HttpError(502,'We could not update your name. Try again.');}
 return profileDto(db,userId);
}
/** Archive or restore a trading account (spec 2.2.2). Nothing is deleted. */
export async function setAccountArchived(userId:string,id:string,archived:boolean){
 const db=await supabaseServer();
 const r=await db.from('trading_accounts').update({archived_at:archived?new Date().toISOString():null} as never).eq('id',id).eq('user_id',userId).select('id');
 check(r.error);if(!r.data?.length)throw new HttpError(404,'Trading account not found.');
 return {ok:true};
}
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
 if(patch.timezone){if(!validTimeZone(patch.timezone))throw new HttpError(422,'Choose a valid timezone.');update.timezone=patch.timezone;}
 if(typeof patch.timezoneAuto==='boolean')update.timezone_auto=patch.timezoneAuto;
 if(patch.guide){const current=await db.from('preferences').select('guide').eq('user_id',userId).maybeSingle();check(current.error);const before=guideDto(current.data?.guide);
  const {replaceTours,...rest}=patch.guide as Partial<GuideState>&{replaceTours?:boolean};update.guide={...before,...rest,tours:replaceTours?(rest.tours||{}):{...before.tours,...(rest.tours||{})},nav:navDto({...before.nav,...(rest.nav||{})})};}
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
 // Everything about the decision is shared (notes, evidence and prices included); money, risk and size are per account.
 const sharedFields={...tradeSchema.omit({accountId:true,riskPercent:true,grossPnl:true,pnl:true,commission:true,version:true,sequence:true}).parse(shared),...ideaLevelsSchema.parse(shared)};
 const perExecution=parsed.map((p,i)=>({accountId:p.accountId,riskPercent:p.riskPercent,grossPnl:p.grossPnl,commission:p.commission,lots:executions[i].lots??null}));
 const db=await supabaseServer(),result=await db.rpc('save_trade_idea',{p_shared:sharedFields as unknown as Json,p_executions:perExecution as unknown as Json});
 if(result.error?.code==='22023')throw new HttpError(422,result.error.message);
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

/**
 * Everything the journal PDF needs, for the caller's own accounts only (never a
 * friend's, even with access). Trades are those dated inside the period.
 */
export async function journalReportData(userId:string,o:{scope:string;from:string;to:string;countBy:CountBy;sessions:boolean;funded:boolean}){
 const db=await supabaseServer(),{scope,accounts}=await scopeFor(db,userId,new URLSearchParams({scope:o.scope}));
 const all=await loadTrades(db,userId,accounts.map(a=>a.id));
 const trades=all.filter(t=>t.date!==null&&t.date>=o.from&&t.date<=o.to).sort(chronological);
 const undated=all.filter(t=>t.date===null).length;
 const sessions=o.sessions?(await listSessions(userId,new URLSearchParams({from:o.from,to:o.to,size:'200'}))).sessions.filter(s=>s.accounts.length===0||s.accounts.some(a=>scope.accountIds.includes(a.accountId))):[];
 const fundedAccounts=accounts.filter(a=>a.accountType==='challenge'||a.accountType==='funded');
 const funded=o.funded?await Promise.all(fundedAccounts.map(a=>getAccountStages(userId,a.id,o.to).then(v=>({account:a,stages:v.stages,withdrawals:v.withdrawals,ledgers:v.ledgers,activeStageId:v.activeStageId,withdrawn:v.withdrawn})))):[];
 return {accounts,trades,lifetime:all,undated,sessions,funded,fundedCount:fundedAccounts.length,countBy:o.countBy};
}
/** Downloads one of the caller's own trade screenshots (RLS keeps it to their folder). */
export async function ownEvidenceImage(userId:string,path:string){
 if(!path.startsWith(`${userId}/`))return null;
 const {data,error}=await (await supabaseServer()).storage.from(EVIDENCE_BUCKET).download(path);
 return error||!data?null:new Uint8Array(await data.arrayBuffer());
}

/** Background PDF exports: created pending, finished once, downloadable for 24 hours. */
export const REPORT_BUCKET='report-exports';
export async function createReportExport(userId:string,fileName:string){
 const db=await supabaseServer();
 // Clear the caller's exports older than 24 hours (files and rows) before adding one.
 const old=await db.from('report_exports').select('id,path').eq('user_id',userId).lt('created_at',new Date(Date.now()-86_400_000).toISOString());
 check(old.error);
 const paths=(old.data||[]).map(r=>r.path).filter(Boolean);
 if(paths.length)await db.storage.from(REPORT_BUCKET).remove(paths);
 if(old.data?.length)check((await db.from('report_exports').delete().in('id',old.data.map(r=>r.id))).error);
 const {data,error}=await db.from('report_exports').insert({file_name:fileName}).select('id').single();check(error);
 return data!.id;
}
export async function finishReportExport(userId:string,id:string,pdf:Buffer|null,pages:number){
 const db=await supabaseServer();
 if(pdf){
  const {error}=await db.storage.from(REPORT_BUCKET).upload(`${userId}/${id}.pdf`,pdf,{contentType:'application/pdf',upsert:false});
  if(error){await db.rpc('finish_report_export',{p_id:id,p_ok:false,p_pages:0,p_bytes:0});return false;}
 }
 check((await db.rpc('finish_report_export',{p_id:id,p_ok:Boolean(pdf),p_pages:pages,p_bytes:pdf?.length??0})).error);
 return Boolean(pdf);
}
export async function reportExport(userId:string,id:string){
 const db=await supabaseServer(),{data,error}=await db.from('report_exports').select('*').eq('user_id',userId).eq('id',id).maybeSingle();
 check(error);if(!data)throw new HttpError(404,'Export not found.');
 const expired=Date.now()-new Date(data.created_at).getTime()>86_400_000;
 if(data.status!=='ready'||expired)return {status:expired?'expired' as const:data.status as 'pending'|'failed',url:null,pages:data.pages};
 const signed=await db.storage.from(REPORT_BUCKET).createSignedUrl(data.path,120,{download:data.file_name});
 if(signed.error||!signed.data)throw new HttpError(404,'Export not found.');
 return {status:'ready' as const,url:signed.data.signedUrl,pages:data.pages};
}

// ---- Journal import (from another journal or a spreadsheet) ----
type ImportRaw={c:string[];fix?:Record<string,string>;skip?:boolean;images?:string[];attached?:string[]};
/** Screenshots are stored as JPEG, at most 2400 px, without metadata (and under the 5 MB evidence limit). */
async function normalizeScreenshot(bytes:Uint8Array){
 for(const [size,quality] of [[2400,85],[1800,75],[1400,65]] as const){
  const out=await sharp(bytes,{failOn:'none',limitInputPixels:80_000_000}).rotate().resize({width:size,height:size,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality}).toBuffer().catch(()=>null);
  if(!out)return null;if(out.length<=4.5*1024*1024)return out;
 }
 return null;
}
async function removeImportImages(db:Db,userId:string,id:string){
 const folder=`${userId}/${id}/images`,{data}=await db.storage.from(IMPORT_BUCKET).list(folder,{limit:1000});
 if(data?.length)await db.storage.from(IMPORT_BUCKET).remove(data.map(f=>`${folder}/${f.name}`));
}
/** After trades exist: their screenshots go from the import folder to the trade's evidence slots. */
export async function attachImportImages(db:Db,userId:string,id:string,deadline:number){
 let pending=0;
 for(let from=0;;from+=500){
  const {data,error}=await db.from('import_rows').select('row_index,trade_id,raw').eq('user_id',userId).eq('job_id',id).not('trade_id','is',null).order('row_index').range(from,from+499);check(error);
  for(const r of data||[]){
   const raw=r.raw as ImportRaw;if(!raw.images?.length||raw.attached)continue;
   if(Date.now()>deadline){pending++;continue;}
   const trade=await db.from('trades').select('evidencePath,additionalEvidencePaths').eq('id',r.trade_id!).eq('user_id',userId).maybeSingle();check(trade.error);
   const used=trade.data?[trade.data.evidencePath,...(trade.data.additionalEvidencePaths||[])]:[];
   const attached:string[]=[];
   for(const source of raw.images){
    const slot=[1,2,3,4].find(s=>!used[s-1]);if(!slot)break;
    const file=await db.storage.from(IMPORT_BUCKET).download(source);if(file.error||!file.data)continue;
    const path=`${userId}/${r.trade_id}/${slot}-${randomUUID()}.jpg`;
    const up=await db.storage.from(EVIDENCE_BUCKET).upload(path,new Uint8Array(await file.data.arrayBuffer()),{contentType:'image/jpeg',upsert:false});
    if(up.error)continue;
    const set=await db.rpc('set_trade_evidence_path',{p_trade_id:r.trade_id!,p_slot:slot,p_path:path});
    if(set.error){await db.storage.from(EVIDENCE_BUCKET).remove([path]);continue;}
    used[slot-1]=path;attached.push(path);
   }
   check((await db.from('import_rows').update({raw:{...raw,attached} as unknown as Json}).eq('job_id',id).eq('row_index',r.row_index)).error);
   await db.storage.from(IMPORT_BUCKET).remove(raw.images);
  }
  if(!data||data.length<500)break;
 }
 return pending;
}
export const IMPORT_BUCKET='journal-imports';
type ImportConfig={mapping:Mapping;accountId:string;fromZone:string;toZone:string;dateOrder:DateOrder;groupFills?:boolean;numberFormats?:Record<string,NumberFormat>;directionMap?:Record<string,'long'|'short'>;noAuto?:string[];resultHasNegatives?:boolean;language?:'es'|'en'};
const importConfigSchema=z.object({
 mapping:z.record(z.string().max(120),z.enum([...TARGETS,'ignore'])).refine(m=>Object.keys(m).length<=MAX_COLUMNS,'Too many columns.'),
 accountId:z.uuid({message:'account'}),fromZone:z.string().max(64).refine(validTimeZone,'Choose a valid time zone.'),toZone:z.string().max(64).refine(validTimeZone,'Choose a valid time zone.'),
 dateOrder:z.enum(['auto','mdy','dmy']),groupFills:z.boolean().default(false),pdfChecked:z.boolean().default(false),aliases:z.record(z.string().max(30),z.string().regex(/^[a-z0-9]{1,12}$/)).default({}),
 /** Decimal separator the trader chose for a column (header). */
 numberFormats:z.record(z.string().max(120),z.enum(['dot','comma'])).refine(m=>Object.keys(m).length<=MAX_COLUMNS).default({}),
 /** The trader's mapping of direction values the app doesn't know (folded value). */
 directionMap:z.record(z.string().max(60),z.enum(['long','short'])).refine(m=>Object.keys(m).length<=200).default({}),
 /** Automatic corrections the trader undid ("alias:ORO", "sign:12", "dir:4"). */
 noAuto:z.array(z.string().regex(/^(alias|sign|dir):[A-Za-z0-9_-]{1,30}$/)).max(2000).default([]),
 /** The app language: one of the clues for a date order the file doesn't settle. */
 language:z.enum(['es','en']).default('en'),
});
/** Import settings, with understandable errors: the account is the usual one (no account chosen yet). */
function importConfig(raw:unknown){
 const r=importConfigSchema.safeParse(raw);
 if(r.success)return r.data;
 // Logged without values (they may hold trade data): which settings failed.
 console.warn('Import settings rejected',r.error.issues.map(i=>i.path.join('.')).join(', '));
 if(r.error.issues.some(i=>i.path[0]==='accountId'))throw new HttpError(422,'Choose the account where your trades are saved.','import_account');
 throw new HttpError(422,'Some import settings are not valid. Go back a step and try again.','import_settings');
}
/** PostgREST "contains" on a jsonb array column: the value must be JSON ('["row_problem"]'), not an array literal. */
export function hasIssue<Q extends {filter:(column:string,operator:string,value:string)=>Q}>(q:Q,marker:string){return q.filter('issues','cs',JSON.stringify([marker]));}
/** An optional write or read (a remembered preference): its failure is logged and reported, never fatal. */
export async function bestEffort<T extends {error:DbError|null}>(warnings:string[],label:string,run:()=>PromiseLike<T>):Promise<T|null>{
 try{const r=await run();if(r.error){console.warn('Optional import write failed:',label,r.error.code);warnings.push(label);return null;}return r;}
 catch(e){console.warn('Optional import write failed:',label,e instanceof Error?e.message:'unknown');warnings.push(label);return null;}
}
type DupMatch={accountId:string;accountName:string;date:string|null;time:string|null;symbol:string;pnl:number|null}|{row:number};
type DupMapped=MappedRow['mapped']&{duplicateOf?:DupMatch};
/**
 * The review lists for one state of the rows: problem rows (first page), every automatic correction and
 * every duplicate. Used for the review response, so the footer counts and the tables never disagree.
 */
export function reviewLists(rows:{row_index:number;status:string;issues:string[];mapped:DupMapped|null;raw:ImportRaw}[]){
 const item=(r:(typeof rows)[number])=>({row:r.row_index,line:fileRow(r.row_index),status:r.status,state:rowState(r.status,r.issues),issues:r.issues.filter(i=>i!=='row_problem'&&i!=='auto_fixed'),
  preview:r.mapped?.preview??null,error:r.mapped?.error??null,problems:shownProblems(r.mapped?.problems??[]),auto:r.mapped?.auto??[],duplicateOf:r.mapped?.duplicateOf??null,fix:r.raw.fix??null});
 const problems=rows.filter(r=>r.status==='needs_fix'&&r.issues.includes('row_problem'));
 return {
  rows:problems.slice(0,25).map(item),total:problems.length,page:1,
  autoRows:rows.filter(r=>r.status!=='skipped'&&r.issues.includes('auto_fixed')).slice(0,200).map(item),
  duplicateRows:rows.filter(r=>r.status==='duplicate'||r.issues.includes('duplicate_approved')).slice(0,200).map(item),
 };
}
/** Row markers for the review lists (not problems): needs a fix of its own · was corrected automatically. */
export const rowMarkers=(m:MappedRow,status:string)=>[...(status==='needs_fix'&&needsRowFix(status,m.mapped.problems)?['row_problem']:[]),...(m.mapped.auto.length&&status!=='skipped'?['auto_fixed']:[])];
/** Does the result column write losses with a minus sign somewhere (so a bare number is a gain)? */
function resultHasNegatives(headers:string[],rows:string[][],mapping:Mapping,formats:Record<string,NumberFormat>){
 const i=headers.findIndex(h=>mapping[h]==='netPnl');if(i<0)return false;
 return rows.some(r=>{const v=readNumber(r[i]??'',formats[headers[i]]??null);return v.status==='ok'&&v.explicitSign&&v.value<0;});
}
const sha256=(s:string)=>createHash('sha256').update(s).digest('hex');

async function ownedJob(db:Db,userId:string,id:string){
 const {data,error}=await db.from('import_jobs').select('*').eq('user_id',userId).eq('id',id).maybeSingle();check(error);
 if(!data)throw new HttpError(404,'Import not found.');return data;
}
async function importAccountsFor(db:Db,userId:string){
 const {accounts}=await loadAccountsAndGroups(db,userId);
 return accounts.map(a=>({id:a.id,name:a.name,initialBalance:a.initialBalance,defaultRiskPercent:a.defaultRiskPercent,currency:a.currency}));
}
/** Raw symbol -> catalog instrument: the trader's own aliases first, then the catalog and its aliases. */
async function symbolResolver(db:Db,userId:string,extra:Record<string,string>={},noAuto:readonly string[]=[]){
 const {data,error}=await db.from('user_symbol_aliases').select('alias,instrument_id').eq('user_id',userId);check(error);
 const aliases=new Map<string,string>([...(data||[]).map(r=>[r.alias,r.instrument_id] as [string,string]),...Object.entries(extra).map(([k,v])=>[normalizeAlias(k),v] as [string,string])]);
 const undoneAliases=new Set(noAuto.filter(k=>k.startsWith('alias:')).map(k=>k.slice(6)));
 return (raw:string)=>{
  const own=aliases.get(normalizeAlias(raw));if(own){const item=instrumentById(own);if(item)return {instrumentId:item.id,symbol:item.symbol,source:'user' as const};}
  // A built-in alias ("ORO" → XAUUSD) the trader undid is asked instead.
  const useAliases=!undoneAliases.has(symbolKey(raw));
  // Broker suffixes ("EURUSDm", "XAUUSD.raw") are tried without the suffix.
  for(const c of symbolCandidates(raw)){const exact=instrumentForSymbol(c,{aliases:false});if(exact)return {instrumentId:exact.id,symbol:exact.symbol,source:'catalog' as const};
   const item=useAliases?instrumentForSymbol(c):null;if(item)return {instrumentId:item.id,symbol:item.symbol,source:'alias' as const};}
  return null;
 };
}
const normalizeAlias=(raw:string)=>raw.trim().toUpperCase().replace(/\s+/g,'').slice(0,30);
async function pointValues(db:Db,userId:string){
 const {data,error}=await db.from('instrument_specs').select('symbol,point_value').eq('user_id',userId);check(error);
 const map=new Map((data||[]).map(r=>[String(r.symbol),Number(r.point_value)]));
 return (symbol:string,entry:number|null)=>map.get(normalizeSymbol(symbol))??defaultPointValue(symbol,entry);
}
async function readImportTable(db:Db,userId:string,job:{id:string}){
 const all:{row_index:number;raw:ImportRaw}[]=[];
 for(let from=0;;from+=1000){
  const {data,error}=await db.from('import_rows').select('row_index,raw').eq('user_id',userId).eq('job_id',job.id).order('row_index').range(from,from+999);check(error);
  all.push(...((data||[]) as typeof all));if(!data||data.length<1000)break;
 }
 return all;
}

/** Step 1: a new import and a one-time link to upload the file straight to storage. */
export async function createImportJob(userId:string,raw:unknown){
 const input=z.object({source:z.string().regex(/^[a-z0-9_]{1,30}$/),fileName:z.string().trim().min(1).max(200),size:z.number().int().min(1),sha256:z.string().regex(/^[0-9a-f]{64}$/)}).parse(raw);
 const source=sourceByKey(input.source);
 if(!source?.enabled)throw new HttpError(422,'This source is not available yet.');
 const ext=input.fileName.toLowerCase().split('.').pop()||'';
 if(!source.extensions.includes(ext))throw new HttpError(422,`Choose a ${source.extensions.map(e=>`.${e}`).join(', ')} file.`);
 if(/\.(xlsm|xltm|exe|bat|cmd|sh|js|msi|dll|com|scr)$/i.test(input.fileName))throw new HttpError(422,'This type of file is not accepted.');
 if(ext==='xls')throw new HttpError(422,'Excel 97–2003 files (.xls) can’t be read. In Excel choose File → Save As → Excel Workbook (.xlsx), then upload that file.');
 if(input.size>MAX_UPLOAD_BYTES)throw new HttpError(413,'Files can be up to 50 MB.');
 const db=await supabaseServer();
 // Earlier imports of this exact file, with the account each went to (the dialog compares account ids).
 const previous=await db.from('import_jobs').select('id,file_name,imported_at,account_id').eq('user_id',userId).eq('file_sha256',input.sha256).eq('status','imported').order('imported_at',{ascending:false}).limit(20);check(previous.error);
 const job=await db.from('import_jobs').insert({source:input.source,file_name:input.fileName,file_sha256:input.sha256,file_bytes:input.size}).select('id').single();check(job.error);
 const path=`${userId}/${job.data!.id}/source.${ext}`;
 const upload=await db.storage.from(IMPORT_BUCKET).createSignedUploadUrl(path);
 if(upload.error||!upload.data)throw new HttpError(500,'The upload could not be prepared.');
 const names=previous.data?.length?new Map(((await db.from('trading_accounts').select('id,name').eq('user_id',userId)).data||[]).map(a=>[a.id as string,a.name as string])):new Map<string,string>();
 const imports=(previous.data||[]).map(p=>({accountId:(p.account_id as string|null)??null,accountName:p.account_id?names.get(p.account_id as string)??'':'',importedAt:p.imported_at as string}));
 return {jobId:job.data!.id,path,token:upload.data.token,lastAccountId:previous.data?.length?await lastImportAccount(db,userId,job.data!.id):null,
  alreadyImported:previous.data?.[0]?{fileName:previous.data[0].file_name,importedAt:previous.data[0].imported_at,imports}:null};
}

/** Step 2a: read the uploaded file, keep every row, and suggest where each column goes. */
/** Step 2a: read the uploaded file (CSV or Excel), keep every row, and suggest where each column goes. With several sheets, `sheets` chooses which to import. */
export async function parseImportJob(userId:string,id:string,raw:unknown={}){
 const {sheets:chosen}=z.object({sheets:z.array(z.string().max(100)).max(50).optional()}).parse(raw??{});
 const db=await supabaseServer(),job=await ownedJob(db,userId,id);
 if(!['uploaded','mapping','ready','failed'].includes(job.status))throw new HttpError(409,'This import was already imported.');
 const ext=job.file_name.toLowerCase().split('.').pop()||'';
 const file=await db.storage.from(IMPORT_BUCKET).download(`${userId}/${id}/source.${ext}`);
 if(file.error||!file.data)throw new HttpError(404,'Upload the file first.');
 const bytes=new Uint8Array(await file.data.arrayBuffer());
 if(bytes.length>MAX_UPLOAD_BYTES)throw new HttpError(413,'Files can be up to 50 MB.');
 if(sha256Bytes(bytes)!==job.file_sha256)throw new HttpError(422,'The uploaded file does not match. Upload it again.');
 let table:{headers:string[];rows:string[][];typed?:boolean[]},sheetList:{name:string;rows:number}[]=[],selected:string[]=[];
 let pdf:{pages:number;textPages:number;scannedPages:number}|null=null;
 let notion:ReturnType<typeof readNotion>|null=null,metatrader:{kind:string;account:string;skipped:number}|null=null;
 try{
  if(ext==='pdf'){
   // PDF (BETA): the table rebuilt from text positions; every row must be checked.
   const t=await readPdf(bytes);pdf={pages:t.pages,textPages:t.textPages,scannedPages:t.scannedPages};table={headers:t.headers,rows:t.rows};
  }else if(job.source==='metatrader'){
   // A MetaTrader report (HTML, Open XML or XML): its closed positions in fixed columns.
   const mt=readMetaTrader(bytes,ext);metatrader={kind:mt.kind,account:mt.account,skipped:mt.skipped};
   if(!mt.rows.length)throw new ImportFileError('empty','This report has no closed positions in the chosen period.');
   // MetaTrader always writes a dot decimal: its numbers are read as exact.
   table={headers:[...MT_HEADERS],rows:mt.rows,typed:MT_HEADERS.map(()=>true)};
  }else if(ext==='xlsx'){
   const sheets=readXlsx(bytes);sheetList=sheets.map(x=>({name:x.name,rows:x.rows.length}));
   // Default: the sheet with the most rows; or the ones the trader chose.
   // Default: the sheet whose columns look most like trades (date, instrument, direction), then the one with most rows.
   const fit=(x:typeof sheets[number])=>suggestMapping(x.headers,x.rows).filter(c=>REQUIRED.includes(c.target as never)&&c.status==='matched').length;
   const pick=chosen?.length?sheets.filter(x=>chosen.includes(x.name)):[[...sheets].sort((a,b)=>fit(b)-fit(a)||b.rows.length-a.rows.length)[0]];
   if(!pick.length)throw new ImportFileError('empty','Choose at least one sheet.');
   selected=pick.map(x=>x.name);table=combineSheets(pick);
  }else if(job.source==='notion'){
   // Notion: the database CSV, plus each page's text as a "Page content" column.
   notion=readNotion(bytes,job.file_name);
   const withNotes=notion.pagesWithNotes>0,header=notion.headers.includes('Page content')?'Page content (page)':'Page content';
   table={headers:withNotes?[...notion.headers,header]:notion.headers,rows:notion.rows.map((r,i)=>withNotes?[...r,notion!.pages[i].notes]:r)};
  }else table=readCsv(bytes);
 }catch(e){
  await db.from('import_jobs').update({status:'failed',stats:{...(job.stats as object),error:e instanceof ImportFileError?e.code:'unreadable'}}).eq('id',id);
  throw new HttpError(422,e instanceof Error?e.message:'The file could not be read.');
 }
 check((await db.from('import_rows').delete().eq('user_id',userId).eq('job_id',id)).error);
 // Images from a Notion export wait in the import folder until the trades exist.
 const images:string[][]=table.rows.map(()=>[]);
 if(notion?.images){
  await removeImportImages(db,userId,id);
  const work=notion.pages.flatMap((p,row)=>p.images.map((img,k)=>({row,k,bytes:img.bytes})));
  for(let i=0;i<work.length;i+=6)await Promise.all(work.slice(i,i+6).map(async w=>{
   const jpeg=await normalizeScreenshot(w.bytes);if(!jpeg)return;
   const path=`${userId}/${id}/images/${w.row}-${w.k}.jpg`;
   const up=await db.storage.from(IMPORT_BUCKET).upload(path,jpeg,{contentType:'image/jpeg',upsert:false});
   if(!up.error)images[w.row][w.k]=path;
  }));
 }
 for(let i=0;i<table.rows.length;i+=1000){
  const batch=table.rows.slice(i,i+1000).map((c,k)=>({job_id:id,row_index:i+k,user_id:userId,raw:images[i+k].filter(Boolean).length?{c,images:images[i+k].filter(Boolean)}:{c},status:'needs_fix'}));
  check((await db.from('import_rows').insert(batch)).error);
 }
 const signature=sha256(headerKey(table.headers));
 const saved=await db.from('import_mappings').select('mapping').eq('user_id',userId).eq('source',job.source).eq('header_signature',signature).maybeSingle();check(saved.error);
 const suggested=suggestMapping(table.headers,table.rows,(saved.data?.mapping as Mapping|undefined)??null,PRESETS[job.source as keyof typeof PRESETS]);
 // Columns read from a PDF are always shown for a check.
 const columns=pdf?suggested.map(c=>c.target==='ignore'?c:{...c,status:'check' as const,reason:'from_pdf' as const}):suggested;
 const dateCol=columns.findIndex(c=>c.target==='openTime');
 // Day/month order only when the dates establish it; otherwise the trader chooses in step 3.
 const detected=dateCol>=0?detectDateFormat(table.rows.map(r=>r[dateCol]??'')):null;
 const order={order:detected?.order??null,certain:detected?.certain??true,conflict:detected?.conflict??false};
 const typed=table.headers.filter((_,i)=>table.typed?.[i]);
 const samples=table.headers.map((_,i)=>[...new Set(table.rows.map(r=>r[i]).filter(Boolean))].slice(0,3).map(v=>v.slice(0,60)));
 const notionStats=notion?{pagesWithNotes:notion.pagesWithNotes,images:images.reduce((n,l)=>n+l.filter(Boolean).length,0),imageRows:images.filter(l=>l.some(Boolean)).length,skippedImages:notion.skippedImages,pagesFound:notion.pagesFound}:null;
 const stats={rows:table.rows.length,columns:table.headers.length,headers:table.headers,sheets:sheetList,selectedSheets:selected,notion:notionStats,metatrader,pdf,remembered:Boolean(saved.data),dateOrder:order,typed};
 check((await db.from('import_jobs').update({status:'mapping',stats}).eq('id',id)).error);
 return {job:{id,source:job.source,fileName:job.file_name,rows:table.rows.length,columns:table.headers.length},notion:notionStats,metatrader,pdf,preview:pdf?table.rows.slice(0,5):null,sheets:sheetList,selectedSheets:selected,columns,samples,remembered:Boolean(saved.data),dateOrder:order,accounts:await importAccountsFor(db,userId),lastAccountId:await lastImportAccount(db,userId,id)};
}
/** The account the trader's previous import went to (never a guess when there was none). */
async function lastImportAccount(db:Db,userId:string,currentJob:string){
 const {data,error}=await db.from('import_jobs').select('account_id').eq('user_id',userId).neq('id',currentJob).not('account_id','is',null).order('created_at',{ascending:false}).limit(1).maybeSingle();check(error);
 return (data?.account_id as string|null)??null;
}

/** Step 2b: each distinct instrument in the chosen column, and how it is read. */
export async function importSymbols(userId:string,id:string,raw:unknown){
 const {column,aliases,noAuto}=z.object({column:z.string().max(120),aliases:z.record(z.string().max(30),z.string().regex(/^[a-z0-9]{1,12}$/)).default({}),noAuto:z.array(z.string().regex(/^(alias|sign|dir):[A-Za-z0-9_-]{1,30}$/)).max(2000).default([])}).parse(raw);
 const db=await supabaseServer(),job=await ownedJob(db,userId,id),headers=((job.stats as {headers?:string[]}).headers)||[],index=headers.indexOf(column);
 if(index<0)return {symbols:[]};
 const resolve=await symbolResolver(db,userId,aliases,noAuto),counts=new Map<string,number>();
 for(const r of await readImportTable(db,userId,job)){const v=(r.raw.fix?.symbol??r.raw.c[index]??'').trim();if(v)counts.set(v,(counts.get(v)??0)+1);}
 return {symbols:[...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,500).map(([rawSymbol,rows])=>{const m=resolve(rawSymbol);return {raw:rawSymbol,rows,instrumentId:m?.instrumentId??null,symbol:m?.symbol??null};})};
}

/** Step 3: map every row with the chosen columns, find duplicates and problems. Nothing is saved as a trade. */
export async function reviewImportJob(userId:string,id:string,raw:unknown){
 const cfg=importConfig(raw),db=await supabaseServer(),job=await ownedJob(db,userId,id);
 if(!['mapping','ready'].includes(job.status))throw new HttpError(409,'This import cannot be reviewed now.');
 // Preferences remembered for next time are best-effort: a failed save is reported, never blocks this import.
 const saveWarnings:string[]=[];
 const accounts=await importAccountsFor(db,userId);
 if(!accounts.some(a=>a.id===cfg.accountId))throw new HttpError(404,'Choose the account where your trades are saved.','import_account');
 // Rows read from a PDF are never imported without the trader confirming them.
 if((job.stats as {pdf?:unknown}).pdf&&!cfg.pdfChecked)throw new HttpError(422,'Confirm that you checked the rows read from the PDF.');
 const missing=REQUIRED.filter(t=>!Object.values(cfg.mapping).includes(t));
 if(missing.length)throw new HttpError(422,'Match the required columns: date, instrument and direction.');
 // The trader's own instrument names are remembered for next time.
 if(Object.keys(cfg.aliases).length){
  const rows=Object.entries(cfg.aliases).filter(([,v])=>instrumentById(v)).map(([alias,instrument_id])=>({user_id:userId,alias:normalizeAlias(alias),instrument_id}));
  if(rows.length)await bestEffort(saveWarnings,'aliases',()=>db.from('user_symbol_aliases').upsert(rows,{onConflict:'user_id,alias'}));
 }
 const headers=((job.stats as {headers?:string[]}).headers)||[],typed=new Set(((job.stats as {typed?:string[]}).typed)||[]);
 const table=await readImportTable(db,userId,job),cellsOf=table.map(r=>r.raw.c);
 // How dates and numbers are read: established by the file, or chosen by the trader — never guessed.
 const numberChoices=numberFormatsFor(headers,cellsOf,cfg.mapping,cfg.numberFormats,typed);
 // A date order the file doesn't settle is suggested: the trader's previous choice, comma decimals, the app language, the dates' sequence.
 const signature=sha256(headerKey(headers));
 const remembered=await bestEffort(saveWarnings,'remembered',()=>db.from('import_mappings').select('header_signature,options,updated_at').eq('user_id',userId).eq('source',job.source).order('updated_at',{ascending:false}).limit(20));
 const saved=(remembered?.data||[]) as {header_signature:string;options:unknown}[];
 const previousOrder=(saved.find(r=>r.header_signature===signature&&(r.options as {dateOrder?:string}|null)?.dateOrder)??saved.find(r=>(r.options as {dateOrder?:string}|null)?.dateOrder))?.options as {dateOrder?:'mdy'|'dmy'}|undefined;
 const dateChoice=dateFormatFor(headers,cellsOf,cfg.mapping,cfg.dateOrder,{previous:previousOrder?.dateOrder??null,commaNumbers:numberChoices.some(n=>n.format==='comma'&&n.source!=='excel'),language:cfg.language});
 const numberFormats=Object.fromEntries(numberChoices.filter(n=>n.format).map(n=>[n.header,n.format!]));
 const directionMap=Object.fromEntries(Object.entries(cfg.directionMap).map(([k,v])=>[fold(k),v]));
 const dateOrder:DateOrder=dateChoice.order??'auto';
 const negatives=resultHasNegatives(headers,cellsOf,cfg.mapping,numberFormats),noAuto=new Set(cfg.noAuto);
 const options={mapping:cfg.mapping,accountId:cfg.accountId,accounts,fromZone:cfg.fromZone,toZone:cfg.toZone,dateOrder,numberFormats,directionMap,resolveSymbol:await symbolResolver(db,userId,cfg.aliases,cfg.noAuto),pointValue:await pointValues(db,userId),noAuto,resultHasNegatives:negatives};
 // Duplicates are looked for only in the account the trades go to (and, with an Account column, the accounts it names).
 const checkIn=Object.values(cfg.mapping).includes('account')?accounts.map(a=>a.id):[cfg.accountId];
 const nameOf=new Map(accounts.map(a=>[a.id,a.name]));
 const existing=savedKeys((await loadTrades(db,userId,checkIn)).map(t=>({accountId:t.accountId,accountName:nameOf.get(t.accountId)??'',symbol:t.symbol,date:t.date,time:t.tradeTime,lots:t.lots??null,pnl:t.pnl===null?null:Number(t.pnl)})));
 const seenRows:SeenRows=[];let approvedDuplicates=0;
 const out=[];let autoFixed=0,rowFix=0;let ready=0,needsFix=0,duplicates=0,skipped=0,warnings=0,noStop=0,estimated=0,notes=0,shots=0,netUsd=0,netR=0,withR=0,from:string|null=null,to:string|null=null;
 const results:MappedRow[]=[];
 // Fills (executions): one trade per group of rows, stored on the row of its first fill.
 const grouped=new Map<number,{cells:string[];rows:number[]}>(),member=new Set<number>();
 let groupedFills=0,groupedTrades=0;
 if(cfg.groupFills){
  const g=groupFills(headers,cellsOf,cfg.mapping,{dateOrder:dateOrder==='auto'?'mdy':dateOrder,pointValue:(sym,price)=>options.pointValue(options.resolveSymbol(sym)?.symbol??sym,price)});
  for(const t of g.trades){const first=table[t.rows[0]].row_index;grouped.set(first,{cells:t.cells,rows:t.rows});t.rows.slice(1).forEach(i=>member.add(table[i].row_index));groupedFills+=t.rows.length;groupedTrades++;}
 }
 for(const r of table){
  if(member.has(r.row_index)){out.push({job_id:id,row_index:r.row_index,user_id:userId,raw:r.raw,mapped:null,issues:['grouped'],status:'skipped',trade_id:null});continue;}
  const group=grouped.get(r.row_index);
  // Fills are grouped into trades by the app itself: their numbers are already exact.
  const m=group?mapRow([...FILL_HEADERS],group.cells,{...options,mapping:FILL_MAPPING,numberFormats:FILL_NUMBER_FORMATS,rowKey:String(r.row_index)}):mapRow(headers,r.raw.c,{...options,rowKey:String(r.row_index)},r.raw.fix??{});
  results.push(m);
  m.mapped.preview.shots+=Math.min(r.raw.images?.length??0,4-Math.min(4,m.mapped.preview.shots));
  if((job.stats as {pdf?:unknown}).pdf)m.issues.push('from_pdf');
  // A row the trader chose to leave out stays out.
  if(r.raw.skip){skipped++;out.push({job_id:id,row_index:r.row_index,user_id:userId,raw:r.raw,mapped:m.mapped,issues:m.issues,status:'skipped',trade_id:null});continue;}
  // Duplicates: against the destination account's trades and earlier rows (approved ones stay in).
  if(m.status==='ready')approvedDuplicates+=markDuplicates([{rowIndex:r.row_index,mapped:m,keep:r.raw.fix?.keep}],existing,seenRows);
  const p=m.mapped.preview;
  if(m.status==='ready'){ready++;if(rowState('ready',m.issues)==='warning')warnings++;if(m.issues.includes('no_stop'))noStop++;if(p.rEstimated)estimated++;if(p.notes)notes++;shots+=p.shots;netUsd+=p.pnl??0;if(p.r!==null){netR+=p.r;withR++;}
   if(p.date){if(!from||p.date<from)from=p.date;if(!to||p.date>to)to=p.date;}}
  else if(m.status==='duplicate')duplicates++;else needsFix++;
  out.push({job_id:id,row_index:r.row_index,user_id:userId,raw:r.raw,mapped:m.mapped,issues:m.issues,status:m.status,trade_id:null,result:m});
 }
 // Suggestions that need the other rows (a date between two rows of the same day, an instrument by its price).
 suggestFromFile(results);
 for(const o of out){const m=(o as {result?:MappedRow}).result;delete (o as {result?:MappedRow}).result;if(!m)continue;
  const markers=rowMarkers(m,o.status);o.issues=[...o.issues,...markers];
  if(markers.includes('row_problem'))rowFix++;if(markers.includes('auto_fixed')&&o.status==='ready')autoFixed++;}
 for(let i=0;i<out.length;i+=500)check((await db.from('import_rows').upsert(out.slice(i,i+500) as never,{onConflict:'job_id,row_index'})).error);
 // The mapping, and a date order the trader chose, are remembered for this kind of file.
 await bestEffort(saveWarnings,'mapping',()=>db.from('import_mappings').upsert({user_id:userId,source:job.source,header_signature:signature,mapping:cfg.mapping,...(dateChoice.source==='chosen'&&dateChoice.order?{options:{dateOrder:dateChoice.order}}:{}),updated_at:new Date().toISOString()},{onConflict:'user_id,source,header_signature'}));
 const {aliases:_a,...rest}=cfg;void _a;
 // The formats actually used are kept, so corrections later read the file the same way.
 const config={...rest,dateOrder,numberFormats,directionMap,resultHasNegatives:negatives};
 const fields=describeFields({headers,rows:table.map(r=>({index:r.row_index,cells:r.raw.c})),mapping:cfg.mapping,date:dateChoice,numbers:numberChoices,directionMap,results});
 const summary={ready,needsFix,rowFix,decisions:needsFix-rowFix,autoFixed,duplicates,approvedDuplicates,skipped,warnings,total:table.length,noStop,estimated,notes,shots,netUsd:Math.round(netUsd*100)/100,netR:withR?Math.round(netR*100)/100:null,from,to,...(cfg.groupFills?{groupedFills,groupedTrades}:{})};
 check((await db.from('import_jobs').update({status:'ready',account_id:cfg.accountId,timezone:cfg.fromZone,stats:{...(job.stats as object),config,summary,fields} as unknown as Json}).eq('id',id)).error);
 // One review state: the counts and the lists below come from the same rows just saved.
 const lists=reviewLists(out.map(o=>({row_index:o.row_index,status:o.status,issues:o.issues as string[],mapped:o.mapped as DupMapped|null,raw:o.raw as ImportRaw})));
 return {summary,fields,...lists,warnings:saveWarnings,accountId:cfg.accountId,accountName:nameOf.get(cfg.accountId)??''};
}

const ISSUE_FILTER:Record<string,string[]>={needs_fix:['needs_fix'],duplicate:['duplicate'],ready:['ready'],no_stop:['ready'],warning:['ready'],skipped:['skipped']};
/** Rows for the review tables, 25 per page. */
export async function importRows(userId:string,id:string,params:URLSearchParams){
 const db=await supabaseServer();await ownedJob(db,userId,id);
 const filter=params.get('filter')||'all',page=Math.max(1,Number(params.get('page'))||1);
 let q=db.from('import_rows').select('row_index,raw,mapped,issues,status',{count:'exact'}).eq('user_id',userId).eq('job_id',id).order('row_index').range((page-1)*25,page*25-1);
 if(ISSUE_FILTER[filter])q=q.in('status',ISSUE_FILTER[filter]);
 if(filter==='no_stop')q=hasIssue(q,'no_stop');
 if(filter==='warning')q=hasIssue(q,'pnl_mismatch');
 // "Filas con problemas": errors, plus warnings worth a look.
 if(filter==='problems')q=hasIssue(q.eq('status','needs_fix'),'row_problem');
 // "Corregidas automáticamente": rows the app corrected by itself (each correction can be undone).
 if(filter==='auto')q=hasIssue(q,'auto_fixed');
 if(filter==='all')q=q.neq('status','skipped');
 const {data,error,count}=await q;check(error);
 return {rows:(data||[]).map(r=>{const mapped=r.mapped as {preview?:unknown;error?:string;problems?:Problem[]}|null,raw=r.raw as ImportRaw;
  return {row:r.row_index,line:fileRow(r.row_index),status:r.status,state:rowState(r.status,r.issues as string[]),issues:(r.issues as string[]).filter(i=>i!=='row_problem'&&i!=='auto_fixed'),preview:mapped?.preview??null,error:mapped?.error??null,problems:shownProblems(mapped?.problems??[]),auto:(mapped as {auto?:AutoFix[]}|null)?.auto??[],duplicateOf:(mapped as DupMapped|null)?.duplicateOf??null,fix:raw.fix??null};}),total:count??0,page};
}

const FIX_FIELD:Record<string,Target>={date:'openTime',time:'openTime',symbol:'instrument',direction:'direction',netPnl:'netPnl',size:'size',stop:'stop',target:'target',entry:'entry',exit:'exit',commission:'commission',closeTime:'closeTime'};
/**
 * A correction typed in the review, mapped again. With `applyToSame`, the same correction goes to every
 * row whose file value in that column is the same — nothing else changes. The file's cells are kept.
 */
export async function fixImportRow(userId:string,id:string,raw:unknown){
 const num=z.string().max(30).regex(/^(-?\d+(\.\d+)?)?$/);
 const {row,fix,applyToSame}=z.object({row:z.number().int().min(0).max(19999),applyToSame:z.boolean().default(false),fix:z.object({date:z.iso.date().optional(),time:z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),symbol:z.string().trim().max(30).optional(),direction:z.enum(['long','short']).optional(),keep:z.string().regex(/^((pnl|sign|duplicate)(,(pnl|sign|duplicate)){0,2})?$/).optional(),netPnl:num.optional(),size:num.optional(),stop:num.optional(),target:num.optional(),entry:num.optional(),exit:num.optional(),commission:num.optional(),closeTime:z.literal('').optional(),skip:z.boolean().optional()})}).parse(raw);
 const db=await supabaseServer(),job=await ownedJob(db,userId,id);
 if(job.status!=='ready')throw new HttpError(409,'Review the import first.');
 if((job.stats as {config?:ImportConfig}).config?.groupFills&&!fix.skip)throw new HttpError(409,'Trades built from fills can’t be edited here. Fix the file and import it again, or leave the row out.');
 const current=await db.from('import_rows').select('raw').eq('user_id',userId).eq('job_id',id).eq('row_index',row).maybeSingle();check(current.error);
 if(!current.data)throw new HttpError(404,'Row not found.');
 const stats=job.stats as {headers:string[];config:ImportConfig};
 const {skip,...values}=fix;
 // Which rows: this one, or every row with the same file value in the corrected column.
 let targets:{row_index:number;raw:ImportRaw}[]=[{row_index:row,raw:current.data.raw as ImportRaw}];
 const fields=Object.keys(values);
 if(applyToSame&&fields.length){
  const columns=[...new Set(fields.map(f=>FIX_FIELD[f]))].map(t=>stats.headers.findIndex(h=>stats.config.mapping[h]===t));
  const base=current.data.raw as ImportRaw;
  if(columns.every(i=>i>=0))targets=(await readImportTable(db,userId,job)).filter(r=>columns.every(i=>(r.raw.c[i]??'').trim()===(base.c[i]??'').trim()));
 }
 if(skip){
  const updates=targets.map(t=>({job_id:id,row_index:t.row_index,user_id:userId,raw:{...t.raw,skip:true},status:'skipped'}));
  for(let i=0;i<updates.length;i+=500)check((await db.from('import_rows').upsert(updates.slice(i,i+500) as never,{onConflict:'job_id,row_index'})).error);
  return {row,status:'skipped',rows:updates.length};
 }
 const accounts=await importAccountsFor(db,userId),noAuto=stats.config.noAuto??[];
 const opts={...stats.config,accounts,resolveSymbol:await symbolResolver(db,userId,{},noAuto),pointValue:await pointValues(db,userId),noAuto:new Set(noAuto)};
 const updates=targets.map(t=>{const merged:RowFix={...(t.raw.fix||{}),...values};const m=mapRow(stats.headers,t.raw.c,{...opts,rowKey:String(t.row_index)},merged);
  return {job_id:id,row_index:t.row_index,user_id:userId,raw:{...t.raw,fix:merged},mapped:m.mapped as unknown as Json,issues:[...m.issues,...rowMarkers(m,m.status)],status:m.status};});
 for(let i=0;i<updates.length;i+=500)check((await db.from('import_rows').upsert(updates.slice(i,i+500) as never,{onConflict:'job_id,row_index'})).error);
 const mine=updates.find(u=>u.row_index===row)!;
 return {row,status:mine.status,issues:mine.issues,rows:updates.length};
}

/** The report: every row of the file with its state, problems and corrections. */
export async function importReport(userId:string,id:string,language:'en'|'es'){
 const db=await supabaseServer(),job=await ownedJob(db,userId,id),headers=((job.stats as {headers?:string[]}).headers)||[];
 const rows:{index:number;cells:string[];status:string;issues:string[];problems:Problem[];fix:Record<string,string>|null;imported:boolean}[]=[];
 for(let from=0;;from+=1000){
  const {data,error}=await db.from('import_rows').select('row_index,raw,mapped,issues,status,trade_id').eq('user_id',userId).eq('job_id',id).order('row_index').range(from,from+999);check(error);
  for(const r of data||[]){const raw=r.raw as ImportRaw;rows.push({index:r.row_index,cells:raw.c,status:r.status,issues:r.issues as string[],problems:((r.mapped as {problems?:Problem[]}|null)?.problems)??[],fix:raw.fix??null,imported:Boolean(r.trade_id)});}
  if(!data||data.length<1000)break;
 }
 const messages=importMessages[language] as Record<string,string>;
 return {fileName:`${job.file_name.replace(/\.[^.]+$/,'')}-report.csv`,csv:reportCsv({headers,rows,label:k=>messages[`jimport.report.${k}`]??messages[`jimport.${k}`]??k})};
}

/** After importing: what happened to every row, so the counts always add up. */
async function importOutcome(db:Db,userId:string,id:string){
 const counts={imported:0,skipped:0,rejected:0,duplicates:0,warnings:0,grouped:0,total:0};
 for(let from=0;;from+=1000){
  const {data,error}=await db.from('import_rows').select('status,issues,trade_id').eq('user_id',userId).eq('job_id',id).range(from,from+999);check(error);
  for(const r of data||[]){counts.total++;const issues=r.issues as string[];
   if(r.trade_id){counts.imported++;if(rowState('ready',issues)==='warning')counts.warnings++;}
   else if(r.status==='skipped')issues.includes('grouped')?counts.grouped++:counts.skipped++;
   else if(r.status==='duplicate')counts.duplicates++;else counts.rejected++;}
  if(!data||data.length<1000)break;
 }
 return counts;
}

/** Import: ready rows become trades through the journal's own save path, in batches. */
/** The commit goes ahead only into the account the rows were reviewed (and shown) for. */
export const sameImportTarget=(job:{account_id:string|null;stats:unknown})=>{const reviewed=(job.stats as {config?:{accountId?:string}}|null)?.config?.accountId;return Boolean(reviewed)&&reviewed===job.account_id;};
export async function commitImport(userId:string,id:string){
 const db=await supabaseServer(),job=await ownedJob(db,userId,id),started=Date.now();
 if(!['ready','importing','imported'].includes(job.status))throw new HttpError(409,'This import cannot be imported now.');
 // The account the trades go to is the one reviewed and shown; anything else stops the import.
 if(!sameImportTarget(job))throw new HttpError(409,'The destination account changed. Review the import again.','import_account_changed');
 // Trades first (unless already done), then their screenshots.
 let imported=0,remaining=job.status==='imported'?0:1;
 while(remaining>0&&Date.now()-started<20000){
  const r=await db.rpc('commit_import_batch',{p_job:id,p_limit:150});
  if(r.error?.code==='22023')throw new HttpError(422,r.error.message);check(r.error);
  const v=r.data as {imported:number;remaining:number};imported+=v.imported;remaining=v.remaining;
  if(!v.imported)break;
 }
 const pendingImages=await attachImportImages(db,userId,id,started+25000);
 const left=remaining+pendingImages;
 return {imported,remaining:left,...(left===0?{outcome:await importOutcome(db,userId,id)}:{})};
}
/** Undo within 7 days: only the trades this import created and nobody edited since. */
export async function undoImport(userId:string,id:string){
 const db=await supabaseServer(),started=Date.now();await ownedJob(db,userId,id);
 // Screenshots attached by this import, to delete with their trades.
 const withImages:{row_index:number;attached:string[]}[]=[];
 for(let from=0;;from+=1000){
  const {data,error}=await db.from('import_rows').select('row_index,raw').eq('user_id',userId).eq('job_id',id).not('trade_id','is',null).order('row_index').range(from,from+999);check(error);
  for(const r of data||[]){const a=(r.raw as ImportRaw).attached;if(a?.length)withImages.push({row_index:r.row_index,attached:a});}
  if(!data||data.length<1000)break;
 }
 let removed=0,kept=0,remaining=1;
 while(remaining>0&&Date.now()-started<20000){
  const r=await db.rpc('undo_import_batch',{p_job:id,p_limit:300});
  if(r.error?.code==='22023')throw new HttpError(422,r.error.message);check(r.error);
  const v=r.data as {removed:number;kept:number;remaining:number};removed+=v.removed;kept+=v.kept;remaining=v.remaining;
  if(!v.removed&&!v.kept)break;
 }
 if(withImages.length){
  const {data,error}=await db.from('import_rows').select('row_index,status').eq('user_id',userId).eq('job_id',id).in('row_index',withImages.map(r=>r.row_index));check(error);
  const gone=new Set((data||[]).filter(r=>r.status==='skipped').map(r=>r.row_index));
  await removeEvidenceFiles(withImages.filter(r=>gone.has(r.row_index)).flatMap(r=>r.attached));
 }
 return {removed,kept,remaining};
}
export async function listImports(userId:string){
 const db=await supabaseServer(),{data,error}=await db.from('import_jobs').select('id,source,file_name,status,created_at,imported_at,undo_until,stats').eq('user_id',userId).order('created_at',{ascending:false}).limit(50);check(error);
 return {imports:(data||[]).map(j=>{const s=j.stats as {summary?:{ready:number};keptAfterEdit?:number};return {id:j.id,source:j.source,fileName:j.file_name,status:j.status,createdAt:j.created_at,importedAt:j.imported_at,undoUntil:j.undo_until,trades:s.summary?.ready??0,keptAfterEdit:s.keptAfterEdit??0};})};
}
/** Cancel an import that was not imported: its rows and file are removed. */
export async function deleteImport(userId:string,id:string){
 const db=await supabaseServer(),job=await ownedJob(db,userId,id);
 if(['importing','imported'].includes(job.status))throw new HttpError(409,'Undo the import first.');
 const ext=job.file_name.toLowerCase().split('.').pop()||'';
 await db.storage.from(IMPORT_BUCKET).remove([`${userId}/${id}/source.${ext}`]);
 await removeImportImages(db,userId,id);
 check((await db.from('import_jobs').delete().eq('id',id).eq('user_id',userId)).error);
}
const sha256Bytes=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');

/**
 * Verified profile statistics (spec 4.2.2). Computed on every request from the owner's own journal records with
 * the same analytics as Resumen (scopedAnalytics, opening equity before the period), so they follow any change
 * and there is no stored copy to edit. Only the metrics the owner enabled leave the server; money only when the
 * owner turned it on. The account must belong to the owner (checked in profile_stats_config).
 */
export async function verifiedProfileStats(ownerId:string,today:string){
 const admin=(await import('./supabase-admin')).supabaseAdmin();
 const cfg=await (admin.rpc as unknown as (n:string,a:Record<string,unknown>)=>Promise<{data:{accountId:string;period:string;metrics:string[];showMoney:boolean}|null;error:{message:string}|null}>)('profile_stats_config',{p_user:ownerId});
 if(cfg.error)throw new Error(cfg.error.message);
 const c=cfg.data;if(!c||!c.metrics.length)return null;
 const [accountResult,rulesResult]=await Promise.all([admin.from('account_records').select('*').eq('user_id',ownerId).eq('id',c.accountId).maybeSingle(),admin.from('account_rule_records').select('*').eq('user_id',ownerId).eq('account_id',c.accountId)]);
 if(accountResult.error||!accountResult.data)return null;
 const account=accountDto(accountResult.data,(rulesResult.data||[]).map(ruleDto));
 const records:Trade[]=[];
 for(let offset=0;;offset+=1000){const {data,error}=await admin.from('trade_records').select('*').eq('user_id',ownerId).eq('accountId',account.id).order('id').range(offset,offset+999);if(error)throw new Error(error.message);records.push(...(data||[]).map(tradeDto));if((data?.length||0)<1000)break;}
 return profileStats(records,account,c,today);
}

/** The pure part of verifiedProfileStats: period, opening equity, the enabled metrics only, money only when allowed. */
export function profileStats(records:Trade[],account:TradingAccount,c:{period:string;metrics:string[];showMoney:boolean},today:string){
 const from=(()=>{const d=new Date(`${today}T12:00:00Z`);if(c.period==='all')return null;if(c.period==='ytd')return `${today.slice(0,4)}-01-01`;d.setUTCMonth(d.getUTCMonth()-Number(c.period.replace('m','')));return d.toISOString().slice(0,10);})();
 const inView=records.filter(t=>!from||(t.date!==null&&t.date>=from&&t.date<=today));
 const prior=netBefore(records,from),opening=prior?Number(account.initialBalance)+prior:undefined;
 const a=scopedAnalytics(inView,[account],'idea',opening);
 const want=new Set(c.metrics),out:Record<string,unknown>={period:c.period,currency:account.currency,closed:a.total};
 if(want.has('trades'))out.trades=a.total;
 if(want.has('win_rate'))out.winRate=a.winRate;
 if(want.has('avg_r'))out.averageR=a.averageR;
 if(want.has('profit_factor'))out.profitFactor=a.profitFactor;
 if(want.has('max_drawdown'))out.maxDrawdownPct=a.maxDrawdown;
 if(want.has('r_curve')){
  // Cumulative realized R, trade by trade (the same R as "R promedio"); at most 200 points.
  let total=0;const points=inView.filter(t=>t.pnl!==null).sort(chronological).flatMap(t=>{const r=realizedR(t,account);if(r===null)return [];total+=r;return [Math.round(total*100)/100];});
  const step=Math.max(1,Math.ceil(points.length/200));out.rCurve=[0,...points.filter((_,i)=>i%step===step-1||i===points.length-1)];
 }
 if(c.showMoney)out.netProfit=a.netProfit;
 return out;
}
