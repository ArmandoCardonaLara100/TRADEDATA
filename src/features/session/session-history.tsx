'use client';
import {useCallback,useEffect,useState} from 'react';
import {useTemplateText} from './use-template-text';
import Link from 'next/link';
import {CalendarDays,ChevronLeft,ChevronRight,Pencil,Search,Trash2} from 'lucide-react';
import {Button,Empty,ErrorMessage,Field,Modal,PageHeading,Panel} from '@/components/ui';
import {InstrumentIcon,InstrumentLabel} from '@/components/instrument-icon';
import {api,message} from '@/lib/client';
import {formatR,signedMoney} from '@/lib/format';
import {OPEN_SESSION_MODAL} from './session-data';
import {AccountDialog} from '@/features/workspace/account-dialog';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDot,fill} from '@/features/workspace/account-scope';
import type {DraftInstrument,Market,SessionSummary,Trade,TradingSession} from '@/types/trading';
import {InstrumentsReadView,SessionInstrumentsEditor} from './session-instruments';
import {BlockForm} from './blocks';
import type {SessionDetailData} from './post-market';
import {legacyTemplate} from '@/lib/session-templates';

const MARKETS:Market[]=['asia','london','new_york'];
type ListResult={sessions:SessionSummary[];total:number;page:number;pageSize:number};
type Detail=SessionDetailData;

/** Long local date for a YYYY-MM-DD day, never shifted by the browser timezone. */
export function useDayLabel(){
 const {language}=useLanguage();
 return useCallback((day:string,style:'long'|'short'='long')=>{const [y,m,d]=day.split('-').map(Number);return new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{weekday:style,day:'numeric',month:style==='long'?'long':'short',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,d)));},[language]);
}

