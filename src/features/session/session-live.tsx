'use client';
import {useEffect,useMemo,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {PlayCircle,Plus,TriangleAlert} from 'lucide-react';
import {Button,Empty,ErrorMessage,Field,Modal,PageHeading,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {money,number,formatR} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {localTradeDate} from '@/lib/trade-date';
import {D} from '@/lib/calculations/decimal';
import {executionR,ideaOutcome} from '@/lib/analytics/multi-account';
import {defaultPointValue,normalizeRules,normalizeSymbol,plannedRewardRisk,resultAmount,riskOfLots,suggestLots,type SessionResult,type SessionRules} from '@/lib/analytics/session';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDot,AccountDots,fill} from '@/features/workspace/account-scope';
import type {Trade,TradingAccount,TradingSession} from '@/types/trading';
import {OPEN_SESSION_MODAL,localTime,marketLabel,useSessionData,type SessionData} from './session-data';
import {InstrumentIcon} from '@/components/instrument-icon';
import {InstrumentBrowser} from '@/features/instruments/instrument-picker';
import {useTemplateText} from './use-template-text';
import {itemsToConfirm,type LossHit} from '@/lib/session-plan';

type Translate=(key:MessageKey)=>string;
const signed=(value:number,currency='USD')=>`${value>0?'+':''}${money(value,currency)}`;
const signedR=(value:number|null)=>value===null?'—':`${formatR(value)}`;

/** Point value for an instrument: the user's saved spec, else a known default. */
function pointValueFor(symbol:string,entry:number|null,specs:SessionData['specs']){
 const spec=specs.find(s=>s.symbol===normalizeSymbol(symbol));
 return spec?{value:Number(spec.pointValue),step:Number(spec.lotStep),saved:true}:{value:defaultPointValue(symbol,entry),step:0.01,saved:false};
}

export function SessionLive(){
 const {accounts,refresh,notify}=useWorkspace(),{t}=useLanguage();
 const {data,error,reload,loading}=useSessionData();
 const [closing,setClosing]=useState(false),[discarding,setDiscarding]=useState(false),[busy,setBusy]=useState(false),[actionError,setActionError]=useState('');
 const after=async(text:string)=>{notify(text);await reload();await refresh();};
 if(!data)return <><PageHeading eyebrow={t('session.breadcrumb').toUpperCase()} title={t('session.liveTitle')}/><ErrorMessage error={error}/>{loading&&<p className="table-status" role="status">{t('common.loading')}</p>}</>;
 const session=data.session;
 if(!session)return <>
  <PageHeading eyebrow={t('session.breadcrumb').toUpperCase()} title={t('session.liveTitle')}/>
  <Panel><Empty icon={<PlayCircle size={26}/>} title={t('session.none')} description={t('session.noneText')} action={<Button onClick={()=>window.dispatchEvent(new Event(OPEN_SESSION_MODAL))}>{t('session.start')}</Button>}/></Panel>
  <RecentSessions data={data} t={t}/>
 </>;
 const rules=normalizeRules(session.rules),status=data.status!,sessionAccounts=accounts.filter(a=>session.accounts.some(s=>s.accountId===a.id));
 async function discard(){setBusy(true);setActionError('');try{await api(`/api/sessions/${session!.id}`,{method:'DELETE'});setDiscarding(false);await after(t('session.discarded'));}catch(e){setActionError(message(e));}finally{setBusy(false);}}
 return <>
  <div className="page-heading"><div><div className="eyebrow live-eyebrow"><i/>{fill(t('session.liveEyebrow'),{markets:session.markets.map(m=>t(`session.market.${m}` as MessageKey)).join(' + ')||'—'}).toUpperCase()}</div><h1>{t('session.liveTitle')}</h1></div>
   <div className="heading-actions">{!data.trades.length&&<Button variant="ghost" onClick={()=>setDiscarding(true)}>{t('session.discard')}</Button>}<Button variant="secondary" className={closing?'':'danger-outline'} onClick={()=>setClosing(c=>!c)}>{closing?t('session.keepTrading'):t('session.close')}</Button></div></div>
  <ErrorMessage error={actionError||error}/>
  {status.violations.length>0&&<div className="session-warnings" role="alert"><TriangleAlert size={16}/><ul>{[...new Map(status.violations.map(v=>[`${v.rule}:${v.detail}`,v])).values()].map(v=><li key={`${v.rule}-${v.detail}`}>{fill(t(`session.ruleWarning.${v.rule}` as MessageKey),{value:v.detail})}</li>)}</ul></div>}
  <LossAlert sessionId={session.id} hits={data.lossAlerts||[]} onClose={()=>setClosing(true)} t={t}/>
  {!status.violations.length&&status.shouldStop&&<div className="session-warnings neutral" role="status"><TriangleAlert size={16}/><span>{t('session.ruleWarning.maxTrades')}</span></div>}
  <div className="session-layout">
   <div className="session-main">
    {closing&&<CloseSession session={session} onDone={()=>void after(t('session.closed')).then(()=>setClosing(false))}/>}
    <div className="session-cards">
     <div className="metric"><div className="metric-label">{t('session.trades')}</div><div className="metric-value">{rules.maxTrades.enabled?fill(t('session.tradesOf'),{count:status.ideas,max:rules.maxTrades.value}):status.ideas}</div>{rules.maxTrades.enabled&&<div className="progress-track session-progress"><div style={{width:`${Math.min(100,status.ideas/rules.maxTrades.value*100)}%`}} className={status.ideas>=rules.maxTrades.value?'full':''}/></div>}</div>
     <div className="metric"><div className="metric-label">{t('session.result')}</div><div className={`metric-value ${(status.summary.net.r??status.summary.net.usd)>=0?'positive':'negative'}`}>{status.summary.net.r===null?signed(status.summary.net.usd):signedR(status.summary.net.r)}</div><div className="metric-detail">{fill(t('session.resultDetail'),{usd:signed(status.summary.net.usd)})}</div></div>
     <NextNews data={data} buffer={rules.newsBufferMin.enabled?rules.newsBufferMin.value:15} t={t}/>
    </div>
    <PlanCard session={session} rules={rules} t={t}/>
    <SessionTrades data={data} accounts={accounts} t={t} onChanged={()=>void after(t('session.closedTrade'))}/>
   </div>
   <aside className="session-side"><RecordTrade data={data} session={session} rules={rules} accounts={sessionAccounts} onSaved={reload}/></aside>
  </div>
  <Modal open={discarding} onOpenChange={setDiscarding} title={t('session.discard')} description={t('session.discardConfirm')}><div className="dialog-actions"><Button variant="secondary" onClick={()=>setDiscarding(false)}>{t('app.cancel')}</Button><Button variant="danger" loading={busy} onClick={()=>void discard()}>{t('session.discard')}</Button></div></Modal>
 </>;
}

function NextNews({data,buffer,t}:{data:SessionData;buffer:number;t:Translate}){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer);},[]);
 const next=data.calendar.next,pad=(n:number)=>String(n).padStart(2,'0');
 if(!next)return <div className="metric news-card"><div className="metric-label">{t('session.nextNews')}</div><div className="metric-value muted">—</div><div className="metric-detail">{data.calendar.status==='unavailable'?t('session.nextNewsPending'):t('agenda.nextNone')}</div></div>;
 const seconds=Math.max(0,Math.floor((new Date(next.startsAt).getTime()-now)/1000)),shift=(delta:number)=>{const m=(Number(next.time.slice(0,2))*60+Number(next.time.slice(3,5))+delta+1440)%1440;return `${pad(Math.floor(m/60))}:${pad(m%60)}`;};
 return <div className="metric news-card active"><div className="metric-label">{t('session.nextNews')}</div><div className="metric-value countdown">{pad(Math.floor(seconds/3600))}:{pad(Math.floor(seconds/60)%60)}:{pad(seconds%60)}</div>
  <div className="metric-detail">{next.time} {fill(t('session.newsCountdown'),{event:next.event,currency:next.currency})} · {fill(t('agenda.window'),{from:shift(-buffer),to:shift(buffer)})}</div></div>;
}

