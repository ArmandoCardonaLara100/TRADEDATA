'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useTemplateText} from './use-template-text';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Check,ImagePlus,PlayCircle,X} from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import {Button,ErrorMessage,Field} from '@/components/ui';
import {api,message} from '@/lib/client';
import {money} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {localTradeDate} from '@/lib/trade-date';
import {MAX_EVIDENCE_BYTES} from '@/lib/evidence';
import type {SessionRules} from '@/lib/analytics/session';
import {currenciesFor} from '@/lib/analytics/economic';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDot,StageChip,fill} from '@/features/workspace/account-scope';
import type {DraftInstrument,Market} from '@/types/trading';
import {OPEN_SESSION_MODAL,useSessionData} from './session-data';
import {BlockForm,type Columns,type StateValue} from './blocks';
import type {SessionTemplate} from './templates';
import {legacyTemplate,missingRequired,type Answers,type TemplateBody} from '@/lib/session-templates';

const MARKETS:Market[]=['asia','london','new_york'];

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

/**
 * The Start trading session window. With `preview`, it shows that unsaved format and saves nothing:
 * no draft autosave, no uploads, no session.
 */
export function StartSessionModal({onClose,preview}:{onClose:()=>void;preview?:TemplateBody}){
 const tx=useTemplateText();
 const {accounts,scope,strategies,refresh,notify}=useWorkspace(),{t,language}=useLanguage(),router=useRouter();
 const {data,error:loadError}=useSessionData();
 const [step,setStep]=useState(1),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [markets,setMarkets]=useState<Market[]>([]),[states,setStates]=useState<{rest:number|null;focus:number|null;emotional:number|null}>({rest:null,focus:null,emotional:null});
 const [instruments,setInstruments]=useState<DraftInstrument[]>([]),[scenarios,setScenarios]=useState('');
 const [notes,setNotes]=useState(''),[screenshot,setScreenshot]=useState<File|null>(null),[shared,setShared]=useState(false);
 const [rules,setRules]=useState<SessionRules|null>(null),[intention,setIntention]=useState(''),[savePlan,setSavePlan]=useState(false);
 const [chosen,setChosen]=useState<string[]>([]);
 const [templates,setTemplates]=useState<SessionTemplate[]|null>(null),[templateId,setTemplateId]=useState<string|null>(null),[answers,setAnswers]=useState<Answers>({}),[picking,setPicking]=useState(false);
 const [saveState,setSaveState]=useState<'idle'|'saving'|'saved'|'error'>('idle'),hydrated=useRef(false);
 const lang=language==='es'?'es':'en';
 // Templates and the saved draft. Without any template, the first visit goes to the setup page.
 useEffect(()=>{if(!preview)return;setTemplates([{id:'preview',name:preview.name,pre:preview.pre,post:preview.post,preset:null,isDefault:true,usedCount:0,updatedAt:''}]);setTemplateId('preview');},[preview]);
 useEffect(()=>{if(preview)return;let live=true;Promise.all([api<{templates:SessionTemplate[]}>('/api/session-templates'),api<{draft:{templateId:string|null;data:Record<string,unknown>}|null}>('/api/sessions/draft')]).then(([list,draft])=>{
  if(!live)return;
  if(!list.templates.length){onClose();router.push('/sessions/templates?first=1');return;}
  setTemplates(list.templates);const d=draft.draft;
  setTemplateId(d?.templateId&&list.templates.some(x=>x.id===d.templateId)?d.templateId:(list.templates.find(x=>x.isDefault)??list.templates[0]).id);
  if(d){const x=d.data as {markets?:Market[];states?:StateValue;instruments?:DraftInstrument[];notes?:string;scenarios?:string;preAnswers?:Answers;intention?:string};
   if(x.markets)setMarkets(x.markets);if(x.states)setStates(x.states);if(x.instruments)setInstruments(x.instruments);if(x.notes)setNotes(x.notes);if(x.scenarios)setScenarios(x.scenarios);if(x.preAnswers)setAnswers(x.preAnswers);}
  hydrated.current=true;
 }).catch(e=>setError(message(e)));return ()=>{live=false;};},[]);// eslint-disable-line react-hooks/exhaustive-deps
 // Auto-save the pre-market while typing (the chart image is uploaded when the session starts).
 useEffect(()=>{if(preview||!hydrated.current||!templateId)return;setSaveState('saving');const timer=setTimeout(()=>{
  api('/api/sessions/draft',{method:'PUT',body:JSON.stringify({templateId,data:{markets,states,instruments,notes,scenarios,preAnswers:answers}})}).then(()=>setSaveState('saved')).catch(()=>setSaveState('error'));},800);
  return ()=>clearTimeout(timer);},[templateId,markets,states,instruments,notes,scenarios,answers]);
 const template=templates?.find(x=>x.id===templateId)??null;
 const preBlocks=template?.pre??legacyTemplate(lang).pre;
 const columns:Columns={markets,state:states,instruments,notes,scenarios,screenshot};
 const onColumn=<K extends keyof Columns>(k:K,v:Columns[K])=>{if(k==='markets')setMarkets(v as Market[]);else if(k==='state')setStates(v as StateValue);else if(k==='instruments')setInstruments(v as DraftInstrument[]);else if(k==='notes')setNotes(v as string);else if(k==='scenarios')setScenarios(v as string);else if(k==='screenshot')setScreenshot(v as File|null);};
 const missing=missingRequired(preBlocks,answers,{markets,state:states,instruments,notes,scenarios,screenshot:screenshot?'1':''});
 useEffect(()=>{if(!data)return;setRules(data.plan.rules);setIntention(data.plan.intention);
  const usable=accounts.filter(a=>!data.accountInfo.find(i=>i.accountId===a.id)?.breached).map(a=>a.id);
  setChosen(scope.accountIds.filter(id=>usable.includes(id)));},[data,accounts,scope.accountIds]);
 const info=useMemo(()=>new Map((data?.accountInfo||[]).map(i=>[i.accountId,i])),[data]);
 const today=new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}).format(new Date());
 const setRule=<K extends keyof SessionRules>(key:K,patch:Partial<SessionRules[K]>)=>setRules(r=>r?{...r,[key]:{...r[key],...patch}}:r);
 const riskPct=rules?.riskPct.enabled?rules.riskPct.value:null;

 async function begin(){
  if(preview||!rules)return;if(!chosen.length){setError(t('session.chooseAccount'));return;}
  setBusy(true);setError('');
  try{
   const {sessionId}=await api<{sessionId:string}>('/api/sessions',{method:'POST',body:JSON.stringify({localDate:localTradeDate(),markets,...states,intention,rules,notes,scenarios,shared,savePlan,
    template:template?{id:template.id,name:template.name,pre:template.pre,post:template.post}:null,preAnswers:answers,
    instruments,accounts:chosen.map(accountId=>({accountId,riskPct:riskPct===null?'':String(riskPct)}))})});
   if(screenshot){const form=new FormData();form.set('image',screenshot);await api(`/api/sessions/${sessionId}/screenshot`,{method:'POST',body:form}).catch(()=>{});}
   await refresh();notify(t('session.started'));onClose();router.push('/session');
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 const stepButton=(n:number,key:MessageKey)=><button type="button" className={`session-step ${step===n?'current':step>n?'done':''}`} onClick={()=>n<step&&setStep(n)} aria-current={step===n?'step':undefined}><span>{step>n?<Check size={12}/>:n}</span>{t(key)}</button>;
 return <Dialog.Root open onOpenChange={value=>{if(!value&&!busy)onClose();}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/>
  <Dialog.Content className="dialog-content session-modal" aria-describedby={undefined}>
   <div className="session-modal-head"><div><div className="eyebrow">{today.toUpperCase()}{preview&&<span className="preview-badge">{t('builder.previewBadge')}</span>}</div><Dialog.Title>{t('session.modalTitle')}</Dialog.Title></div><Dialog.Close className="icon-button" aria-label={t('common.closeDialog')}><X size={20}/></Dialog.Close></div>
   <div className="session-steps">{stepButton(1,'session.stepPremarket')}{stepButton(2,'session.stepPlan')}{stepButton(3,'session.stepAccounts')}</div>
   <div className="session-modal-body">
    <ErrorMessage error={error||loadError}/>
    {step===1&&<div className="form-stack">
     {data?.lesson&&<div className="lesson-banner"><span className="eyebrow">{t('templates.yesterdayLesson')}</span><span>{data.lesson.lesson}</span></div>}
     {preview&&<p className="info-note preview-note">{t('builder.previewNote')}</p>}
     {template&&<div className="template-line"><span>{t('templates.questionsFrom')} <strong>{tx(template.name)}</strong></span>{!preview&&<span className="template-line-actions">{(templates?.length||0)>1&&<button type="button" className="text-link" onClick={()=>setPicking(p=>!p)}>{t('templates.change')}</button>}<Link className="text-link" href={`/sessions/templates/${template.id}`} onClick={onClose}>{t('templates.customize')}</Link></span>}</div>}
     {picking&&templates&&<div className="choice-row template-picker">{templates.map(x=><button type="button" key={x.id} aria-pressed={x.id===templateId} className={`choice ${x.id===templateId?'selected':''}`} onClick={()=>{setTemplateId(x.id);setPicking(false);}}>{tx(x.name)}</button>)}</div>}
     {!templates?<p className="table-status" role="status">{t('common.loading')}</p>:<BlockForm blocks={preBlocks} answers={answers} columns={columns} mode="fill" previewOnly={Boolean(preview)} onAnswer={(id,v)=>setAnswers(a=>({...a,[id]:v}))} onColumn={onColumn}/>}
     <div className="session-news"><div className="legend-row"><strong>{t('session.news')}</strong><Link className="text-link" href="/news" onClick={onClose}>{t('agenda.nav')}</Link></div>
      {(()=>{const currencies=currenciesFor(instruments.map(i=>i.symbol)),events=(data?.calendar.todayEvents||[]).filter(e=>currencies.includes(e.currency));
       if(!data||data.calendar.status==='unavailable')return <p>{t('session.newsPending')}</p>;
       if(!events.length)return <p>{t('session.newsNone')}</p>;
       return <ul className="session-news-list">{events.map(e=><li key={e.id}><span className="mono">{e.time}</span><strong>{e.currency}</strong><span>{e.event}</span><em className={e.impact}>{t(`agenda.impact.${e.impact}` as MessageKey)}</em></li>)}</ul>;})()}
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
     {step===1&&!preview&&<span className={`autosave ${saveState}`} role="status">{saveState==='saving'?t('templates.saving'):saveState==='saved'?t('templates.saved2'):saveState==='error'?t('templates.saveError'):''}</span>}
     {step<3?<Button type="button" disabled={!data||(step===1&&missing.length>0)} title={step===1&&missing.length?fill(t('templates.requiredMissing'),{fields:missing.map(b=>tx(b.label)).join(', ')}):undefined} onClick={()=>setStep(s=>s+1)}>{t('session.next')}</Button>:preview?<Button type="button" onClick={onClose}>{t('builder.previewDone')}</Button>:<Button type="button" className="begin-session" loading={busy} onClick={()=>void begin()}>{t('session.begin')}</Button>}</div>
   </div>
  </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
