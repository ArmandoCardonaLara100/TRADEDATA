'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useTemplateText} from './use-template-text';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Check,ImagePlus,PlayCircle,X} from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import {Button,ErrorMessage} from '@/components/ui';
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
import {PLAN_IDS,initialPlanAnswers,planIntention,planOf,rulesFromPlan} from '@/lib/session-plan';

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
 return <><button type="button" className="session-chip" disabled={!accounts.length} onClick={()=>setOpen(true)} aria-label={t('session.start')}><PlayCircle size={15}/><span className="session-chip-label">{t('session.start')}</span><span className="session-chip-compact" aria-hidden="true">{t('menu.sessionShort')}</span></button>{open&&<StartSessionModal onClose={()=>setOpen(false)}/>}</>;
}

/**
 * The Start trading session window. With `preview`, it shows that unsaved format and saves nothing:
 * no draft autosave, no uploads, no session.
 */
export function StartSessionModal({onClose,preview,initialStep=1}:{onClose:()=>void;preview?:TemplateBody;initialStep?:number}){
 const tx=useTemplateText();
 const {accounts,scope,refresh,notify}=useWorkspace(),{t,language}=useLanguage(),router=useRouter();
 const {data,error:loadError}=useSessionData();
 const [step,setStep]=useState(initialStep),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [markets,setMarkets]=useState<Market[]>([]),[states,setStates]=useState<{rest:number|null;focus:number|null;emotional:number|null}>({rest:null,focus:null,emotional:null});
 const [instruments,setInstruments]=useState<DraftInstrument[]>([]),[scenarios,setScenarios]=useState('');
 const [notes,setNotes]=useState(''),[screenshot,setScreenshot]=useState<File|null>(null),[shared,setShared]=useState(false);
 const [planAnswers,setPlanAnswers]=useState<Answers|null>(null),planFromDraft=useRef<{templateId:string;answers:Answers}|null>(null);
 const [chosen,setChosen]=useState<string[]>([]);
 const [templates,setTemplates]=useState<SessionTemplate[]|null>(null),[templateId,setTemplateId]=useState<string|null>(null),[answers,setAnswers]=useState<Answers>({}),[picking,setPicking]=useState(false);
 const [saveState,setSaveState]=useState<'idle'|'saving'|'saved'|'error'>('idle'),hydrated=useRef(false);
 const lang=language==='es'?'es':'en';
 // Templates and the saved draft. Without any template, the first visit goes to the setup page.
 useEffect(()=>{if(!preview)return;setTemplates([{id:'preview',name:preview.name,pre:preview.pre,plan:preview.plan??null,post:preview.post,preset:null,isDefault:true,usedCount:0,updatedAt:''}]);setTemplateId('preview');},[preview]);
 useEffect(()=>{if(preview)return;let live=true;Promise.all([api<{templates:SessionTemplate[]}>('/api/session-templates'),api<{draft:{templateId:string|null;data:Record<string,unknown>}|null}>('/api/sessions/draft')]).then(([list,draft])=>{
  if(!live)return;
  if(!list.templates.length){onClose();router.push('/sessions/templates?first=1');return;}
  setTemplates(list.templates);const d=draft.draft;
  setTemplateId(d?.templateId&&list.templates.some(x=>x.id===d.templateId)?d.templateId:(list.templates.find(x=>x.isDefault)??list.templates[0]).id);
  if(d){const x=d.data as {markets?:Market[];states?:StateValue;instruments?:DraftInstrument[];notes?:string;scenarios?:string;preAnswers?:Answers;planAnswers?:Answers;intention?:string};
   if(x.planAnswers&&d.templateId)planFromDraft.current={templateId:d.templateId,answers:x.planAnswers};
   if(x.markets)setMarkets(x.markets);if(x.states)setStates(x.states);if(x.instruments)setInstruments(x.instruments);if(x.notes)setNotes(x.notes);if(x.scenarios)setScenarios(x.scenarios);if(x.preAnswers)setAnswers(x.preAnswers);}
  hydrated.current=true;
 }).catch(e=>setError(message(e)));return ()=>{live=false;};},[]);// eslint-disable-line react-hooks/exhaustive-deps
 // Auto-save the pre-market while typing (the chart image is uploaded when the session starts).
 useEffect(()=>{if(preview||!hydrated.current||!templateId)return;setSaveState('saving');const timer=setTimeout(()=>{
  api('/api/sessions/draft',{method:'PUT',body:JSON.stringify({templateId,data:{markets,states,instruments,notes,scenarios,preAnswers:answers,...(planAnswers?{planAnswers}:{})}})}).then(()=>setSaveState('saved')).catch(()=>setSaveState('error'));},800);
  return ()=>clearTimeout(timer);},[templateId,markets,states,instruments,notes,scenarios,answers,planAnswers]);
 const template=templates?.find(x=>x.id===templateId)??null;
 const preBlocks=template?.pre??legacyTemplate(lang).pre;
 // Step 2: the format's plan (or the default plan with the saved rules). Today's answers start from it.
 const planBlocks=useMemo(()=>data?planOf(template,data.plan.rules,lang):null,[template,data,lang]);
 useEffect(()=>{if(!planBlocks||!templateId)return;
  const draft=planFromDraft.current;planFromDraft.current=null;
  if(draft&&draft.templateId===templateId){setPlanAnswers(draft.answers);return;}
  const start=initialPlanAnswers(planBlocks);
  if(data?.plan.intention&&planBlocks.some(b=>b.id===PLAN_IDS.intention))start[PLAN_IDS.intention]=data.plan.intention;
  setPlanAnswers(start);},[planBlocks,templateId]);// eslint-disable-line react-hooks/exhaustive-deps
 const rules:SessionRules|null=useMemo(()=>planBlocks&&planAnswers?rulesFromPlan(planBlocks,planAnswers):null,[planBlocks,planAnswers]);
 const planMissing=planBlocks&&planAnswers?missingRequired(planBlocks,planAnswers,{}):[];
 const columns:Columns={markets,state:states,instruments,notes,scenarios,screenshot};
 const onColumn=<K extends keyof Columns>(k:K,v:Columns[K])=>{if(k==='markets')setMarkets(v as Market[]);else if(k==='state')setStates(v as StateValue);else if(k==='instruments')setInstruments(v as DraftInstrument[]);else if(k==='notes')setNotes(v as string);else if(k==='scenarios')setScenarios(v as string);else if(k==='screenshot')setScreenshot(v as File|null);};
 const missing=missingRequired(preBlocks,answers,{markets,state:states,instruments,notes,scenarios,screenshot:screenshot?'1':''});
 useEffect(()=>{if(!data)return;
  const usable=accounts.filter(a=>!data.accountInfo.find(i=>i.accountId===a.id)?.breached).map(a=>a.id);
  setChosen(scope.accountIds.filter(id=>usable.includes(id)));},[data,accounts,scope.accountIds]);
 const info=useMemo(()=>new Map((data?.accountInfo||[]).map(i=>[i.accountId,i])),[data]);
 const today=new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}).format(new Date());
 const riskPct=rules?.riskPct.enabled?rules.riskPct.value:null;

 async function begin(){
  if(preview||!rules||!planBlocks||!planAnswers)return;if(!chosen.length){setError(t('session.chooseAccount'));return;}
  setBusy(true);setError('');
  try{
   const {sessionId}=await api<{sessionId:string}>('/api/sessions',{method:'POST',body:JSON.stringify({localDate:localTradeDate(),markets,...states,intention:planIntention(planAnswers),rules,notes,scenarios,shared,savePlan:false,
    template:{...(template?{id:template.id,name:template.name,pre:template.pre,post:template.post}:{name:legacyTemplate(lang).name,pre:legacyTemplate(lang).pre,post:legacyTemplate(lang).post}),plan:planBlocks},preAnswers:answers,planAnswers,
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
    {step===2&&<div className="form-stack">
     {!planBlocks||!planAnswers?<p className="table-status" role="status">{t('common.loading')}</p>
      :<BlockForm blocks={planBlocks} answers={planAnswers} columns={{}} mode="fill" previewOnly={Boolean(preview)} accountNames={Object.fromEntries(accounts.map(a=>[a.id,a.name]))}
        onAnswer={(id,v)=>setPlanAnswers(a=>({...(a??{}),[id]:v}))}/>}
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
     {step<3?<Button type="button" disabled={!data||(step===1&&missing.length>0)||(step===2&&(!planAnswers||planMissing.length>0))} title={step===1&&missing.length?fill(t('templates.requiredMissing'),{fields:missing.map(b=>tx(b.label)).join(', ')}):step===2&&planMissing.length?fill(t('templates.requiredMissing'),{fields:planMissing.map(b=>tx(b.label)).join(', ')}):undefined} onClick={()=>setStep(s=>s+1)}>{t('session.next')}</Button>:preview?<Button type="button" onClick={onClose}>{t('builder.previewDone')}</Button>:<Button type="button" className="begin-session" loading={busy} onClick={()=>void begin()}>{t('session.begin')}</Button>}</div>
   </div>
  </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