const ALERT_KEY='tradedata:loss-alerts';
/**
 * Today's daily loss limit reached: says which limit and offers to close the
 * session. It never closes it and never touches the trades. Each limit alerts
 * once per session (remembered on this device).
 */
function LossAlert({sessionId,hits,onClose,t}:{sessionId:string;hits:LossHit[];onClose:()=>void;t:Translate}){
 const tx=useTemplateText(),[seen,setSeen]=useState<string[]|null>(null);
 useEffect(()=>{try{const all=JSON.parse(localStorage.getItem(ALERT_KEY)||'{}') as Record<string,string[]>;setSeen(all[sessionId]||[]);}catch{setSeen([]);}},[sessionId]);
 const open=seen?hits.filter(h=>!seen.includes(h.key)):[];
 if(!open.length)return null;
 const dismiss=()=>{const next=[...(seen||[]),...open.map(h=>h.key)];setSeen(next);
  try{const all=JSON.parse(localStorage.getItem(ALERT_KEY)||'{}') as Record<string,string[]>;localStorage.setItem(ALERT_KEY,JSON.stringify({[sessionId]:next,...Object.fromEntries(Object.entries(all).filter(([k])=>k!==sessionId).slice(-20))}));}catch{/* Private mode: the alert shows again next time. */}};
 return <div className="session-warnings loss-alert" role="alert"><TriangleAlert size={16}/><div><strong>{t('session.lossAlert.title')}</strong>
  <ul>{open.map(h=><li key={h.key}>{fill(t('session.lossAlert.text'),{label:tx(h.label),loss:money(h.loss,h.currency),account:h.accountName,limit:money(h.limit,h.currency)})}</li>)}</ul>
  <div className="loss-alert-actions"><Button variant="danger" onClick={()=>{dismiss();onClose();}}>{t('session.lossAlert.close')}</Button><Button variant="secondary" onClick={dismiss}>{t('session.lossAlert.keep')}</Button></div></div></div>;
}

