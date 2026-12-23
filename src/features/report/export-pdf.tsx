'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {Check,ChevronDown,Download,FileDown,LoaderCircle,X} from 'lucide-react';
import {Button,ErrorMessage} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {localTradeDate} from '@/lib/trade-date';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import {DEFAULT_SECTIONS,SECTIONS,defaultPageSize,estimateMb,presetRange,reportFileName,runsInBackground,sectionPages,
 type Look,type PageSize,type PeriodPreset,type ReportCounts,type ResultUnits,type SectionKey,type FundingSummary} from '@/lib/report/journal-model';
import {LAST_FUNDING_KEY,fundingSummarySchema} from '@/lib/report/simulation-summary';

const STORE='tradedata:pdf-export';
type Saved={preset:PeriodPreset;from:string;to:string;accounts:string;sections:SectionKey[];screenshots:boolean;units:ResultUnits;pageSize:PageSize;look:Look};
type Status={kind:'idle'}|{kind:'working'}|{kind:'queued';id:string}|{kind:'ready';id:string;pages:number|null}|{kind:'failed'};

function loadSaved(today:string):Saved{
 const fallback:Saved={preset:'3months',...presetRange('3months',today),accounts:'current',sections:DEFAULT_SECTIONS,screenshots:true,units:'both',
  pageSize:typeof navigator==='undefined'?'letter':defaultPageSize(navigator.languages?.length?navigator.languages:[navigator.language]),look:'light'};
 try{const raw=JSON.parse(localStorage.getItem(STORE)||'null') as Partial<Saved>|null;if(!raw)return fallback;
  return {...fallback,...raw,sections:(raw.sections||fallback.sections).filter(s=>SECTIONS.includes(s)),...(raw.preset&&raw.preset!=='custom'?presetRange(raw.preset,today):{})};}catch{return fallback;}
}

/** "Download your journal as PDF": choose period, accounts and sections, see a live preview, download. */
export function ExportPdfDialog({open,onOpenChange}:{open:boolean;onOpenChange:(open:boolean)=>void}){
 return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/>
  <Dialog.Content className="dialog-content export-modal" aria-describedby="export-subtitle">{open&&<ExportBody onClose={()=>onOpenChange(false)}/>}</Dialog.Content>
 </Dialog.Portal></Dialog.Root>;
}