export function SessionHistory(){
 const {t}=useLanguage(),dayLabel=useDayLabel(),{accounts}=useWorkspace(),[newAccount,setNewAccount]=useState(false);
 const [q,setQ]=useState(''),[query,setQuery]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[page,setPage]=useState(1),[onlyAccount,setOnlyAccount]=useState(''),[onlyBroken,setOnlyBroken]=useState(false);
 const [data,setData]=useState<ListResult|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[openId,setOpenId]=useState<string|null>(null);
 useEffect(()=>{const id=new URLSearchParams(window.location.search).get('open');if(id&&/^[0-9a-f-]{36}$/i.test(id))setOpenId(id);},[]);
 useEffect(()=>{const timer=setTimeout(()=>{setQuery(q);setPage(1);},250);return ()=>clearTimeout(timer);},[q]);
 const load=useCallback(async(signal?:AbortSignal)=>{setBusy(true);try{setData(await api<ListResult>(`/api/sessions?${new URLSearchParams({q:query,from,to,page:String(page),...(onlyAccount?{account:onlyAccount}:{}),...(onlyBroken?{broken:'1'}:{})})}`,{signal}));setError('');}catch(e){if(!signal?.aborted)setError(message(e));}finally{if(!signal?.aborted)setBusy(false);}},[query,from,to,page,onlyAccount,onlyBroken]);
 useEffect(()=>{const abort=new AbortController();void load(abort.signal);return ()=>abort.abort();},[load]);
 const filtered=Boolean(query||from||to||onlyAccount||onlyBroken),pages=Math.max(1,Math.ceil((data?.total||0)/(data?.pageSize||20)));
 return <>
  <PageHeading eyebrow={t('sessions.eyebrow')} title={t('sessions.title')} description={t('sessions.description')} actions={<span data-tour="session-templates"><Link className="button secondary" href="/sessions/templates">{t('templates.myFormat')}</Link></span>}/>
  <Panel>
   <div className="journal-toolbar">
    <label className="search-box"><Search size={16}/><span className="sr-only">{t('sessions.search')}</span><input className="filter-control" placeholder={t('sessions.search')} value={q} onChange={e=>setQ(e.target.value)}/></label>
    <label className="date-filter"><span>{t('sessions.from')}</span><input className="filter-control" type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></label>
    <label className="date-filter"><span>{t('sessions.to')}</span><input className="filter-control" type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1);}}/></label>
    {accounts.length>1&&<select className="filter-control" aria-label={t('sessions.accountFilter')} value={onlyAccount} onChange={e=>{setOnlyAccount(e.target.value);setPage(1);}}><option value="">{t('sessions.allAccounts')}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>}
    <label className="check-filter"><input type="checkbox" checked={onlyBroken} onChange={e=>{setOnlyBroken(e.target.checked);setPage(1);}}/>{t('sessions.onlyBroken')}</label>
    {filtered&&<Button variant="ghost" onClick={()=>{setQ('');setFrom('');setTo('');setOnlyAccount('');setOnlyBroken(false);setPage(1);}}>{t('sessions.clear')}</Button>}
   </div>
   <ErrorMessage error={error}/>
   {!data&&busy&&<p className="table-status" role="status">{t('sessions.loading')}</p>}
   {data&&!data.sessions.length&&(filtered?<Empty title={t('sessions.noMatches')} description=""/>
    :<Empty title={t('sessions.emptyTitle')} description={accounts.length?t('sessions.emptyBody'):`${t('sessions.emptyBody')} ${t('sessions.needAccount')}`} action={<div className="inline-actions">
     {accounts.length?<Button onClick={()=>window.dispatchEvent(new Event(OPEN_SESSION_MODAL))}>{t('sessions.startFirst')}</Button>:<Button onClick={()=>setNewAccount(true)}>{t('sessions.createAccount')}</Button>}
     <Link className="button secondary" href="/sessions/templates">{t('sessions.viewFormat')}</Link></div>}/>)}
   {data&&data.sessions.length>0&&<ul className="session-history" data-tour="session-history">{data.sessions.map(s=>{
    const checked=s.rulesChecked??0,broken=s.rulesBroken??[],names=s.accounts.map(x=>accounts.find(a=>a.id===x.accountId)?.name).filter(Boolean);
    return <li key={s.id}><article className={`session-card${broken.length?' has-broken':''}`}>
     <button type="button" className="session-card-main" onClick={()=>setOpenId(s.id)}>
      <div className="session-card-date"><strong>{dayLabel(s.localDate)}</strong><SessionStatusBadge session={s}/></div>
      {names.length>0&&<div className="session-card-accounts">{names.join(' · ')}</div>}
      <p className="session-card-text">{s.intention||s.scenarios||s.notes||'—'}</p>
      {checked>0&&<p className={`session-card-rules${broken.length?' broken':''}`}>{fill(t('sessions.rulesRespected'),{kept:checked-broken.length,total:checked})}{broken.length>0&&<span> · {fill(t('sessions.brokenRules'),{rules:broken.map(r=>t(`rule.name.${r}` as MessageKey)).join(', ')})}</span>}</p>}
      {(s.emotional!==null||(s.executionRating??null)!==null)&&<p className="session-card-mood">{[s.emotional!==null?fill(t('sessions.mood'),{value:s.emotional}):null,s.executionRating!=null?fill(t('sessions.score'),{value:s.executionRating}):null].filter(Boolean).join(' · ')}</p>}
      <div className="session-card-result"><span>{s.ideas?fill(t('sessions.trades'),{count:s.ideas}):t('sessions.noTrades')}</span><span className="session-card-numbers">{s.netUsd!==null&&<strong className={s.netUsd>0?'positive':s.netUsd<0?'negative':''}>{signedMoney(s.netUsd,'USD')}</strong>}{s.totalR!=null&&<span className={s.totalR>0?'positive':s.totalR<0?'negative':''}>{fill(t('sessions.dayR'),{r:formatR(s.totalR)})}</span>}</span></div>
     </button>
     <Link className="text-link session-card-calendar" href={`/calendar?month=${s.localDate.slice(0,7)}&day=${s.localDate}`}>{t('sessions.inCalendar')}</Link>
    </article></li>;})}</ul>}
  <AccountDialog key={`new-${String(newAccount)}`} open={newAccount} onOpenChange={setNewAccount}/>
   {data&&data.total>0&&<div className="table-footer"><span>{fill(t('sessions.count'),{count:data.total})}</span><div className="pagination"><button className="icon-button" aria-label={t('journal.previousPage')} disabled={page===1||busy} onClick={()=>setPage(page-1)}><ChevronLeft size={17}/></button><span>{fill(t('journal.page'),{page:String(page),pages:String(pages)})}</span><button className="icon-button" aria-label={t('journal.nextPage')} disabled={page>=pages||busy} onClick={()=>setPage(page+1)}><ChevronRight size={17}/></button></div></div>}
  </Panel>
  {openId&&<SessionDetail id={openId} onClose={()=>setOpenId(null)} onChanged={()=>void load()}/>}
 </>;
}