function PlanCard({session,rules,t}:{session:TradingSession;rules:SessionRules;t:Translate}){
 const lines=(['maxTrades','riskPct','newsBufferMin','stopAfterLosses'] as const).filter(k=>rules[k].enabled).map(k=>fill(t(`session.rule.${k}` as MessageKey),{value:rules[k].value}));
 if(rules.allowedSetups.enabled&&rules.allowedSetups.value.length)lines.push(fill(t('session.rule.allowedSetups'),{value:rules.allowedSetups.value.join(', ')}));
 // Today's own rules from the plan checklist (checked by the trader at close).
 if(session.template?.plan)lines.push(...itemsToConfirm(session.template.plan,session.planAnswers||{}));
 return <Panel title={t('session.plan')}><div className="panel-body plan-card">
  {session.instruments.length>0&&<div className="bias-chips">{session.instruments.map(i=><span key={i.symbol} className={`bias-chip with-icon ${i.bias}`} title={i.levels}><InstrumentIcon instrumentId={i.instrumentId} symbol={i.symbol} size={16}/>{i.symbol} · {t(`session.bias.${i.bias}` as MessageKey)}</span>)}</div>}
  <p className="plan-line">{session.intention&&<>“{session.intention}”</>}{(session.rest||session.focus||session.emotional)&&<> · {fill(t('session.states'),{rest:session.rest??'–',focus:session.focus??'–',emotional:session.emotional??'–'})}</>}</p>
  {lines.length>0&&<ul className="plan-rules">{lines.map(line=><li key={line}>{line}</li>)}</ul>}
  {session.hasScreenshot&&<a className="text-link" href={`/api/sessions/${session.id}/screenshot`} target="_blank" rel="noopener">{t('session.screenshotChosen')}</a>}
 </div></Panel>;
}