function ExportBody({onClose}:{onClose:()=>void}){
 const {t,language}=useLanguage(),{scope,accounts,countBy}=useWorkspace(),today=localTradeDate();
 const [o,setO]=useState<Saved>(()=>loadSaved(today)),[counts,setCounts]=useState<ReportCounts|null>(null),[error,setError]=useState(''),[status,setStatus]=useState<Status>({kind:'idle'});
 const set=(patch:Partial<Saved>)=>setO(x=>({...x,...patch}));
 useEffect(()=>{try{localStorage.setItem(STORE,JSON.stringify(o));}catch{/* not saved: next time starts from defaults */}},[o]);
 const scopeKey=o.accounts==='current'?scope.key:o.accounts==='all'?'all':o.accounts;
 const validRange=/^\d{4}-\d{2}-\d{2}$/.test(o.from)&&/^\d{4}-\d{2}-\d{2}$/.test(o.to)&&o.from<=o.to;
 // The latest Simulador de fondeo run in this browser (the old Monte Carlo page is gone; its saved run is not used).
 const simulation=useMemo<FundingSummary|null>(()=>{
  try{const r=fundingSummarySchema.safeParse(JSON.parse(localStorage.getItem(LAST_FUNDING_KEY)||'null'));return r.success?r.data:null;}catch{return null;}
 },[]);
 // Counts for the preview, for this period and these accounts.
 useEffect(()=>{if(!validRange)return;let live=true;setCounts(null);const timer=setTimeout(()=>{
  api<{counts:ReportCounts}>(`/api/report/journal?${new URLSearchParams({scope:scopeKey,from:o.from,to:o.to,countBy})}`).then(r=>{if(live)setCounts({...r.counts,hasSimulation:Boolean(simulation)});}).catch(e=>{if(live)setError(message(e));});
 },250);return ()=>{live=false;clearTimeout(timer);};},[scopeKey,o.from,o.to,countBy,validRange,simulation]);
 // A background export: check until it is ready.
 useEffect(()=>{if(status.kind!=='queued')return;let tries=0;const timer=setInterval(async()=>{tries++;
  try{const r=await api<{status:string;pages:number|null}>(`/api/report/exports/${status.id}?status=1`);
   if(r.status==='ready'){setStatus({kind:'ready',id:status.id,pages:r.pages});clearInterval(timer);}
   else if(r.status==='failed'){setStatus({kind:'failed'});clearInterval(timer);}}catch{/* keep waiting */}
  if(tries>75)clearInterval(timer);},4000);return ()=>clearInterval(timer);},[status]);
 const chosen=SECTIONS.filter(s=>o.sections.includes(s));
 const pagesOf=(s:SectionKey)=>counts?sectionPages(s,counts):null;
 const pages=counts?chosen.reduce((n,s)=>n+sectionPages(s,counts),0):null;
 const background=pages!==null&&runsInBackground(pages,chosen,o.screenshots&&chosen.includes('details'));
 const short=(d:string)=>new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`));
 const presetLabel=(p:PeriodPreset)=>{const label=t(`report.period.${p}` as MessageKey);if(p==='custom')return label;const r=presetRange(p,today);return `${label} · ${short(r.from)} – ${short(r.to)}`;};
 const scopeAccounts=accounts.filter(a=>scope.accountIds.includes(a.id));
 const accountsLabel=(names:string[])=>`${names.length===1?names[0]:fill(t('report.accountsCount'),{count:names.length})}${names.length>1?` · ${names.map(n=>n.split(' ')[0]).join(', ')}`:''}`;
 async function download(){
  if(!chosen.length){setError(t('report.nothing'));return;}
  if(!validRange){setError(t('report.invalidRange'));return;}
  setError('');setStatus({kind:'working'});
  try{
   const response=await fetch('/api/report/journal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:scopeKey,countBy,from:o.from,to:o.to,sections:chosen,
    screenshots:o.screenshots&&chosen.includes('details'),units:o.units,pageSize:o.pageSize,look:o.look,language,simulation:chosen.includes('montecarlo')?simulation:null})});
   if(response.status===202){const {exportId}=await response.json() as {exportId:string};setStatus({kind:'queued',id:exportId});return;}
   if(!response.ok){const body=await response.json().catch(()=>({})) as {error?:string};throw new Error(body.error||t('report.failed'));}
   const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download=reportFileName(o.from,o.to);document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10_000);
   setStatus({kind:'idle'});onClose();
  }catch(e){setError(message(e));setStatus({kind:'idle'});}
 }
 const seg=<K extends 'units'|'pageSize'|'look'>(key:K,values:Saved[K][],label:(v:Saved[K])=>string,title:string)=><div className="export-seg"><span className="export-label">{title}</span>
  <div className="segmented" role="radiogroup" aria-label={title}>{values.map(v=><button type="button" key={String(v)} role="radio" aria-checked={o[key]===v} className={o[key]===v?'selected':''} onClick={()=>set({[key]:v} as Partial<Saved>)}>{label(v)}</button>)}</div></div>;
 return <div className="export-grid">
  <section className="export-form">
   <div className="export-head"><span className="eyebrow">{t('report.eyebrow')}</span><Dialog.Title>{t('report.title')}</Dialog.Title><p id="export-subtitle" className="muted">{t('report.subtitle')}</p></div>
   <div className="export-row">
    <label className="export-field"><span className="export-label">{t('report.period')}</span>
     <select value={o.preset} onChange={e=>{const p=e.target.value as PeriodPreset;set(p==='custom'?{preset:p}:{preset:p,...presetRange(p,today)});}}>{(['month','3months','year','custom'] as const).map(p=><option key={p} value={p}>{presetLabel(p)}</option>)}</select></label>
    <label className="export-field"><span className="export-label">{t('report.accounts')}</span>
     <select value={o.accounts} onChange={e=>set({accounts:e.target.value})}>
      <option value="current">{`${t('report.accountsCurrent')} · ${accountsLabel(scopeAccounts.map(a=>a.name))}`}</option>
      <option value="all">{`${t('report.accountsAll')} · ${accounts.length}`}</option>
      {accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
   </div>
   {o.preset==='custom'&&<div className="export-row"><label className="export-field"><span className="export-label">{t('report.from')}</span><input type="date" value={o.from} max={o.to} onChange={e=>set({from:e.target.value})}/></label>
    <label className="export-field"><span className="export-label">{t('report.to')}</span><input type="date" value={o.to} min={o.from} max={today} onChange={e=>set({to:e.target.value})}/></label></div>}
   <div className="export-include"><span className="export-label">{t('report.include')}</span>
    <button type="button" className="text-link" onClick={()=>set({sections:chosen.length===SECTIONS.length?[]:[...SECTIONS]})}>{t(chosen.length===SECTIONS.length?'report.clearAll':'report.selectAll')}</button></div>
   <div className="export-sections">{SECTIONS.map(s=>{const on=o.sections.includes(s),n=pagesOf(s);return <div key={s} className={`export-section ${on?'on':''}`}>
    <label className="export-section-main"><input type="checkbox" checked={on} onChange={()=>set({sections:on?o.sections.filter(x=>x!==s):[...o.sections,s]})}/><span className="export-check" aria-hidden="true">{on&&<Check size={12}/>}</span>
     <span className="export-section-text"><strong>{t(`report.section.${s}` as MessageKey)}</strong><small>{t(`report.section.${s}Text` as MessageKey)}</small></span>
     <span className="export-pages">{n===null?'…':n===1?t('report.page1'):fill(t('report.pages'),{count:n})}</span></label>
    {s==='details'&&on&&<label className="export-sub"><input type="checkbox" checked={o.screenshots} onChange={e=>set({screenshots:e.target.checked})}/><span className="export-check small" aria-hidden="true">{o.screenshots&&<Check size={10}/>}</span>{t('report.screenshots')}<small> · {t('report.biggerFile')}</small></label>}
    {s==='montecarlo'&&on&&!simulation&&<small className="export-warn">{t('report.noSimulation')}</small>}
   </div>;})}</div>
   <div className="export-options">
    {seg('units',['both','usd','r'],v=>t(`report.units.${v}` as MessageKey),t('report.showIn'))}
    {seg('pageSize',['letter','a4'],v=>t(v==='letter'?'report.letter':'report.a4'),t('report.pageSize'))}
    {seg('look',['light','dark'],v=>t(v==='light'?'report.light':'report.dark'),t('report.look'))}
   </div>
  </section>
  <section className="export-preview">
   <div className="export-preview-head"><h3>{t('report.preview')}</h3><span className="muted">{pages===null||!counts?t('report.counting'):fill(t('report.previewMeta'),{pages,mb:estimateMb(chosen,counts,o.screenshots)})}</span>
    <Dialog.Close className="icon-button export-close" aria-label={t('common.closeDialog')}><X size={18}/></Dialog.Close></div>
   <div className="export-thumbs">{chosen.map(s=>{const n=pagesOf(s);return <figure key={s} className="export-thumb-wrap"><div className={`export-thumb ${o.look} kind-${s}`} aria-hidden="true"><Thumb kind={s}/>{n!==null&&n>1&&<span className="export-more">+{n-1}</span>}</div><figcaption>{t(`report.section.${s}` as MessageKey)}</figcaption></figure>;})}</div>
   <ErrorMessage error={error}/>
   <div className="export-foot">
    <span className="muted export-status" role="status">{status.kind==='working'?<><LoaderCircle size={14} className="spin"/>{t('report.preparing')}</>:status.kind==='queued'?<><LoaderCircle size={14} className="spin"/>{t('report.queued')}</>
     :status.kind==='ready'?<>{t('report.ready')} <a className="text-link" href={`/api/report/exports/${status.id}`}>{t('report.downloadNow')}</a></>:status.kind==='failed'?t('report.failed'):background?t('report.background'):t('report.readySoon')}</span>
    <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>{t('report.cancel')}</Button>
     <Button loading={status.kind==='working'} disabled={!chosen.length||!validRange||status.kind==='queued'} onClick={()=>void download()}><Download size={16}/>{t('report.downloadPdf')}</Button></div>
   </div>
  </section>
 </div>;
}

/** A schematic page for the preview (the real pages are built on the server). */
function Thumb({kind}:{kind:SectionKey}){
 const lines=(n:number,from=0)=>Array.from({length:n},(_,i)=><i key={i} className="tl" style={{width:`${92-((i+from)%3)*14}%`}}/>);
 const curve=<svg viewBox="0 0 100 40" className="tc"><polyline points="2,34 14,26 24,30 36,18 46,22 58,12 70,16 84,6 98,4"/></svg>;
 switch(kind){
  case 'cover':return <><b className="tb"/><div className="tbox2"><i/><i/><i/><i/></div><i className="tline accent"/>{lines(3)}</>;
  case 'overview':return <><b className="tb"/><div className="tbox3"><i/><i/><i/></div>{curve}{lines(2)}</>;
  case 'journal':return <><b className="tb"/><i className="thead"/>{lines(8)}</>;
  case 'details':return <><b className="tb"/><div className="tpanel">{curve}</div>{lines(4)}</>;
  case 'calendar':return <><b className="tb"/><div className="tcal">{Array.from({length:25},(_,i)=><i key={i}/>)}</div><i className="tline"/></>;
  case 'statistics':return <><b className="tb"/><i className="thead"/><svg viewBox="0 0 100 40" className="tbars">{[18,30,14,36,26].map((h,i)=><rect key={i} x={8+i*18} y={40-h} width="10" height={h}/>)}</svg>{lines(3)}</>;
  case 'sessions':return <><b className="tb"/><i className="thead"/>{lines(3)}<i className="thead"/>{lines(3,1)}</>;
  case 'funded':return <><b className="tb"/><div className="tbox3"><i/><i/><i/></div><i className="thead"/>{lines(4)}</>;
  case 'montecarlo':return <><b className="tb"/><svg viewBox="0 0 100 40" className="tc multi">{[0,1,2,3].map(k=><polyline key={k} points={`2,30 ${20},${26-k*3} 40,${28-k*5} 60,${22-k*4} 80,${20-k*3} 98,${16-k*4}`}/>)}</svg>{lines(4)}</>;
 }
}

/** Export menu for page headers: Download PDF, plus CSV where the page already offered it. */
export function ExportMenu({onCsv,csvBusy=false}:{onCsv?:()=>void;csvBusy?:boolean}){
 const {t}=useLanguage(),[open,setOpen]=useState(false),[dialog,setDialog]=useState(false),ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!open)return;const close=(e:MouseEvent)=>{if(!ref.current?.contains(e.target as Node))setOpen(false);};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};
  document.addEventListener('mousedown',close);document.addEventListener('keydown',esc);return ()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',esc);};},[open]);
 return <div className="export-menu" ref={ref}>
  <Button variant="secondary" loading={csvBusy} aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Download size={16}/>{t('report.export')}<ChevronDown size={14}/></Button>
  {open&&<div className="export-menu-list" role="menu">
   <button type="button" role="menuitem" onClick={()=>{setOpen(false);setDialog(true);}}><FileDown size={15}/>{t('report.downloadPdf')}</button>
   {onCsv&&<button type="button" role="menuitem" onClick={()=>{setOpen(false);onCsv();}}><Download size={15}/>{t('report.exportCsv')}</button>}
  </div>}
  <ExportPdfDialog open={dialog} onOpenChange={setDialog}/>
 </div>;
}