/** Premarket content: markets, state, intention, instruments, scenarios, notes and chart. */
export function PremarketSummary({session,screenshotSrc}:{session:TradingSession;screenshotSrc?:string}){
 const {t}=useLanguage();
 const states=(['rest','focus','emotional'] as const).filter(k=>session[k]!==null);
 return <div className="premarket-summary">
  {(session.markets.length>0||states.length>0)&&<dl className="premarket-facts">
   {session.markets.length>0&&<div><dt>{t('sessions.markets')}</dt><dd>{session.markets.map(m=>t(`session.market.${m}` as MessageKey)).join(' · ')}</dd></div>}
   {states.map(k=><div key={k}><dt>{t(`session.${k}` as MessageKey)}</dt><dd>{session[k]}/5</dd></div>)}
  </dl>}
  {session.intention&&<p className="premarket-intention">“{session.intention}”</p>}
  {session.instruments.length>0&&<section><h3>{t('sessions.instrumentsTitle')}</h3><InstrumentsReadView value={session.instruments}/></section>}
  {session.scenarios&&<section><h3>{t('sessions.scenarios')}</h3><p className="premarket-text">{session.scenarios}</p></section>}
  {session.notes&&<section><h3>{t('sessions.premarketNotes')}</h3><p className="premarket-text">{session.notes}</p></section>}
  {session.hasScreenshot&&<section><h3>{t('sessions.screenshot')}</h3>{/* eslint-disable-next-line @next/next/no-img-element */}<img className="premarket-image" src={screenshotSrc??`/api/sessions/${session.id}/screenshot`} alt={t('sessions.screenshot')} loading="lazy"/></section>}
 </div>;
}