function SessionTrades({data,accounts,t,onChanged}:{data:SessionData;accounts:TradingAccount[];t:Translate;onChanged:()=>void}){
 const byId=useMemo(()=>new Map(accounts.map(a=>[a.id,a])),[accounts]);
 const [busy,setBusy]=useState(''),[error,setError]=useState('');
 const ideas=useMemo(()=>{const map=new Map<string,Trade[]>();for(const tr of data.trades){const list=map.get(tr.ideaId)||[];list.push(tr);map.set(tr.ideaId,list);}return [...map.values()];},[data.trades]);
 async function closeIdea(executions:Trade[],result:SessionResult){
  setBusy(executions[0].ideaId);setError('');
  try{
   for(const tr of executions){
    const entry=Number(tr.entryPrice),stop=Number(tr.stopPrice),target=tr.targetPrice?Number(tr.targetPrice):null,pv=pointValueFor(tr.symbol,entry,data.specs).value;
    const amount=pv&&tr.lots?resultAmount(result,Number(tr.lots),entry,stop,target,pv):null;
    if(amount===null)throw new Error(fill(t('session.pointValueNeeded'),{symbol:tr.symbol}));
    await api(`/api/trades/${tr.id}`,{method:'PATCH',body:JSON.stringify({accountId:tr.accountId,date:tr.date,tradeTime:tr.tradeTime,symbol:tr.symbol,riskPercent:tr.riskPercent,rewardRisk:tr.rewardRisk,duration:tr.duration,
     grossPnl:amount.toFixed(2),commission:tr.commission,notes:tr.notes,feelings:tr.feelings,evidenceUrl:tr.evidenceUrl,additionalEvidenceUrls:tr.additionalEvidenceUrls,strategy:tr.strategy,setupGrade:tr.setupGrade,
     mindset:tr.mindset,direction:tr.direction,session:tr.session,tags:tr.tags,version:tr.version})});
   }
   onChanged();
  }catch(e){setError(message(e));}finally{setBusy('');}
 }
 return <Panel title={t('session.sessionTrades')}><ErrorMessage error={error}/>
  {!ideas.length?<p className="panel-body muted">{t('session.noTrades')}</p>:<ul className="session-trade-list">{ideas.map(executions=>{
   const first=executions[0],closed=executions.filter(e=>e.pnl!==null),usd=closed.reduce((s,e)=>s+Number(e.pnl),0);
   const rs=closed.flatMap(e=>{const a=byId.get(e.accountId);const r=a?executionR(e,a):null;return r===null?[]:[r];}),r=rs.length?rs.reduce((s,v)=>s+v,0)/rs.length:null;
   const outcome=closed.length?ideaOutcome(executions,byId):'open';
   return <li key={first.ideaId}>
    <div><strong>{first.symbol} · {t(first.direction==='long'?'session.buy':'session.sell')} · {first.tradeTime?.slice(0,5)}{first.strategy?` · ${first.strategy}`:''}</strong>
     <small><AccountDots ids={executions.map(e=>e.accountId)} accounts={accounts}/> {executions.map(e=>byId.get(e.accountId)?.name).join(', ')} · {t(`session.result.${outcome==='open'?'open':outcome==='win'?'win':outcome==='loss'?'loss':'breakeven'}` as MessageKey)}</small></div>
    {closed.length?<div className="idea-result"><strong className={usd>=0?'positive':'negative'}>{signedR(r)}</strong><small>{signed(usd)}</small></div>:
     <div className="close-as"><span>{t('session.closeAs')}</span>{(['win','loss','breakeven'] as const).map(result=><Button key={result} variant="secondary" disabled={Boolean(busy)} onClick={()=>void closeIdea(executions,result)}>{t(`session.result.${result}` as MessageKey)}</Button>)}</div>}
   </li>;})}</ul>}
 </Panel>;
}

