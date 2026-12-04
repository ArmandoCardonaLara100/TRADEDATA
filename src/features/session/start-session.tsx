'use client';
import {useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Check,ImagePlus,Plus,PlayCircle,X} from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import {Button,ErrorMessage,Field} from '@/components/ui';
import {api,message} from '@/lib/client';
import {money} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {localTradeDate} from '@/lib/trade-date';
import {MAX_EVIDENCE_BYTES} from '@/lib/evidence';
import {normalizeSymbol,type SessionRules} from '@/lib/analytics/session';
import {currenciesFor} from '@/lib/analytics/economic';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDot,StageChip,fill} from '@/features/workspace/account-scope';
import type {Bias,Market,SessionInstrument} from '@/types/trading';
import {OPEN_SESSION_MODAL,useSessionData} from './session-data';

const MARKETS:Market[]=['asia','london','new_york'];
const BIASES:Bias[]=['bullish','neutral','bearish'];

/** Topbar: "Iniciar sesión operativa", or the live chip with elapsed time while a session is open. */
export function SessionButton(){
 const {openSession,accounts}=useWorkspace(),{t}=useLanguage(),[open,setOpen]=useState(false),[now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const listener=()=>setOpen(true);window.addEventListener(OPEN_SESSION_MODAL,listener);return ()=>window.removeEventListener(OPEN_SESSION_MODAL,listener);},[]);
 useEffect(()=>{if(!openSession)return;const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer);},[openSession]);
 if(openSession){
  const seconds=Math.max(0,Math.floor((now-new Date(openSession.startedAt).getTime())/1000)),pad=(n:number)=>String(n).padStart(2,'0');
  const elapsed=`${pad(Math.floor(seconds/3600))}:${pad(Math.floor(seconds/60)%60)}:${pad(seconds%60)}`;
  return <Link href="/session" className="session-chip live" aria-label={fill(t('session.active'),{time:elapsed})}><i/><span className="session-chip-label">{fill(t('session.active'),{time:elapsed})}</span><span className="session-chip-short">{elapsed}</span></Link>;
 }
 return <><button type="button" className="session-chip" disabled={!accounts.length} onClick={()=>setOpen(true)} aria-label={t('session.start')}><PlayCircle size={15}/><span className="session-chip-label">{t('session.start')}</span></button>{open&&<StartSessionModal onClose={()=>setOpen(false)}/>}</>;
}