function SessionDetail({id,onClose,onChanged}:{id:string;onClose:()=>void;onChanged:()=>void}){
 const {t,language}=useLanguage(),{accounts,notify,refresh}=useWorkspace(),dayLabel=useDayLabel();
 const tx=useTemplateText(),[tab,setTab]=useState<'pre'|'overview'|'post'>('pre'),[detail,setDetail]=useState<Detail|null>(null),[error,setError]=useState(''),[editing,setEditing]=useState(false),[deleting,setDeleting]=useState(false),[busy,setBusy]=useState(false);
 useEffect(()=>{const abort=new AbortController();api<Detail>(`/api/sessions/${id}`,{signal:abort.signal}).then(setDetail).catch(e=>{if(!abort.signal.aborted)setError(message(e));});return ()=>abort.abort();},[id]);
 const time=(iso:string)=>new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{hour:'2-digit',minute:'2-digit'}).format(new Date(iso));
 async function remove(){setBusy(true);setError('');try{await api(`/api/sessions/${id}`,{method:'DELETE'});notify(t('sessions.deleted'));await refresh();onChanged();onClose();}catch(e){setError(message(e));}finally{setBusy(false);}}
 if(!detail)return <Modal open onOpenChange={v=>{if(!v)onClose();}} title={t('sessions.title')}>{error?<ErrorMessage error={error}/>:<p className="table-status" role="status">{t('sessions.loading')}</p>}</Modal>;
 const {session,trades}=detail,byIdea=new Map<string,Trade[]>();
 for(const tr of trades)byIdea.set(tr.ideaId,[...(byIdea.get(tr.ideaId)||[]),tr]);
 return <>
  <Modal open={!editing&&!deleting} onOpenChange={v=>{if(!v)onClose();}} title={fill(t('sessions.detailTitle'),{date:dayLabel(session.localDate)})} description={`${t('sessions.started')} ${time(session.startedAt)}${session.endedAt?` · ${t('sessions.ended')} ${time(session.endedAt)}`:` · ${t('sessions.open')}`}`} wide>
   <ErrorMessage error={error}/>
   <div className="session-detail-head"><SessionStatusBadge session={session}/>{session.template&&<span className="muted">{tx(session.template.name)}</span>}</div>
   <div className="segmented session-tabs" role="tablist">{(['pre','overview','post'] as const).map(k=><button key={k} type="button" role="tab" aria-selected={tab===k} className={tab===k?'selected':''} onClick={()=>setTab(k)}>{t(`sessions.tab.${k}` as MessageKey)}</button>)}</div>
   {tab==='pre'&&<SessionAnswers detail={detail} stage="pre"/>}
   {tab==='post'&&(session.endedAt?<><SessionAnswers detail={detail} stage="post"/>{!session.postCompletedAt&&<Link className="button primary full-width" href={`/sessions/${session.id}/review`}>{t('templates.completePost')}</Link>}</>:<p className="muted">{t('templates.postAfterClose')}</p>)}
   {tab==='overview'&&<section className="session-detail-trades"><h3>{t('sessions.tradesTitle')}</h3>
    {!trades.length?<p className="muted">{t('sessions.noTrades')}</p>:<ul>{[...byIdea.values()].map(list=>{const first=list[0];return <li key={first.ideaId}>
     <span className="inline-instrument"><InstrumentIcon instrumentId={first.instrumentId} symbol={first.symbol} size={20}/><strong>{first.symbol}</strong></span>
     <span className="muted">{[first.direction?t(`journal.${first.direction}`):null,first.tradeTime?.slice(0,5),first.strategy].filter(Boolean).join(' · ')}</span>
     <span className="session-trade-accounts">{list.map(e=>{const owner=accounts.find(a=>a.id===e.accountId);return <span key={e.id} className={e.pnl===null?'muted':Number(e.pnl)>=0?'positive':'negative'}><AccountDot color={owner?.color||''}/>{e.pnl===null?'—':signedMoney(Number(e.pnl),owner?.currency||'USD')}</span>;})}</span>
    </li>;})}</ul>}
   </section>}
   <div className="dialog-actions spread"><Button variant="ghost" onClick={()=>setDeleting(true)}><Trash2 size={15}/>{t('sessions.delete')}</Button><div className="trade-detail-actions"><Link className="button secondary" href={`/calendar?month=${session.localDate.slice(0,7)}&day=${session.localDate}`}><CalendarDays size={15}/>{t('sessions.viewCalendar')}</Link><Button onClick={()=>setEditing(true)}><Pencil size={15}/>{t('sessions.edit')}</Button></div></div>
  </Modal>
  {editing&&<SessionEditor session={session} onClose={()=>setEditing(false)} onSaved={next=>{setDetail(next);setEditing(false);onChanged();notify(t('sessions.saved'));}}/>}
  <Modal open={deleting} onOpenChange={setDeleting} title={t('sessions.deleteTitle')} description={t(session.endedAt?'sessions.deleteText':'sessions.deleteOpenText')}><ErrorMessage error={error}/><div className="dialog-actions"><Button variant="secondary" onClick={()=>setDeleting(false)}>{t('sessions.keep')}</Button><Button variant="danger" loading={busy} onClick={()=>void remove()}>{t('sessions.delete')}</Button></div></Modal>
 </>;
}