type Row={on:boolean;lots:string;touched:boolean};
function RecordTrade({data,session,rules,accounts,onSaved}:{data:SessionData;session:TradingSession;rules:SessionRules;accounts:TradingAccount[];onSaved:()=>Promise<unknown>}){
 const {strategies,notify,refresh}=useWorkspace(),{t}=useLanguage();
 const [symbol,setSymbol]=useState(session.instruments[0]?.symbol||''),[instrumentId,setInstrumentId]=useState<string|null>(session.instruments[0]?.instrumentId??null),[picking,setPicking]=useState(false),[direction,setDirection]=useState<'long'|'short'>(session.instruments[0]?.bias==='bearish'?'short':'long');
 const [setup,setSetup]=useState(rules.allowedSetups.value[0]||''),[entry,setEntry]=useState(''),[stop,setStop]=useState(''),[target,setTarget]=useState(''),[time,setTime]=useState(localTime());
 const [result,setResult]=useState<SessionResult>('open'),[manualPoint,setManualPoint]=useState(''),[rows,setRows]=useState<Record<string,Row>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const info=useMemo(()=>new Map(data.accountInfo.map(i=>[i.accountId,i])),[data.accountInfo]);
 const e=Number(entry),s=Number(stop),tg=target?Number(target):null;
 const rr=entry&&stop?plannedRewardRisk(direction,e,s,tg):null,levelsBad=Boolean(entry&&stop&&target&&rr===null);
 const point=pointValueFor(symbol,e||null,data.specs),pv=point.value??(manualPoint?Number(manualPoint):null),step=point.step;
 const riskPct=rules.riskPct.enabled?rules.riskPct.value:null;
 const sessionRisk=(accountId:string)=>{const pct=Number(session.accounts.find(a=>a.accountId===accountId)?.riskPct??riskPct??0);return (info.get(accountId)?.riskBase??0)*pct/100;};
 // Suggested lots follow levels and risk until the user edits a row.
 useEffect(()=>{setRows(current=>Object.fromEntries(accounts.map(a=>{const row=current[a.id]??{on:true,lots:'',touched:false};
  if(row.touched)return [a.id,row];const lots=pv&&e&&s&&e!==s?suggestLots(sessionRisk(a.id),e,s,pv,step).lots:0;return [a.id,{...row,lots:lots?String(Number(lots.toFixed(6))):''}];})));
 },[entry,stop,pv,step,accounts.map(a=>a.id).join()]);
 const chosen=accounts.filter(a=>rows[a.id]?.on&&Number(rows[a.id]?.lots)>0);
 async function submit(event:FormEvent){
  event.preventDefault();setError('');
  if(levelsBad||!(e>0&&s>0)){setError(t('session.levelsInvalid'));return;}
  if(!pv){setError(fill(t('session.pointValueNeeded'),{symbol}));return;}
  setBusy(true);
  try{
   if(!point.value&&manualPoint)await api('/api/instrument-specs',{method:'PUT',body:JSON.stringify({symbol,pointValue:manualPoint,lotStep:'0.01'})});
   const executions=chosen.map(a=>{const lots=Number(rows[a.id].lots),risk=riskOfLots(lots,e,s,pv),amount=resultAmount(result,lots,e,s,tg,pv);
    return {accountId:a.id,lots:String(lots),riskPercent:new D(risk).div(a.initialBalance).toDecimalPlaces(8).toString(),grossPnl:amount===null?'':amount.toFixed(2),commission:'0'};});
   await api('/api/trade-ideas',{method:'POST',body:JSON.stringify({shared:{date:localTradeDate(),tradeTime:time,symbol:normalizeSymbol(symbol),instrumentId,direction,strategy:setup.trim(),rewardRisk:rr===null?'':rr.toFixed(2),
    session:marketLabel[session.markets[0]]||'',sessionId:session.id,entryPrice:entry,stopPrice:stop,targetPrice:target},executions})});
   notify(fill(t('session.saved'),{count:executions.length}));setEntry('');setStop('');setTarget('');setResult('open');setTime(localTime());
   setRows(c=>Object.fromEntries(Object.entries(c).map(([k,v])=>[k,{...v,touched:false}])));
   await onSaved();await refresh();
  }catch(err){setError(message(err));}finally{setBusy(false);}
 }
 return <Panel className="record-panel" title={t('session.record')}><form className="panel-body form-stack record-form" onSubmit={submit}>
  <ErrorMessage error={error}/>
  <fieldset className="session-fieldset"><legend>{t('session.instrument')}</legend><div className="choice-row">{session.instruments.map(i=><button type="button" key={i.symbol} className={`choice with-icon ${symbol===i.symbol?'selected':''}`} aria-pressed={symbol===i.symbol} onClick={()=>{setSymbol(i.symbol);setInstrumentId(i.instrumentId??null);if(i.bias!=='neutral')setDirection(i.bias==='bullish'?'long':'short');}}><InstrumentIcon instrumentId={i.instrumentId} symbol={i.symbol} size={18}/>{i.symbol}</button>)}
   {symbol&&!session.instruments.some(i=>i.symbol===symbol)&&<span className="choice with-icon selected" aria-current="true"><InstrumentIcon instrumentId={instrumentId} symbol={symbol} size={18}/>{symbol}</span>}
   <button type="button" className="choice" onClick={()=>setPicking(true)}><Plus size={13}/>{t('instruments.choose')}</button></div>
   <Modal open={picking} onOpenChange={setPicking} title={t('instruments.choose')} wide><InstrumentBrowser selected={instrumentId?[instrumentId]:[]} onPick={i=>{setSymbol(i.symbol);setInstrumentId(i.id);setPicking(false);}}/></Modal></fieldset>
  <div className="form-grid">
   <fieldset className="session-fieldset"><legend>{t('session.direction')}</legend><div className="segmented wide">{(['long','short'] as const).map(d=><button type="button" key={d} aria-pressed={direction===d} className={direction===d?'selected':''} onClick={()=>setDirection(d)}>{t(d==='long'?'session.buy':'session.sell')}</button>)}</div></fieldset>
   <Field label={t('session.setup')}><input list="record-setups" maxLength={80} value={setup} onChange={ev=>setSetup(ev.target.value)}/><datalist id="record-setups">{[...new Set([...rules.allowedSetups.value,...strategies.map(x=>x.name)])].map(x=><option key={x} value={x}/>)}</datalist></Field>
  </div>
  <div className="form-grid three">
   <Field label={t('session.entry')}><input inputMode="decimal" required value={entry} onChange={ev=>setEntry(ev.target.value.replace(',','.'))}/></Field>
   <Field label={t('session.stop')}><input inputMode="decimal" required value={stop} onChange={ev=>setStop(ev.target.value.replace(',','.'))}/></Field>
   <Field label={t('session.target')}><input inputMode="decimal" value={target} onChange={ev=>setTarget(ev.target.value.replace(',','.'))}/></Field>
  </div>
  <div className="record-summary"><span>{t('session.plannedRR')} <strong>{rr===null?'—':`${formatR(rr,{signed:false})}`}</strong></span><label>{t('session.entryTime')} <input type="time" value={time} onChange={ev=>setTime(ev.target.value)}/></label></div>
  {levelsBad&&<p className="field-error">{t('session.levelsInvalid')}</p>}
  {!point.value&&symbol&&<Field label={fill(t('session.pointValue'),{currency:accounts[0]?.currency||'USD'})} hint={fill(t('session.pointValueHint'),{symbol:normalizeSymbol(symbol)})}><input inputMode="decimal" value={manualPoint} onChange={ev=>setManualPoint(ev.target.value.replace(',','.'))}/></Field>}
  <fieldset className="session-fieldset"><legend>{t('session.executedOn')}</legend><div className="record-accounts">{accounts.map(a=>{const row=rows[a.id],lots=Number(row?.lots||0),risk=pv&&e&&s?riskOfLots(lots,e,s,pv):null;return <div key={a.id} className={`record-account ${row?.on?'on':''}`}>
   <label><input type="checkbox" checked={Boolean(row?.on)} onChange={ev=>setRows(c=>({...c,[a.id]:{...c[a.id],on:ev.target.checked}}))}/><span><strong><AccountDot color={a.color}/>{a.name}</strong><small>{risk===null?fill(t('session.riskLine'),{value:money(sessionRisk(a.id),a.currency)}):fill(t('session.riskLine'),{value:money(risk,a.currency)})}</small></span></label>
   <span className="lots-input"><input inputMode="decimal" aria-label={`${a.name} ${t('session.lots')}`} value={row?.lots??''} onChange={ev=>setRows(c=>({...c,[a.id]:{...c[a.id],lots:ev.target.value.replace(',','.'),touched:true}}))}/><small>{t('session.lots')}</small></span>
  </div>;})}</div><p className="sizing-note">{t('session.sizingNote')}</p></fieldset>
  <fieldset className="session-fieldset"><legend>{t('session.resultField')}</legend><div className="segmented wide">{(['open','win','loss','breakeven'] as const).map(r=><button type="button" key={r} aria-pressed={result===r} className={result===r?'selected':''} onClick={()=>setResult(r)}>{t(`session.result.${r}` as MessageKey)}</button>)}</div></fieldset>
  <Button loading={busy} disabled={!chosen.length||!symbol||levelsBad} className="full-width">{chosen.length>1?fill(t('session.saveOn'),{count:chosen.length}):t('session.saveOne')}</Button>
 </form></Panel>;
}