function StartSessionModal({onClose}:{onClose:()=>void}){
 const {accounts,scope,instruments:saved,strategies,refresh,notify}=useWorkspace(),{t,language}=useLanguage(),router=useRouter();
 const {data,error:loadError}=useSessionData();
 const [step,setStep]=useState(1),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [markets,setMarkets]=useState<Market[]>([]),[states,setStates]=useState<{rest:number|null;focus:number|null;emotional:number|null}>({rest:null,focus:null,emotional:null});
 const [instruments,setInstruments]=useState<SessionInstrument[]>(()=>saved.slice(0,3).map(i=>({symbol:normalizeSymbol(i.name),bias:'neutral',levels:''})));
 const [notes,setNotes]=useState(''),[screenshot,setScreenshot]=useState<File|null>(null),[shared,setShared]=useState(false);
 const [rules,setRules]=useState<SessionRules|null>(null),[intention,setIntention]=useState(''),[savePlan,setSavePlan]=useState(false);
 const [chosen,setChosen]=useState<string[]>([]);
 useEffect(()=>{if(!data)return;setRules(data.plan.rules);setIntention(data.plan.intention);
  const usable=accounts.filter(a=>!data.accountInfo.find(i=>i.accountId===a.id)?.breached).map(a=>a.id);
  setChosen(scope.accountIds.filter(id=>usable.includes(id)));},[data,accounts,scope.accountIds]);
 const info=useMemo(()=>new Map((data?.accountInfo||[]).map(i=>[i.accountId,i])),[data]);
 const today=new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}).format(new Date());
 const setRule=<K extends keyof SessionRules>(key:K,patch:Partial<SessionRules[K]>)=>setRules(r=>r?{...r,[key]:{...r[key],...patch}}:r);
 const riskPct=rules?.riskPct.enabled?rules.riskPct.value:null;

 async function begin(){
  if(!rules)return;if(!chosen.length){setError(t('session.chooseAccount'));return;}
  setBusy(true);setError('');
  try{
   const {sessionId}=await api<{sessionId:string}>('/api/sessions',{method:'POST',body:JSON.stringify({localDate:localTradeDate(),markets,...states,intention,rules,notes,shared,savePlan,
    instruments:instruments.filter(i=>i.symbol.trim()),accounts:chosen.map(accountId=>({accountId,riskPct:riskPct===null?'':String(riskPct)}))})});
   if(screenshot){const form=new FormData();form.set('image',screenshot);await api(`/api/sessions/${sessionId}/screenshot`,{method:'POST',body:form}).catch(()=>{});}
   await refresh();notify(t('session.started'));onClose();router.push('/session');
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 const stepButton=(n:number,key:MessageKey)=><button type="button" className={`session-step ${step===n?'current':step>n?'done':''}`} onClick={()=>n<step&&setStep(n)} aria-current={step===n?'step':undefined}><span>{step>n?<Check size={12}/>:n}</span>{t(key)}</button>;
 return <Dialog.Root open onOpenChange={value=>{if(!value&&!busy)onClose();}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/>
  <Dialog.Content className="dialog-content session-modal" aria-describedby={undefined}>
   <div className="session-modal-head"><div><div className="eyebrow">{today.toUpperCase()}</div><Dialog.Title>{t('session.modalTitle')}</Dialog.Title></div><Dialog.Close className="icon-button" aria-label={t('common.closeDialog')}><X size={20}/></Dialog.Close></div>
   <div className="session-steps">{stepButton(1,'session.stepPremarket')}{stepButton(2,'session.stepPlan')}{stepButton(3,'session.stepAccounts')}</div>
   <div className="session-modal-body">
    <ErrorMessage error={error||loadError}/>
    {step===1&&<div className="form-stack">
     <fieldset className="session-fieldset"><legend>{t('session.whichMarkets')}</legend><div className="choice-row">{MARKETS.map(m=><button type="button" key={m} aria-pressed={markets.includes(m)} className={`choice ${markets.includes(m)?'selected':''}`} onClick={()=>setMarkets(c=>c.includes(m)?c.filter(x=>x!==m):[...c,m])}>{t(`session.market.${m}` as MessageKey)}</button>)}</div></fieldset>
     <fieldset className="session-fieldset"><legend>{t('session.howArrive')}</legend><div className="state-grid">{(['rest','focus','emotional'] as const).map(key=><div className="state-card" key={key}><div><span>{t(`session.${key}` as MessageKey)}</span><strong>{states[key]??'–'}/5</strong></div><div className="state-scale" role="radiogroup" aria-label={t(`session.${key}` as MessageKey)}>{[1,2,3,4,5].map(v=><button type="button" role="radio" aria-checked={states[key]===v} aria-label={fill(t('session.scale'),{label:t(`session.${key}` as MessageKey),value:v})} key={v} className={(states[key]??0)>=v?'on':''} onClick={()=>setStates(s=>({...s,[key]:v}))}>{v}</button>)}</div></div>)}</div></fieldset>
     <fieldset className="session-fieldset"><legend className="legend-row"><span>{t('session.instruments')}</span><button type="button" className="text-link" disabled={instruments.length>=20} onClick={()=>setInstruments(c=>[...c,{symbol:'',bias:'neutral',levels:''}])}><Plus size={13}/>{t('session.addInstrument')}</button></legend>
      <div className="instrument-rows">{instruments.map((item,index)=><div className="instrument-row" key={index}>
       <input className="instrument-symbol" aria-label={t('session.instrument')} placeholder={t('session.instrumentPlaceholder')} maxLength={30} value={item.symbol} onChange={e=>setInstruments(c=>c.map((x,i)=>i===index?{...x,symbol:e.target.value.toUpperCase()}:x))}/>
       <div className="segmented bias-toggle" role="radiogroup">{BIASES.map(b=><button type="button" role="radio" aria-checked={item.bias===b} key={b} className={`${item.bias===b?`selected ${b}`:''}`} onClick={()=>setInstruments(c=>c.map((x,i)=>i===index?{...x,bias:b}:x))}>{t(`session.bias.${b}` as MessageKey)}</button>)}</div>
       <input aria-label={t('session.levelsPlaceholder')} placeholder={t('session.levelsPlaceholder')} maxLength={300} value={item.levels} onChange={e=>setInstruments(c=>c.map((x,i)=>i===index?{...x,levels:e.target.value}:x))}/>
       <button type="button" className="icon-button" aria-label={fill(t('session.removeInstrument'),{symbol:item.symbol||'—'})} onClick={()=>setInstruments(c=>c.filter((_,i)=>i!==index))}><X size={15}/></button>
      </div>)}</div>
     </fieldset>
     <div className="session-news"><div className="legend-row"><strong>{t('session.news')}</strong><Link className="text-link" href="/news" onClick={onClose}>{t('agenda.nav')}</Link></div>
      {(()=>{const currencies=currenciesFor(instruments.map(i=>i.symbol)),events=(data?.calendar.todayEvents||[]).filter(e=>currencies.includes(e.currency));
       if(!data||data.calendar.status==='unavailable')return <p>{t('session.newsPending')}</p>;
       if(!events.length)return <p>{t('session.newsNone')}</p>;
       return <ul className="session-news-list">{events.map(e=><li key={e.id}><span className="mono">{e.time}</span><strong>{e.currency}</strong><span>{e.event}</span><em className={e.impact}>{t(`agenda.impact.${e.impact}` as MessageKey)}</em></li>)}</ul>;})()}
     </div>
     <div className="premarket-notes"><Field label={t('session.notes')}><textarea rows={4} maxLength={5000} placeholder={t('session.notesPlaceholder')} value={notes} onChange={e=>setNotes(e.target.value)}/></Field>
      <label className={`premarket-upload ${screenshot?'chosen':''}`}><ImagePlus size={18}/><span>{screenshot?t('session.screenshotChosen'):t('session.screenshot')}</span>{screenshot&&<small>{screenshot.name}</small>}
       <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{const file=e.target.files?.[0];if(file&&file.size<=MAX_EVIDENCE_BYTES)setScreenshot(file);else if(file)setError(t('journal.evidenceSizeError'));e.target.value='';}}/></label>
     </div>
    </div>}
    {step===2&&rules&&<div className="form-stack">
     <div><strong className="rules-title">{t('session.rulesTitle')}</strong> <span className="muted rules-hint">· {t('session.rulesHint')}</span></div>
     <div className="rule-list">
      {([['maxTrades',1,50,1],['riskPct',0.01,10,0.01],['newsBufferMin',1,240,1],['stopAfterLosses',1,20,1]] as const).map(([key,min,max,stepValue])=><label className="rule-row" key={key}>
       <input type="checkbox" checked={rules[key].enabled} onChange={e=>setRule(key,{enabled:e.target.checked})}/>
       <span>{t(`session.rule.${key}` as MessageKey).split('{value}')[0]}<input type="number" className="rule-value" aria-label={t(`session.rule.${key}` as MessageKey)} min={min} max={max} step={stepValue} value={rules[key].value} onChange={e=>setRule(key,{value:Number(e.target.value)})}/>{t(`session.rule.${key}` as MessageKey).split('{value}')[1]}</span>
      </label>)}
      <label className="rule-row"><input type="checkbox" checked={rules.allowedSetups.enabled} onChange={e=>setRule('allowedSetups',{enabled:e.target.checked})}/>
       <span>{rules.allowedSetups.value.length?fill(t('session.rule.allowedSetups'),{value:rules.allowedSetups.value.join(', ')}):t('session.rule.allowedSetupsEmpty')}</span></label>
      {rules.allowedSetups.enabled&&<Field label={t('session.setupsField')}><input list="session-setups" defaultValue={rules.allowedSetups.value.join(', ')} onBlur={e=>setRule('allowedSetups',{value:e.target.value.split(',').map(s=>s.trim()).filter(Boolean).slice(0,20)})}/><datalist id="session-setups">{strategies.map(s=><option key={s.id} value={s.name}/>)}</datalist></Field>}
     </div>
     <Field label={t('session.intention')}><input maxLength={300} placeholder={t('session.intentionPlaceholder')} value={intention} onChange={e=>setIntention(e.target.value)}/></Field>
     <label className="switch-row"><span>{t('session.savePlan')}</span><input type="checkbox" checked={savePlan} onChange={e=>setSavePlan(e.target.checked)}/></label>
    </div>}
    {step===3&&<div className="form-stack">
     <strong className="rules-title">{t('session.whichAccounts')}</strong>
     <div className="session-accounts">{accounts.map(account=>{const i=info.get(account.id),breached=Boolean(i?.breached),risk=i&&riskPct!==null?i.riskBase*riskPct/100:null;return <label key={account.id} className={`session-account ${breached?'disabled':''}`}>
      <input type="checkbox" disabled={breached} checked={chosen.includes(account.id)} onChange={()=>setChosen(c=>c.includes(account.id)?c.filter(x=>x!==account.id):[...c,account.id])}/>
      <span className="session-account-name"><strong><AccountDot color={account.color}/>{account.name}</strong><small><StageChip account={account}/> {money(Number(account.initialBalance),account.currency)}</small></span>
      <span className="session-account-figure"><small>{t('session.riskPerTrade')}</small>{breached?t('session.breachedAccount'):risk===null?'—':money(risk,account.currency)}</span>
      <span className="session-account-figure"><small>{t('session.dailyAvailable')}</small>{i?.daily?fill(t('session.dailyOf'),{room:money(Math.max(0,i.daily.room),account.currency),limit:money(i.daily.limit,account.currency)}):t('session.noDailyRule')}</span>
     </label>;})}</div>
    </div>}
   </div>
   <div className="session-modal-foot">
    <label className="share-toggle"><input type="checkbox" checked={shared} onChange={e=>setShared(e.target.checked)}/><span>{t('session.share')}<small>{t('session.shareLater')}</small></span></label>
    <div className="dialog-actions">{step>1&&<Button type="button" variant="secondary" onClick={()=>setStep(s=>s-1)}>{t('session.back')}</Button>}
     {step<3?<Button type="button" disabled={!data} onClick={()=>setStep(s=>s+1)}>{t('session.next')}</Button>:<Button type="button" className="begin-session" loading={busy} onClick={()=>void begin()}>{t('session.begin')}</Button>}</div>
   </div>
  </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
