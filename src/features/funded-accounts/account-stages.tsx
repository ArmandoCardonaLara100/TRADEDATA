'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {ChartNoAxesCombined,MoreHorizontal,Pencil,RotateCcw,Trash2} from 'lucide-react';
import {CartesianGrid,Line,LineChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {Button,Empty,ErrorMessage,Field,Modal,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {axisMoney,formatDate as formatInstant,money,percent} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {localTradeDate} from '@/lib/trade-date';
import {accountsScopeKey} from '@/lib/scope';
import {headerFigures,stagePhase} from '@/lib/analytics/stages';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import {DrawdownChoice} from '@/components/drawdown-choice';
import {PhaseTimeline,PhaseReviewCard,AfterBurnPanel} from './phase-overview';
import {phaseLabel} from './phase-change';
import {BoundaryPicker,ChangePreview,PhaseTrades,confirmChange,phaseError,previewChange,type Boundary,type ChangeRequest} from './phase-change';
import type {getAccountStages,PhaseChange} from '@/lib/server/repository';
import type {AccountStage,DrawdownType,FirmTemplate,TradingAccount} from '@/types/trading';

type Data=Awaited<ReturnType<typeof getAccountStages>>;
type Ledger=Data['ledgers'][number];
type Translate=(key:MessageKey)=>string;
type FormMode={kind:'advance'|'funded'|'lost'|'start'|'edit'}|{kind:'withdraw'};

export function stageName(stage:string,t:Translate){
 const phase=stagePhase(stage);
 return phase!==null?fill(t('stages.phase'),{phase}):t(stage==='funded'?'stages.funded':'stages.breached');
}
/** How long the stages may take before the page offers to retry (spec 1.1). */
export const STAGES_TIMEOUT_MS=8000;
const nowLocal=()=>{const d=new Date(),pad=(n:number)=>String(n).padStart(2,'0');return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;};
const toInput=(wallClock:string)=>wallClock.slice(0,16).replace(' ','T');
const pct=(value:string|number|null)=>value===null||value===''?'':String(Number(value));
const signed=(value:number,currency:string)=>`${value>0?'+':''}${money(value,currency)}`;
const stageColor=(stage:string)=>stage==='funded'?'var(--profit)':stage==='breached'?'var(--loss)':'var(--primary)';

/** Pick the account to show: the single selected one, else the first with stages, else a challenge/funded one. */
function defaultAccount(accounts:TradingAccount[],scopeIds:string[]){
 if(scopeIds.length===1)return scopeIds[0];
 return (accounts.find(a=>a.activeStage)||accounts.find(a=>a.accountType==='challenge'||a.accountType==='funded')||accounts[0])?.id||'';
}

export function AccountStagesView(){
 const {accounts,scope,refresh,notify,timezone}=useWorkspace(),{t,language}=useLanguage();
 const locale=language==='es'?'es-MX':'en-US';
 const [accountId,setAccountId]=useState(()=>defaultAccount(accounts,scope.accountIds));
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[form,setForm]=useState<FormMode|null>(null),[undoing,setUndoing]=useState<PhaseChange|null>(null),[phaseFilter,setPhaseFilter]=useState<string|null>(null),[deleting,setDeleting]=useState<string|null>(null),[busy,setBusy]=useState(false);
 useEffect(()=>{const fromUrl=new URLSearchParams(window.location.search).get('account');if(fromUrl&&accounts.some(a=>a.id===fromUrl))setAccountId(fromUrl);},[accounts]);
 // One request at a time, newest wins: a slower answer for another account can never replace this one.
 // Without an answer in STAGES_TIMEOUT_MS the request is cancelled and the page offers to retry.
 const request=useRef(0),inFlight=useRef<AbortController|null>(null),[failed,setFailed]=useState(false);
 const load=useCallback(async()=>{
  if(!accountId)return;
  const id=++request.current;inFlight.current?.abort();const controller=new AbortController();inFlight.current=controller;
  let timedOut=false;const timer=setTimeout(()=>{timedOut=true;controller.abort();},STAGES_TIMEOUT_MS);
  setLoading(true);setError('');setFailed(false);
  try{
   const next=await api<Data>(`/api/accounts/${accountId}/stages?today=${localTradeDate()}`,{signal:controller.signal});
   if(id===request.current)setData(next);
  }catch(e){
   if(id!==request.current)return; // replaced by a newer request: its own result decides
   setFailed(true);if(!timedOut)setError(e instanceof DOMException&&e.name==='AbortError'?'':message(e));
  }finally{clearTimeout(timer);if(id===request.current){setLoading(false);inFlight.current=null;}}
 },[accountId]);
 // Leaving the page or switching accounts cancels what is still running.
 useEffect(()=>()=>{request.current++;inFlight.current?.abort();},[]);
 useEffect(()=>{setForm(null);setData(null);void load();const url=new URL(window.location.href);if(accountId){url.searchParams.set('account',accountId);window.history.replaceState(window.history.state,'',url);}},[accountId,load]);
 const after=async(text:string)=>{setForm(null);notify(text);await load();await refresh();};
 const formatDate=(wallClock:string)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${wallClock.slice(0,10)}T12:00:00Z`));
 if(!accounts.length)return <Panel tour="page-empty"><Empty title={t('stages.titleNone')} description={t('stages.noAccounts')}/></Panel>;
 const account=data?.account,currency=account?.currency||'USD';
 const picker=<label className="stages-account-picker" data-tour="stages-picker"><span>{t('stages.account')}</span><select className="filter-control" value={accountId} onChange={e=>setAccountId(e.target.value)}>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>;
 // Data for another account (a moment ago) is never shown for this one.
 if(!data||!account||account.id!==accountId)return <>{picker}{failed&&!loading?<Panel className="stages-failed"><div className="stages-failed-body" role="alert">
   <p>{t('stages.loadFailed')}{error&&<small>{error}</small>}</p><Button variant="secondary" onClick={()=>void load()}>{t('stages.retry')}</Button></div></Panel>:<StagesSkeleton label={t('common.loading')}/>}</>;

 const stages=data.stages,active=stages.find(s=>s.id===data.activeStageId)||null,ledger=data.ledgers.find(l=>l.stageId===active?.id)||null;
 // After the burn the trades count in no phase (spec C8): balance, result and rules are those of the phase that was burned.
 const shown=active?.stage==='breached'?stages.find(s=>s.stageOrder===active.stageOrder-1)??active:active,shownLedger=data.ledgers.find(l=>l.stageId===shown?.id)||ledger;
 const template=data.templates.find(tp=>tp.id===(active?.templateId||stages.find(s=>s.templateId)?.templateId));
 const next=data.next.find(s=>s!=='breached');
 const actionLabel=next?.startsWith('phase_')?fill(t('stages.advance'),{phase:stagePhase(next)!}):next==='funded'?fill(t('stages.toFunded'),{phase:stagePhase(active!.stage)!}):'';
 const canUndo=Boolean(active&&active.stageOrder>1&&!data.withdrawals.some(w=>w.stageId===active.id));
 const lostAt=active?.stage==='breached'?formatInstant(active.startsAt??active.startedAt,{timeZone:timezone,withTime:true}):'';
 const title=!active?t('stages.titleNone'):active.stage==='breached'?fill(t('phase.lostAt'),{date:lostAt}):active.stage==='funded'?t('stages.titleFunded'):fill(t(ledger?.target?.reached?'stages.titlePhaseReached':'stages.titlePhase'),{phase:stagePhase(active.stage)!});
 const program=template?`${template.firm} ${template.program}`:t(`account.type.${account.accountType||'unclassified'}` as MessageKey);

 async function undo(){setBusy(true);setError('');try{setUndoing(await previewChange(accountId,{action:'undo'}));}catch(e){setError(phaseError(e,t));}finally{setBusy(false);}}
 async function removeWithdrawal(id:string){setBusy(true);try{await api(`/api/withdrawals/${id}`,{method:'DELETE'});setDeleting(null);await after(t('stages.withdrawalDeleted'));}catch(e){setError(message(e));}finally{setBusy(false);}}

 return <>
  {picker}
  <div className="page-heading stages-heading"><div><div className="eyebrow">{fill(t('stages.eyebrow'),{name:account.name.toUpperCase(),program:program.toUpperCase(),size:money(Number(account.initialBalance),currency)})}</div><h1>{title}</h1></div>
   {active&&<div className="heading-actions">
    <StopTrackingMenu account={account} onStopped={text=>{notify(text);void load();void refresh();}}/>
    {canUndo&&<Button variant="ghost" loading={busy} onClick={()=>void undo()}><RotateCcw size={15}/>{t('stages.undo')}</Button>}
    {active.stage==='breached'&&<Button variant="ghost" onClick={()=>setForm({kind:'edit'})}><Pencil size={15}/>{t('phase.correct')}</Button>}
    {active.stage!=='breached'&&<Button variant="secondary" className="danger-outline" onClick={()=>setForm({kind:'lost'})}>{t('stages.markLost')}</Button>}
    {active.stage==='funded'?<Button onClick={()=>setForm({kind:'withdraw'})}>{t('stages.withdraw')}</Button>:next&&<Button onClick={()=>setForm({kind:next==='funded'?'funded':'advance'})}>{actionLabel}</Button>}
   </div>}
  </div>
  <ErrorMessage error={error||(failed&&!loading?t('stages.loadFailed'):'')}/>
  {!active?<Panel tour="page-empty">{account.accountType==='own_capital'||account.accountType==='demo'
   ?<Empty title={t('stages.titleNone')} description={t('stages.noneOwn')} action={<div className="empty-actions"><Button onClick={()=>setForm({kind:'start'})}>{t('stages.startFunded')}</Button><Link className="button secondary" href={`${SIMULATOR_HREF}?account=${account.id}`}>{t('stages.simulate')}</Link></div>}/>
   :<Empty title={t('stages.titleNone')} description={t('stages.noneText')} action={<Button onClick={()=>setForm({kind:'start'})}>{t('stages.start')}</Button>}/>}{form?.kind==='start'&&<div className="panel-body"><StageForm mode="start" data={data} onDone={()=>void after(t('stages.saved'))} onCancel={()=>setForm(null)}/></div>}</Panel>:<>
   <PhaseTimeline data={data} zone={timezone} currency={currency} selected={phaseFilter} onSelect={id=>{setPhaseFilter(id);document.getElementById('phase-trades')?.scrollIntoView({behavior:'smooth',block:'start'});}}/>
   <PhaseReviewCard data={data} zone={timezone} currency={currency} onDone={text=>void after(text)} onCorrect={()=>setForm({kind:'edit'})}/>
   <Banner active={active} ledger={ledger} actionLabel={actionLabel} t={t} formatDate={()=>lostAt}/>
   <FundedHeader active={active} ledger={ledger} currency={currency} t={t}/>
   <div className="stages-layout">
    <div className="stages-main">
     <div className="stages-cards">
      <div className="metric"><div className="metric-label">{t(shown!==active?'phase.finalBalance':'stages.balance')}</div><div className="metric-value">{money(shownLedger?.balance??Number(shown!.startingBalance),currency)}</div><div className="metric-detail">{fill(t('stages.startingBalance'),{value:money(Number(shown!.startingBalance),currency)})}</div></div>
      <div className="metric"><div className="metric-label">{shown!==active?phaseLabel(shown!.stage,t):t('stages.stageResult')}</div><div className={`metric-value ${(shownLedger?.net??0)>=0?'positive':'negative'}`}>{signed(shownLedger?.net??0,currency)}</div><div className="metric-detail">{fill(t('stages.stageResultDetail'),{count:shownLedger?.operations??0,pct:`${(shownLedger?.netPct??0)>0?'+':''}${percent(shownLedger?.netPct??0)}`})}</div></div>
      <div className="metric"><div className="metric-label">{t('stages.received')}</div><div className="metric-value positive">{money(data.withdrawn.received,currency)}</div><div className="metric-detail">{shown!.stage==='funded'&&shownLedger?.withdrawable!==null&&shownLedger?.withdrawable!==undefined&&shownLedger.withdrawable>0?fill(t('stages.withdrawable'),{value:money(shownLedger.withdrawable,currency),split:percent(Number(shown!.profitSplitPct),0)}):data.withdrawn.count?fill(t('stages.receivedDetail'),{count:data.withdrawn.count,gross:money(data.withdrawn.gross,currency)}):t('stages.noWithdrawals')}</div></div>
     </div>
     <Panel title={t('stages.chart')} actions={<span className="panel-note">{t('stages.chartNote')}</span>}><StageChart data={data} t={t} currency={currency}/></Panel>
     <Panel title={t('stages.history')} actions={<Link className="text-link" href={`/statistics?scope=${accountsScopeKey([account.id])}&stage=${active.id}`}><ChartNoAxesCombined size={14}/>{t('stages.statsLink')}</Link>}>
      <History data={data} t={t} currency={currency} formatDate={formatDate} onDelete={setDeleting}/>
     </Panel>
     <AfterBurnPanel data={data} accounts={accounts} zone={timezone} currency={currency} onDone={text=>void after(text)}/>
     <div id="phase-trades" data-tour="phase-trades"><PhaseTrades key={accountId} trades={data.trades} stages={stages} currency={currency} zone={timezone} onMoved={text=>void after(text)} choice={phaseFilter} onChoice={setPhaseFilter}/></div>
    </div>
    <aside className="stages-side">
     {form&&form.kind!=='start'&&<Panel className="stage-form-panel" title={form.kind==='withdraw'?t('stages.formWithdraw'):form.kind==='lost'?t('stages.formLost'):form.kind==='edit'?t(active.stage==='breached'?'phase.formCorrect':'stages.formEdit'):form.kind==='funded'?fill(t('stages.formFunded'),{phase:stagePhase(active.stage)!}):fill(t('stages.formAdvance'),{phase:stagePhase(next||'')??''})}>
      <div className="panel-body">{form.kind==='withdraw'?<WithdrawalForm data={data} active={active} ledger={ledger} onDone={()=>void after(t('stages.withdrawalSaved'))} onCancel={()=>setForm(null)}/>:<StageForm mode={form.kind} data={data} onDone={()=>void after(t(form.kind==='lost'?'stages.lostSaved':form.kind==='edit'?'stages.rulesSaved':'stages.saved'))} onCancel={()=>setForm(null)}/>}</div>
     </Panel>}
     {shown!==active?<FormerRules stage={shown!} t={t}/>:<RulesCard active={active} ledger={ledger} t={t} currency={currency} onEdit={()=>setForm({kind:'edit'})}/>}
    </aside>
   </div>
  </>}
  {undoing&&<ChangePreview accountId={accountId} request={{action:'undo'}} initial={undoing} currency={currency} onDone={()=>{setUndoing(null);void after(t('stages.undone'));}} onCancel={()=>setUndoing(null)}/>}
  <Modal open={Boolean(deleting)} onOpenChange={value=>{if(!value)setDeleting(null);}} title={t('stages.deleteWithdrawal')} description={t('stages.deleteWithdrawalConfirm')}><div className="dialog-actions"><Button variant="secondary" onClick={()=>setDeleting(null)}>{t('app.cancel')}</Button><Button variant="danger" loading={busy} onClick={()=>deleting&&void removeWithdrawal(deleting)}>{t('stages.deleteWithdrawal')}</Button></div></Modal>
 </>;
}

/** Where "Simular si pasaría un challenge" goes (the funding simulator replaces Monte Carlo in Part 3). */
const SIMULATOR_HREF='/funding-simulator';

/** Current phase, target and max-loss bars, today's daily room and minimum days (spec 2.1.4). Nothing live for a burned account. */
function FundedHeader({active,ledger,currency,t}:{active:AccountStage;ledger:Ledger|null;currency:string;t:Translate}){
 const f=headerFigures(active,ledger);if(!f)return null;
 const phase=active.stage==='funded'?t('stages.titleFunded'):fill(t('stages.titlePhase'),{phase:stagePhase(active.stage)!});
 return <section className="funded-header" data-tour="funded-header" aria-label={t('stages.headerLabel')}>
  <div className="funded-header-phase"><span className="eyebrow">{t('stages.headerPhase')}</span><strong>{phase}</strong></div>
  {f.target&&<div className="funded-bar target"><div className="funded-bar-top"><span>{t('stages.headerTarget')}</span><strong>{fill(t('stages.headerTargetValue'),{reached:percent(f.target.reachedPct,1),target:percent(f.target.targetPct)})}</strong></div>
   <div className="funded-track" role="progressbar" aria-label={t('stages.headerTarget')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(f.target.progressPct)}><span style={{width:`${f.target.progressPct}%`}}/></div></div>}
  <div className={`funded-bar loss${f.loss.usedPct>=80?' near':''}`}><div className="funded-bar-top"><span>{t('stages.headerLoss')}</span><strong>{fill(t('stages.headerLossValue'),{room:money(f.loss.room,currency)})}</strong></div>
   <div className="funded-track" role="progressbar" aria-label={t('stages.headerLoss')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(f.loss.usedPct)}><span style={{width:`${f.loss.usedPct}%`}}/></div></div>
  <div className="funded-header-facts">
   <div><span>{t('stages.headerDaily')}</span><strong>{f.dailyRoom===null?t('stages.headerNoDaily'):money(f.dailyRoom,currency)}</strong></div>
   {f.days&&<div><span>{t('stages.headerDays')}</span><strong className={f.days.met?'positive':undefined}>{fill(t('stages.headerDaysValue'),{done:f.days.done,required:f.days.required})}</strong></div>}
  </div>
 </section>;
}

function Banner({active,ledger,actionLabel,t,formatDate}:{active:AccountStage;ledger:Ledger|null;actionLabel:string;t:Translate;formatDate:(v:string)=>string}){
 if(active.stage==='breached')return <p className="stage-banner danger">{fill(t('stages.bannerBreached'),{date:formatDate(active.startedAt)})}</p>;
 if(ledger?.loss.breached)return <p className="stage-banner danger">{t('stages.bannerLimit')}</p>;
 if(active.stage==='funded')return <p className="stage-banner">{t('stages.bannerFunded')}</p>;
 if(ledger?.target?.reached&&actionLabel)return <p className="stage-banner">{fill(t('stages.bannerReached'),{reached:percent(ledger.target.reachedPct),target:percent(Number(ledger.target.targetPct)),action:actionLabel})}</p>;
 return null;
}

function StageChart({data,t,currency}:{data:Data;t:Translate;currency:string}){
 const {rows,starts}=useMemo(()=>{
  const rows:Record<string,number|string|null>[]=[],starts:{x:number;label:string;color:string}[]=[];
  for(const ledger of data.ledgers){
   const stage=data.stages.find(s=>s.id===ledger.stageId)!;
   // After the burn nothing is drawn: those trades count in no phase.
   if(stage.stage==='breached')continue;
   starts.push({x:rows.length,label:stageName(stage.stage,t),color:stageColor(stage.stage)});
   for(const point of ledger.points)rows.push({x:rows.length,label:point.label,[ledger.stageId]:point.balance});
  }
  return {rows,starts};
 },[data,t]);
 if(rows.length<=starts.length)return <Empty title={t('stages.chart')} description={t('stages.chartEmpty')}/>;
 return <div className="chart stage-chart" role="img" aria-label={t('stages.chart')}><ResponsiveContainer width="100%" height="100%"><LineChart data={rows} margin={{top:24,right:16,bottom:4,left:0}}>
  <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 5"/>
  <XAxis dataKey="x" type="number" domain={[0,Math.max(rows.length-1,1)]} hide/>
  <YAxis stroke="var(--text-faint)" fontSize={11} tickLine={false} axisLine={false} width={64} domain={['auto','auto']} tickFormatter={v=>axisMoney(Number(v),currency)}/>
  {starts.map(s=><ReferenceLine key={s.x} x={s.x} stroke="var(--border-strong)" strokeDasharray="3 4" label={{value:s.label,position:'insideTopLeft',fill:'var(--text-faint)',fontSize:11}}/>)}
  <ReferenceLine y={Number(data.stages[0]?.startingBalance)} stroke="var(--border-strong)" strokeDasharray="2 4"/>
  <Tooltip contentStyle={{background:'var(--surface-raised)',border:'1px solid var(--border)',borderRadius:10,fontSize:12,color:'var(--text)'}} labelFormatter={(_,payload)=>String(payload?.[0]?.payload?.label??'')} formatter={value=>money(Number(value),currency)}/>
  {data.ledgers.filter(l=>data.stages.find(s=>s.id===l.stageId)?.stage!=='breached').map(l=>{const stage=data.stages.find(s=>s.id===l.stageId)!;return <Line key={l.stageId} dataKey={l.stageId} name={stageName(stage.stage,t)} stroke={stageColor(stage.stage)} strokeWidth={2} dot={false} connectNulls isAnimationActive={false}/>;})}
 </LineChart></ResponsiveContainer></div>;
}

function History({data,t,currency,formatDate,onDelete}:{data:Data;t:Translate;currency:string;formatDate:(v:string)=>string;onDelete:(id:string)=>void}){
 type Item={at:string;text:string;color:string;withdrawalId?:string};
 const items:Item[]=[];
 data.stages.forEach((stage,index)=>{
  const previous=data.stages[index-1],previousLedger=previous&&data.ledgers.find(l=>l.stageId===previous.id);
  const balance=money(Number(stage.startingBalance),currency);
  const text=!previous?fill(t('stages.historyStart'),{stage:stageName(stage.stage,t),balance})
   :stage.stage==='breached'?fill(t('stages.historyLost'),{previous:stageName(previous.stage,t),result:signed(previousLedger?.net??0,currency),count:previousLedger?.operations??0})
   :fill(t('stages.historyMove'),{stage:stageName(stage.stage,t),balance,previous:stageName(previous.stage,t),result:signed(previousLedger?.net??0,currency),count:previousLedger?.operations??0});
  items.push({at:stage.startedAt,text,color:stageColor(stage.stage)});
 });
 for(const w of data.withdrawals){
  const stage=data.stages.find(s=>s.id===w.stageId),split=stage?.profitSplitPct;
  const head=split?fill(t('stages.historyWithdrawal'),{received:money(Number(w.amountReceived),currency),split:percent(Number(split)),gross:money(Number(w.grossProfitWithdrawn),currency)}):fill(t('stages.historyWithdrawalNoSplit'),{received:money(Number(w.amountReceived),currency),gross:money(Number(w.grossProfitWithdrawn),currency)});
  items.push({at:w.withdrawnAt,text:`${head} · ${fill(t(w.resetsBalance?'stages.historyReset':'stages.historyReduced'),{balance:money(Number(w.balanceAfter),currency)})}`,color:'var(--warning)',withdrawalId:w.id});
 }
 items.sort((a,b)=>b.at.localeCompare(a.at));
 return <ul className="stage-history">{items.map(item=><li key={`${item.at}-${item.text}`}><i style={{background:item.color}}/><span>{item.text}</span><time>{formatDate(item.at)}</time>{item.withdrawalId&&<button type="button" className="icon-button" aria-label={t('stages.deleteWithdrawal')} onClick={()=>onDelete(item.withdrawalId!)}><Trash2 size={14}/></button>}</li>)}</ul>;
}

/** final: the account was lost; its last phase's rules are shown without the daily and maximum-loss room still running. */
function RulesCard({active,ledger,t,currency,onEdit,title,editLabel,final=false}:{active:AccountStage;ledger:Ledger|null;t:Translate;currency:string;onEdit?:()=>void;title?:string;editLabel?:string;final?:boolean}){
 const rows:[string,string][]=[
  [t('stages.target'),active.profitTargetPct?`${percent(Number(active.profitTargetPct))}`:t('stages.noTarget')],
  [t('stages.maxLoss'),percent(Number(active.maxLossPct))],
  [t('stages.dailyLoss'),active.dailyLossPct?`${percent(Number(active.dailyLossPct))}${ledger?.daily&&!final?` · ${fill(t('stages.dailyLeft'),{value:money(Math.max(0,ledger.daily.room),currency)})}`:''}`:'—'],
  active.stage==='funded'&&active.profitSplitPct?[t('stages.split'),percent(Number(active.profitSplitPct))]:[t('stages.drawdown'),t(`account.drawdown.${active.drawdownType}` as MessageKey)],
 ];
 if(ledger&&active.stage!=='breached'&&!final)rows.push([t('stages.room'),fill(t('stages.roomValue'),{value:money(Math.max(0,ledger.loss.room),currency),pct:percent(ledger.loss.roomPctOfSize,1)})]);
 return <Panel className="stage-rules" tour="stage-rules" title={title??t('stages.rules')} actions={onEdit&&<button type="button" className="text-link" onClick={onEdit}><Pencil size={13}/>{editLabel??t('stages.editRules')}</button>}><dl className="stat-list">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><div style={{height:12}}/></Panel>;
}

/** A lost account's rules (spec 1.3): collapsed, as they were, with no live figures. */
function FormerRules({stage,t}:{stage:AccountStage;t:Translate}){
 const rows:[string,string][]=[
  [t('stages.target'),stage.profitTargetPct?percent(Number(stage.profitTargetPct)):t('stages.noTarget')],
  [t('stages.maxLoss'),percent(Number(stage.maxLossPct))],
  [t('stages.dailyLoss'),stage.dailyLossPct?percent(Number(stage.dailyLossPct)):'—'],
  [t('stages.drawdown'),t(`account.drawdown.${stage.drawdownType}` as MessageKey)],
  ...(stage.profitSplitPct?[[t('stages.split'),percent(Number(stage.profitSplitPct))] as [string,string]]:[]),
 ];
 return <details className="panel stage-rules former-rules"><summary><span>{t('stages.formerRules')}</span><small>{phaseLabel(stage.stage,t)}</small></summary>
  <p className="former-rules-note">{t('stages.formerRulesNote')}</p>
  <dl className="stat-list">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></details>;
}

/** Where a firm template's values come from, when they were checked, and what the source does not state. */
function TemplateSource({template,t}:{template:FirmTemplate;t:Translate}){
 return <div className="template-source">
  <p>{fill(t('stages.templateSource'),{source:template.sourceName||template.firm,date:template.verifiedOn?formatInstant(template.verifiedOn):'—'})}</p>
  {template.rulesNote&&<p className="muted">{template.rulesNote}</p>}
  {(template.unverified??[]).length>0&&<p className="template-unverified">{t('stages.templateUnverified')}</p>}
  <ul>{(template.sourceUrls??[]).map(u=><li key={u}><a className="text-link" href={u} target="_blank" rel="noopener noreferrer">{u.replace(/^https?:\/\//,'').replace(/\/$/,'')}</a></li>)}</ul>
 </div>;
}

type StageValues={stage:string;startedAt:string;startingBalance:string;profitTargetPct:string;maxLossPct:string;dailyLossPct:string;drawdownType:DrawdownType;minTradingDays:string;profitSplitPct:string;templateId:string;note:string};
/** Values for the next stage: the account's own rules first, then the chosen firm template. */
function prefill(target:string,data:Data,templateId:string,active:AccountStage|null):StageValues{
 const phase=stagePhase(target),template:FirmTemplate|undefined=data.templates.find(tp=>tp.id===templateId);
 const own=data.account.rules.find(r=>r.phaseNumber===(target==='funded'?null:phase)&&(target!=='funded'||data.account.accountType==='funded'));
 const fromTemplate=target==='funded'?template?.funded:phase?template?.phases[phase-1]:undefined;
 const base={stage:target,startedAt:nowLocal(),startingBalance:active?.startingBalance?String(Number(active.startingBalance)):String(Number(data.account.initialBalance)),templateId,note:''};
 if(target==='breached'&&active)return {...base,startingBalance:String(data.ledgers.find(l=>l.stageId===active.id)?.balance??Number(active.startingBalance)),profitTargetPct:'',maxLossPct:pct(active.maxLossPct),dailyLossPct:pct(active.dailyLossPct),drawdownType:active.drawdownType,minTradingDays:'',profitSplitPct:pct(active.profitSplitPct)};
 if(!templateId&&own)return {...base,profitTargetPct:target==='funded'?'':pct(own.profitTarget),maxLossPct:pct(own.maxLossLimit),dailyLossPct:pct(own.dailyLossLimit),drawdownType:own.drawdownType,minTradingDays:'',profitSplitPct:''};
 if(fromTemplate)return {...base,profitTargetPct:pct(fromTemplate.profitTargetPct),maxLossPct:pct(fromTemplate.maxLossPct),dailyLossPct:pct(fromTemplate.dailyLossPct),drawdownType:fromTemplate.drawdownType,minTradingDays:fromTemplate.minTradingDays==null?'':String(fromTemplate.minTradingDays),profitSplitPct:target==='funded'&&template?pct(template.funded.profitSplitPct):''};
 return {...base,profitTargetPct:'',maxLossPct:active?pct(active.maxLossPct):'',dailyLossPct:active?pct(active.dailyLossPct):'',drawdownType:active?.drawdownType||'static',minTradingDays:'',profitSplitPct:''};
}

function StageForm({mode,data,onDone,onCancel}:{mode:'advance'|'funded'|'lost'|'start'|'edit';data:Data;onDone:()=>void;onCancel:()=>void}){
 const {t}=useLanguage(),{timezone}=useWorkspace(),active=data.stages.find(s=>s.id===data.activeStageId)||null;
 const initialTarget=mode==='lost'?'breached':mode==='edit'?active!.stage:mode==='start'?(data.account.accountType==='funded'?'funded':`phase_${data.account.currentPhase||1}`):data.next.find(s=>s!=='breached')!;
 const firstTemplate=active?.templateId||'';
 const [values,setValues]=useState<StageValues>(()=>mode==='edit'&&active?{stage:active.stage,startedAt:toInput(active.startedAt),startingBalance:String(Number(active.startingBalance)),profitTargetPct:pct(active.profitTargetPct),maxLossPct:pct(active.maxLossPct),dailyLossPct:pct(active.dailyLossPct),drawdownType:active.drawdownType,minTradingDays:active.minTradingDays==null?'':String(active.minTradingDays),profitSplitPct:pct(active.profitSplitPct),templateId:active.templateId||'',note:active.note}:prefill(initialTarget,data,firstTemplate,active));
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState<{request:ChangeRequest;result:PhaseChange}|null>(null);
 // The first stage starts at a date; every other boundary is the trade that caused it, or a date typed by hand.
 const picks=mode!=='start'&&!(mode==='edit'&&active!.stageOrder===1),
  // Only trades of the phase that ends (spec 0.3); correcting a boundary may pick either side of it.
  allowed=mode==='edit'?[active?.id,data.stages.find(s=>s.stageOrder===(active?.stageOrder??0)-1)?.id]:[active?.id],
  pickable=data.trades.filter(tr=>tr.stageId!==null&&allowed.includes(tr.stageId)),anchor=mode==='edit'?active!.startedAfterTradeId??null:null;
 const exactStart=mode==='edit'?active!.startedAt.slice(0,19).replace(' ','T'):nowLocal();
 const [boundary,setBoundary]=useState<Boundary>({tradeId:anchor,manual:mode==='edit'&&!anchor,startedAt:exactStart});
 const ending=mode==='edit'?data.stages.find(s=>s.stageOrder===active!.stageOrder-1):active,endingPhase=ending?stagePhase(ending.stage):null;
 const set=(patch:Partial<StageValues>)=>setValues(v=>({...v,...patch}));
 const template=data.templates.find(tp=>tp.id===values.templateId);
 const showTarget=values.stage!=='funded'&&values.stage!=='breached',showSplit=values.stage==='funded',lost=values.stage==='breached';
 async function submit(event:FormEvent){
  event.preventDefault();setError('');
  if(picks&&!boundary.manual&&!boundary.tradeId){setError(t('phase.chooseFirst'));return;}
  setBusy(true);
  try{
   const startedAt=(picks?boundary.startedAt:mode==='edit'&&values.startedAt===toInput(active!.startedAt)?exactStart:values.startedAt).replace('T',' ');
   // An untouched boundary keeps its exact instant and its trade; only the rules change.
   const untouched=mode==='edit'&&(picks?(boundary.manual?!anchor&&boundary.startedAt===exactStart:boundary.tradeId===anchor):startedAt===exactStart.replace('T',' '));
   const {startedAt:_start,...rest}=values;void _start;
   const data_={...rest,minTradingDays:showTarget?values.minTradingDays:'',profitTargetPct:showTarget?values.profitTargetPct:'',profitSplitPct:showSplit?values.profitSplitPct:'',...(untouched?{}:picks&&!boundary.manual?{boundaryTradeId:boundary.tradeId}:{startedAt})};
   const request:ChangeRequest={action:mode==='start'||mode==='edit'?mode:'transition',data:data_};
   const result=await previewChange(data.account.id,request);
   if(untouched&&!result.moves.length){await confirmChange(data.account.id,request,result.token);onDone();}
   else setPreview({request,result});
  }catch(e){setError(phaseError(e,t));}finally{setBusy(false);}
 }
 const phaseOptions=Array.from({length:Math.max(data.phaseCount,1)},(_,i)=>`phase_${i+1}`);
 return <form className="form-stack stage-form" onSubmit={submit}>
  <ErrorMessage error={error}/>
  {!lost&&mode!=='edit'&&<p className="muted stage-form-intro">{fill(t('stages.prefilled'),{source:template?fill(t('stages.sourceTemplate'),{firm:template.firm,program:template.program}):t('stages.sourceAccount')})}</p>}
  {!lost&&mode!=='edit'&&<Field label={t('stages.template')} hint={template?t('stages.templateNote'):undefined}><select value={values.templateId} onChange={e=>setValues(v=>({...prefill(v.stage,data,e.target.value,active),startedAt:v.startedAt}))}><option value="">{t('stages.templateCustom')}</option>{data.templates.map(tp=><option key={tp.id} value={tp.id}>{tp.firm} · {tp.program}</option>)}</select></Field>}
  {!lost&&mode!=='edit'&&template&&<TemplateSource template={template} t={t}/>}
  {mode==='start'&&<Field label={t('stages.currentStage')}><select value={values.stage} onChange={e=>setValues(v=>({...prefill(e.target.value,data,v.templateId,active),startedAt:v.startedAt}))}>{[...phaseOptions,'funded'].map(s=><option key={s} value={s}>{stageName(s,t)}</option>)}</select></Field>}
  {picks?<BoundaryPicker question={lost?t('phase.askBurned'):endingPhase!==null?fill(t('phase.askPassed'),{phase:endingPhase}):t('phase.askStart')} trades={pickable} confirmText={t(lost?'phase.burnConfirm':'phase.passConfirm')} currency={data.account.currency} zone={timezone} value={boundary} onChange={setBoundary}/>
   :<Field label={t('stages.startDate')}><input type="datetime-local" required value={values.startedAt} onChange={e=>set({startedAt:e.target.value})}/></Field>}
  {!lost&&<>
   <Field label={t('stages.newStartingBalance')}><input type="number" required min="0.01" step="0.01" value={values.startingBalance} onChange={e=>set({startingBalance:e.target.value})}/></Field>
   <div className="form-grid">
    {showTarget&&<Field label={t('stages.targetField')}><input type="number" min="0.01" max="100" step="0.01" value={values.profitTargetPct} placeholder={t('stages.optional')} onChange={e=>set({profitTargetPct:e.target.value})}/></Field>}
    {showSplit&&<Field label={t('stages.splitField')} hint={template?.unverified?.includes('funded.profitSplitPct')?t('stages.unverifiedHint'):undefined}><input type="number" min="0.01" max="100" step="0.01" value={values.profitSplitPct} placeholder={t('stages.optional')} onChange={e=>set({profitSplitPct:e.target.value})}/></Field>}
    <Field label={t('stages.maxLossField')}><input type="number" required min="0.01" max="100" step="0.01" value={values.maxLossPct} onChange={e=>set({maxLossPct:e.target.value})}/></Field>
    <Field label={t('stages.dailyLossField')}><input type="number" min="0.01" max="100" step="0.01" value={values.dailyLossPct} placeholder={t('stages.optional')} onChange={e=>set({dailyLossPct:e.target.value})}/></Field>
    {showTarget&&<Field label={t('stages.minDaysField')} hint={t('stages.minDaysHint')}><input type="number" min="0" max="365" step="1" value={values.minTradingDays} placeholder={t('stages.optional')} onChange={e=>set({minTradingDays:e.target.value})}/></Field>}
   </div>
   <DrawdownChoice name="stage-drawdown" value={values.drawdownType} onChange={kind=>set({drawdownType:kind})}/>
   <div className="form-grid">
   </div>
  </>}
  {mode!=='edit'&&<Field label={t('stages.note')}><input maxLength={500} value={values.note} placeholder={t('stages.optional')} onChange={e=>set({note:e.target.value})}/></Field>}
  {mode!=='edit'&&mode!=='start'&&<p className="info-note">{t('stages.keepTrades')}</p>}
  <div className="dialog-actions"><Button type="button" variant="secondary" onClick={onCancel}>{t('app.cancel')}</Button><Button loading={busy} variant={lost&&mode!=='edit'?'danger':'primary'}>{t('phase.review')}</Button></div>
  {preview&&<ChangePreview accountId={data.account.id} request={preview.request} initial={preview.result} currency={data.account.currency} danger={lost&&mode!=='edit'} first={!picks} onDone={()=>{setPreview(null);onDone();}} onCancel={()=>setPreview(null)}/>}
 </form>;
}

function WithdrawalForm({data,active,ledger,onDone,onCancel}:{data:Data;active:AccountStage;ledger:Ledger|null;onDone:()=>void;onCancel:()=>void}){
 const {t}=useLanguage(),currency=data.account.currency,split=active.profitSplitPct?Number(active.profitSplitPct):null,profit=ledger?.profitAvailable??0;
 const template=data.templates.find(tp=>tp.id===active.templateId);
 const [values,setValues]=useState({withdrawnAt:nowLocal(),grossProfitWithdrawn:profit>0?profit.toFixed(2):'',amountReceived:profit>0?(split?profit*split/100:profit).toFixed(2):'',resetsBalance:template?template.funded.resetsBalance:true,note:''});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const after=values.resetsBalance?Number(active.startingBalance):(ledger?.balance??0)-Number(values.grossProfitWithdrawn||0);
 async function submit(event:FormEvent){
  event.preventDefault();setBusy(true);setError('');
  try{await api(`/api/accounts/${data.account.id}/withdrawals`,{method:'POST',body:JSON.stringify({...values,withdrawnAt:values.withdrawnAt.replace('T',' ')})});onDone();}
  catch(e){setError(message(e));}finally{setBusy(false);}
 }
 return <form className="form-stack stage-form" onSubmit={submit}>
  <ErrorMessage error={error}/>
  <p className="muted stage-form-intro">{split?fill(t('stages.withdrawIntro'),{profit:money(profit,currency),split:percent(Number(split)),received:money(profit*split/100,currency)}):fill(t('stages.withdrawIntroNoSplit'),{profit:money(profit,currency)})}</p>
  <Field label={t('stages.withdrawDate')}><input type="datetime-local" required value={values.withdrawnAt} onChange={e=>setValues(v=>({...v,withdrawnAt:e.target.value}))}/></Field>
  <Field label={`${t('stages.amountReceived')} (${currency})`}><input type="number" required min="0" step="0.01" value={values.amountReceived} onChange={e=>setValues(v=>({...v,amountReceived:e.target.value}))}/></Field>
  <Field label={`${t('stages.grossWithdrawn')} (${currency})`}><input type="number" required min="0.01" step="0.01" value={values.grossProfitWithdrawn} onChange={e=>setValues(v=>({...v,grossProfitWithdrawn:e.target.value,amountReceived:split&&e.target.value?(Number(e.target.value)*split/100).toFixed(2):v.amountReceived}))}/></Field>
  <label className="switch-row stage-reset"><span><strong>{t('stages.resets')}</strong><small>{t('stages.resetsHint')}</small></span><input type="checkbox" checked={values.resetsBalance} onChange={e=>setValues(v=>({...v,resetsBalance:e.target.checked}))}/></label>
  <Field label={t('stages.balanceAfter')}><output className="net-result-preview">{values.resetsBalance?fill(t('stages.balanceAfterReset'),{value:money(after,currency)}):money(after,currency)}</output></Field>
  <p className="info-note">{t('stages.keepTrades')}</p>
  <div className="dialog-actions"><Button type="button" variant="secondary" onClick={onCancel}>{t('app.cancel')}</Button><Button loading={busy}>{t('stages.confirm')}</Button></div>
 </form>;
}

const RETURN_TYPES=['demo','own_capital','challenge','funded','unclassified'] as const;
/** The ⋯ menu: "Dejar de seguir etapas" archives the phases (never deletes them); the account goes back to a type the user picks. */
function StopTrackingMenu({account,onStopped}:{account:TradingAccount;onStopped:(text:string)=>void}){
 const {t}=useLanguage(),[open,setOpen]=useState(false),[asking,setAsking]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const before=(account as TradingAccount&{typeBeforeStages?:string|null}).typeBeforeStages??null;
 const [type,setType]=useState<string>(before??'');
 useEffect(()=>{if(!open)return;const close=(e:MouseEvent|KeyboardEvent)=>{if(e instanceof KeyboardEvent?e.key==='Escape':!(e.target as Element).closest?.('.stage-menu'))setOpen(false);};
  document.addEventListener('mousedown',close);document.addEventListener('keydown',close);return ()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',close);};},[open]);
 async function stop(){setBusy(true);setError('');try{await api(`/api/accounts/${account.id}/stages/stop`,{method:'POST',body:JSON.stringify({accountType:type})});setAsking(false);onStopped(t('stages.stopped'));}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <div className="stage-menu">
  <Button variant="ghost" className="icon-only" aria-label={t('stages.moreActions')} aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><MoreHorizontal size={18}/></Button>
  {open&&<div className="stage-menu-list" role="menu"><button type="button" role="menuitem" onClick={()=>{setOpen(false);setType(before??'');setError('');setAsking(true);}}>{t('stages.stopTracking')}</button></div>}
  {asking&&<Modal open onOpenChange={v=>{if(!v&&!busy)setAsking(false);}} title={t('stages.stopTracking')} description={t('stages.stopText')}>
   <div className="form-stack"><ErrorMessage error={error}/>
    <p className="stop-keep"><strong>{t('stages.stopKeep')}</strong></p>
    <Field label={t('stages.stopType')} hint={before?undefined:t('stages.stopUnknown')}><select className="filter-control" value={type} onChange={e=>setType(e.target.value)}>
     {!before&&<option value="" disabled>{t('stages.stopChoose')}</option>}
     {RETURN_TYPES.map(k=><option key={k} value={k}>{t(`account.type.${k}` as MessageKey)}{k===before?` · ${t('stages.stopBefore')}`:''}</option>)}</select></Field></div>
   <div className="dialog-actions"><Button variant="secondary" disabled={busy} onClick={()=>setAsking(false)}>{t('app.cancel')}</Button><Button variant="danger" loading={busy} disabled={!type} onClick={()=>void stop()}>{t('stages.stopTracking')}</Button></div>
  </Modal>}
 </div>;
}

/** Placeholder with the page's own shape (heading, timeline, cards, chart, rules) while the stages load. */
function StagesSkeleton({label}:{label:string}){
 return <div className="stages-skeleton" role="status" aria-live="polite" aria-label={label}>
  <span className="skeleton" style={{width:220,height:12}}/><span className="skeleton" style={{width:'48%',height:30,marginTop:10}}/>
  <div className="stages-skeleton-row">{[0,1,2].map(i=><div key={i} className="stages-skeleton-card"><span className="skeleton" style={{width:'40%'}}/><span className="skeleton" style={{width:'70%'}}/><span className="skeleton" style={{width:'55%'}}/></div>)}</div>
  <div className="stages-skeleton-layout"><div className="stages-skeleton-card tall"><span className="skeleton" style={{width:'30%'}}/><span className="skeleton block"/></div><div className="stages-skeleton-card tall"><span className="skeleton" style={{width:'50%'}}/>{[0,1,2,3].map(i=><span key={i} className="skeleton"/>)}</div></div>
 </div>;
}