/** Closing ends the session; the review continues in the post-market (template questions, auto-saved). */
function CloseSession({session,onDone}:{session:TradingSession;onDone:()=>void}){
 const {t}=useLanguage(),router=useRouter(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(event:FormEvent){event.preventDefault();setBusy(true);setError('');try{await api(`/api/sessions/${session.id}/close`,{method:'POST',body:JSON.stringify({})});onDone();router.push(`/sessions/${session.id}/review`);}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <Panel className="close-panel" title={t('session.closeTitle')}><form className="panel-body form-stack" onSubmit={submit}><ErrorMessage error={error}/>
  <p className="muted">{t('templates.closeText')}</p>
  <div className="dialog-actions"><Button loading={busy}>{t('templates.closeAndReview')}</Button></div>
 </form></Panel>;
}

function RecentSessions({data,t}:{data:SessionData;t:Translate}){
 const {language}=useLanguage(),fmt=(d:string)=>new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`));
 return <Panel className="section-gap recent-sessions" title={t('session.recent')} actions={<Link className="text-link" href="/sessions">{t('sessions.title')}</Link>}>{!data.recent.length?<p className="panel-body muted">{t('session.recentEmpty')}</p>:<ul className="session-trade-list">{data.recent.map(r=><li key={r.id}>
  <div><strong>{fmt(r.localDate)} · {r.markets.map(m=>t(`session.market.${m}` as MessageKey)).join(' + ')||'—'}</strong><small>{fill(t('session.recentLine'),{ideas:r.ideas,result:signed(r.netUsd)})}{r.followedPlan?` · ${fill(t('session.followedLabel'),{value:t(`session.followed.${r.followedPlan}` as MessageKey)})}`:''}</small>{(r.wentWell||r.toImprove)&&<p className="recent-recap">{[r.wentWell,r.toImprove].filter(Boolean).join(' · ')}</p>}</div>
 </li>)}</ul>}</Panel>;
}