function SessionEditor({session,onClose,onSaved}:{session:TradingSession;onClose:()=>void;onSaved:(d:Detail)=>void}){
 const {t}=useLanguage();
 const [markets,setMarkets]=useState<Market[]>(session.markets),[instruments,setInstruments]=useState<DraftInstrument[]>(session.instruments);
 const [form,setForm]=useState({intention:session.intention,scenarios:session.scenarios,notes:session.notes,followedPlan:session.followedPlan,wentWell:session.wentWell,toImprove:session.toImprove});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(){setBusy(true);setError('');try{
  const body={markets,instruments,intention:form.intention,scenarios:form.scenarios,notes:form.notes,...(session.endedAt?{followedPlan:form.followedPlan,wentWell:form.wentWell,toImprove:form.toImprove}:{})};
  onSaved(await api<Detail>(`/api/sessions/${session.id}`,{method:'PATCH',body:JSON.stringify(body)}));
 }catch(e){setError(message(e));}finally{setBusy(false);}}
 return <Modal open onOpenChange={v=>{if(!v&&!busy)onClose();}} title={t('sessions.edit')} wide>
  <div className="form-stack">
   <ErrorMessage error={error}/>
   <fieldset className="session-fieldset"><legend>{t('sessions.markets')}</legend><div className="choice-row">{MARKETS.map(m=><button type="button" key={m} aria-pressed={markets.includes(m)} className={`choice ${markets.includes(m)?'selected':''}`} onClick={()=>setMarkets(c=>c.includes(m)?c.filter(x=>x!==m):[...c,m])}>{t(`session.market.${m}` as MessageKey)}</button>)}</div></fieldset>
   <Field label={t('sessions.intention')}><input maxLength={300} value={form.intention} onChange={e=>setForm(f=>({...f,intention:e.target.value}))}/></Field>
   <SessionInstrumentsEditor value={instruments} onChange={setInstruments}/>
   <Field label={t('sessions.scenarios')} hint={t('sessions.scenariosHint')}><textarea rows={3} maxLength={3000} value={form.scenarios} onChange={e=>setForm(f=>({...f,scenarios:e.target.value}))}/></Field>
   <Field label={t('sessions.premarketNotes')}><textarea rows={4} maxLength={5000} value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))}/></Field>
   {session.endedAt&&<>
    <Field label={t('sessions.followedPlan')}><select value={form.followedPlan||''} onChange={e=>setForm(f=>({...f,followedPlan:(e.target.value||null) as TradingSession['followedPlan']}))}><option value="">{t('sessions.none')}</option>{(['yes','partially','no'] as const).map(v=><option key={v} value={v}>{t(`session.followed.${v}` as MessageKey)}</option>)}</select></Field>
    <Field label={t('sessions.wentWell')}><textarea rows={2} maxLength={3000} value={form.wentWell} onChange={e=>setForm(f=>({...f,wentWell:e.target.value}))}/></Field>
    <Field label={t('sessions.toImprove')}><textarea rows={2} maxLength={3000} value={form.toImprove} onChange={e=>setForm(f=>({...f,toImprove:e.target.value}))}/></Field>
   </>}
   <div className="dialog-actions"><Button type="button" variant="secondary" disabled={busy} onClick={onClose}>{t('app.cancel')}</Button><Button type="button" loading={busy} onClick={()=>void save()}>{t('journal.saveChanges')}</Button></div>
  </div>
 </Modal>;
}


/** Status of a session: pre-market completed (trading), session completed, or post-market completed. */
export function SessionStatusBadge({session}:{session:TradingSession}){
 const {t}=useLanguage(),status=session.status??(session.endedAt?'session_completed':'premarket_completed');
 return <span className={`session-status ${status}`}>{t(`sessions.status.${status}` as MessageKey)}</span>;
}

/** Read-only answers of one stage, in the template the session used. */
export function SessionAnswers({detail,stage,screenshotSrc}:{detail:SessionDetailData;stage:'pre'|'post';screenshotSrc?:string}){
 const {language,t}=useLanguage(),{scopedAccounts,accounts}=useWorkspace(),s=detail.session,blocks=(s.template??legacyTemplate(language==='es'?'es':'en'))[stage];
 // Sessions started with an editable plan also show it, as it was that day.
 const plan=stage==='pre'&&s.template?.plan?.length?<section className="session-plan-read"><h3 className="block-section-title"><span>{t('session.stepPlan')}</span></h3>
  <BlockForm blocks={s.template.plan} mode="read" answers={s.planAnswers||{}} columns={{}} accountNames={Object.fromEntries(accounts.map(a=>[a.id,a.name]))}/></section>:null;
 return <>{plan}<BlockForm blocks={blocks} mode="read" answers={(stage==='pre'?s.preAnswers:s.postAnswers)||{}} screenshotSrc={screenshotSrc??`/api/sessions/${s.id}/screenshot`}
  columns={{markets:s.markets,state:{rest:s.rest,focus:s.focus,emotional:s.emotional},instruments:s.instruments,notes:s.notes,scenarios:s.scenarios,hasScreenshot:s.hasScreenshot,
   followed_plan:s.followedPlan,execution:s.executionRating??null,went_well:s.wentWell,to_improve:s.toImprove,lesson:s.lesson}}
  auto={{performance:detail.performance,violations:detail.violations,confirm:detail.confirm,trades:detail.trades,currency:scopedAccounts[0]?.currency||'USD',startedAt:s.startedAt,endedAt:s.endedAt}} biasInstruments={s.instruments}/></>;
}
