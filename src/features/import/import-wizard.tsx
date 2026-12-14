'use client';
import {useEffect,useMemo,useRef,useState,type ClipboardEvent,type DragEvent} from 'react';
import Link from 'next/link';
import {Check,ChevronDown,CircleCheck,Download,FileSpreadsheet,Upload} from 'lucide-react';
import {Button,ErrorMessage,Modal} from '@/components/ui';
import {ApiError,api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {supabaseBrowser} from '@/lib/supabase/browser';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import {ImportDialog} from '@/features/workspace/import-dialog';
import {InstrumentBrowser} from '@/features/instruments/instrument-picker';
import {InstrumentLabel} from '@/components/instrument-icon';
import {SOURCES,MAX_UPLOAD_BYTES,sourceByKey,type SourceKey} from '@/lib/import/sources';
import {TARGETS,REQUIRED,type ColumnMatch,type MappingValue,type DateOrder} from '@/lib/import/fields';
import {looksLikeFills} from '@/lib/import/fills';
import {FILL_SOURCES} from '@/lib/import/presets';
import type {FieldCards} from '@/lib/import/review';
import type {NumberFormat} from '@/lib/import/normalize';
import {ReviewValues,type AutoRow,type ProblemRow,type Symbol} from './review-values';
import {TargetAccount} from './target-account';
import {relevantPreviousImport,resolveImportTarget,type PreviousImport} from '@/lib/import/target';
import {undoImportJob} from '@/lib/import/undo';
import {localMoney,localNumber,localPercent,localR,type Lang} from '@/lib/format';
import {RefreshCw} from 'lucide-react';

type Account={id:string;name:string;initialBalance:string;defaultRiskPercent:string|null;currency:string};
type Analysis={lastAccountId?:string|null;job:{id:string;source:string;fileName:string;rows:number;columns:number};sheets:{name:string;rows:number}[];selectedSheets:string[];metatrader?:{kind:string;account:string;skipped:number}|null;pdf?:{pages:number;textPages:number;scannedPages:number}|null;preview?:string[][]|null;notion?:{pagesWithNotes:number;images:number;imageRows:number;skippedImages:number;pagesFound:number}|null;columns:ColumnMatch[];samples:string[][];remembered:boolean;dateOrder:{order:'mdy'|'dmy'|null;certain:boolean;conflict?:boolean};accounts:Account[]};
type Summary={approvedDuplicates?:number;rowFix?:number;decisions?:number;autoFixed?:number;groupedFills?:number;groupedTrades?:number;ready:number;needsFix:number;duplicates:number;skipped:number;warnings:number;total:number;noStop:number;estimated:number;notes:number;shots:number;netUsd:number;netR:number|null;from:string|null;to:string|null};
type Outcome={imported:number;skipped:number;rejected:number;duplicates:number;warnings:number;grouped:number;total:number};
const BUCKET='journal-imports';

async function sha256(file:File){const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');}
const browserZone=()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';}catch{return 'UTC';}};
const zones=()=>{try{return (Intl as unknown as {supportedValuesOf:(k:string)=>string[]}).supportedValuesOf('timeZone');}catch{return ['UTC','America/Mexico_City','America/New_York','Europe/London'];}};

/** "Bring your journal to TradeData": choose and upload, match columns, review and import. */
export function ImportWizard(){
 const {t,language}=useLanguage(),{scope,refresh,notify,accounts:allAccounts}=useWorkspace();
 const [step,setStep]=useState<1|2|3|4|5>(1),[error,setError]=useState(''),[busy,setBusy]=useState<''|'upload'|'parse'|'review'|'import'|'undo'>('');
 const [source,setSource]=useState<SourceKey>('csv'),[file,setFile]=useState<File|null>(null),[workbook,setWorkbook]=useState(false);
 const [already,setAlready]=useState<{jobId:string;path:string;token:string;fileName:string;importedAt:string;previous:{accountName:string;sameAccount:boolean}|null;target:{id:string;name:string}|null}|null>(null);
 const [analysis,setAnalysis]=useState<Analysis|null>(null),[columns,setColumns]=useState<ColumnMatch[]>([]);
 const [accountId,setAccountId]=useState(''),[dateOrder,setDateOrder]=useState<DateOrder>('auto'),[fromZone,setFromZone]=useState(browserZone()),toZone=useMemo(browserZone,[]);
 const [symbols,setSymbols]=useState<Symbol[]>([]),[aliases,setAliases]=useState<Record<string,string>>({}),[picking,setPicking]=useState<string|null>(null);
 const [pdfChecked,setPdfChecked]=useState(false);
 const [sheetPick,setSheetPick]=useState<string[]>([]),[groupFills,setGroupFills]=useState<boolean|null>(null);
 const [summary,setSummary]=useState<Summary|null>(null),[fields,setFields]=useState<FieldCards|null>(null),[problems,setProblems]=useState<ProblemRow[]>([]),[problemTotal,setProblemTotal]=useState(0),[problemPage,setProblemPage]=useState(1);
 const [numberFormats,setNumberFormats]=useState<Record<string,NumberFormat>>({}),[directionMap,setDirectionMap]=useState<Record<string,'long'|'short'>>({});
 const [noAuto,setNoAuto]=useState<string[]>([]),[autoRows,setAutoRows]=useState<AutoRow[]>([]),[rowPick,setRowPick]=useState<number|null>(null);
 // The import's own destination: created here or picked in "Importar en" (never moved by the rest of the app).
 const [createdAccount,setCreatedAccount]=useState<string|null>(null),[duplicateRows,setDuplicateRows]=useState<ProblemRow[]>([]);
 const [retry,setRetry]=useState<{run:()=>void}|null>(null),[saveWarning,setSaveWarning]=useState(false);
 // Server errors shown in the trader's language (never a raw validation message).
 const importError=(e:unknown)=>{if(e instanceof ApiError){if(e.code==='import_account_changed')return t('jimport.err.accountChanged');if(e.status>=500)return t('jimport.err.save');if(e.code==='import_account')return t('jimport.err.account');if(e.code==='import_settings')return t('jimport.err.settings');if(e.status===422&&/[a-zA-Z]+(\.\w+)*: /.test(e.message))return t('jimport.err.invalid');}return message(e);};
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const [progress,setProgress]=useState({done:0,total:0}),[result,setResult]=useState<{imported:number;outcome:Outcome|null}|null>(null);
 // Singular wording when the count is 1.
 const n=(key:string,count:number,extra:Record<string,string|number>={})=>count===1?t(`${key}1` as MessageKey):fill(t(key as MessageKey),{count,...extra});
 const src=sourceByKey(source)!,sourceName=(k:SourceKey)=>k==='csv'?t('jimport.anyCsv'):k==='other'?t('jimport.other'):sourceByKey(k)!.name;
 const jobId=analysis?.job.id??'';
 // "Import from my broker" and other links can open the wizard on a source (?source=metatrader).
 useEffect(()=>{const k=new URLSearchParams(window.location.search).get('source');if(k&&sourceByKey(k as SourceKey)?.enabled)setSource(k as SourceKey);},[]);

 // ---- Step 1: upload ----
 function choose(f:File|null|undefined){
  if(!f)return;setError('');
  const ext=f.name.toLowerCase().split('.').pop()||'';
  if(ext==='xls'){setError(t('jimport.xls'));return;}
  if(!src.extensions.includes(ext)){setError(fill(t('jimport.wrongType'),{types:src.extensions.map(e=>`.${e}`).join(', ')}));return;}
  if(f.size>MAX_UPLOAD_BYTES){setError(t('jimport.tooBig'));return;}
  setFile(f);
 }
 async function start(){
  if(!file)return;setBusy('upload');setError('');
  try{
   const created=await api<{jobId:string;path:string;token:string;lastAccountId:string|null;alreadyImported:{fileName:string;importedAt:string;imports:PreviousImport[]}|null}>('/api/imports',{method:'POST',body:JSON.stringify({source,fileName:file.name,size:file.size,sha256:await sha256(file)})});
   if(created.alreadyImported){
    // Where the trades will go (resolved as the import does) and where this file went before, compared by account id.
    const target=resolveImportTarget({topBar:scope.accountIds,lastUsed:created.lastAccountId,accounts:allAccounts});
    const previous=relevantPreviousImport(created.alreadyImported.imports,target?.id);
    setAlready({...created,...created.alreadyImported,importedAt:previous?.importedAt??created.alreadyImported.importedAt,previous:previous?{accountName:previous.accountName,sameAccount:previous.sameAccount}:null,
     target:target?{id:target.id,name:allAccounts.find(a=>a.id===target.id)?.name??''}:null});setBusy('');return;}
   await upload(created.jobId,created.path,created.token);
  }catch(e){setError(importError(e));setBusy('');}
 }
 async function upload(id:string,path:string,token:string){
  // The destination named in the "already imported" dialog is the one this import keeps.
  const fromDialog=already?.target?.id??null;
  setBusy('upload');setAlready(null);
  try{
   const {error:upErr}=await supabaseBrowser().storage.from(BUCKET).uploadToSignedUrl(path,token,file!,{contentType:file!.type||'text/csv'});
   if(upErr)throw new Error(upErr.message);
   setBusy('parse');
   const a=await api<Analysis>(`/api/imports/${id}/parse`,{method:'POST'});
   setAnalysis(a);setColumns(a.columns);setDateOrder(a.dateOrder.order??'auto');setNumberFormats({});setDirectionMap({});setNoAuto([]);setSheetPick(a.selectedSheets||[]);
   // MetaTrader times are the broker's server time: most brokers use GMT+2 / GMT+3 (Eastern European time).
   if(a.metatrader)setFromZone('Europe/Athens');
   // The destination, resolved once for this import: one account selected in the top bar, else the previous
   // import's account; with neither, the trader chooses (never an arbitrary one). Created/picked accounts come later.
   setCreatedAccount(null);setAccountId((fromDialog&&a.accounts.some(x=>x.id===fromDialog)?fromDialog:null)??resolveImportTarget({topBar:scope.accountIds,lastUsed:a.lastAccountId,accounts:a.accounts})?.id??'');
   setStep(2);
  }catch(e){setError(importError(e));}finally{setBusy('');}
 }
 // A different set of sheets: read the workbook again with them.
 async function applySheets(){
  if(!sheetPick.length){setError(t('jimport.sheetNone'));return;}
  setBusy('parse');setError('');
  try{const a=await api<Analysis>(`/api/imports/${jobId}/parse`,{method:'POST',body:JSON.stringify({sheets:sheetPick})});setAnalysis(a);setColumns(a.columns);setDateOrder(a.dateOrder.order??'auto');setSheetPick(a.selectedSheets);}
  catch(e){setError(importError(e));}finally{setBusy('');}
 }
 async function cancelAlready(){if(already)await api(`/api/imports/${already.jobId}`,{method:'DELETE'}).catch(()=>{});setAlready(null);}
 const onPaste=(e:ClipboardEvent)=>{const f=e.clipboardData.files[0];if(f){e.preventDefault();choose(f);}};
 const onDrop=(e:DragEvent)=>{e.preventDefault();choose(e.dataTransfer.files[0]);};

 // ---- Step 2: columns and instruments ----
 const mapping=useMemo(()=>Object.fromEntries(columns.map(c=>[c.header,c.target])),[columns]);
 const has=(t:MappingValue)=>Object.values(mapping).includes(t);
 const fillsLike=looksLikeFills(mapping),grouping=groupFills??fillsLike;
 const hasResult=has('netPnl')||has('grossPnl')||has('rResult')||(has('exit')&&has('entry')&&has('size'))||(grouping&&has('entry')&&has('size'));
 const instrumentColumn=columns.find(c=>c.target==='instrument')?.header??'';
 useEffect(()=>{if((step!==2&&step!==3)||!jobId||!instrumentColumn){setSymbols([]);return;}let live=true;
  api<{symbols:Symbol[]}>(`/api/imports/${jobId}/symbols`,{method:'POST',body:JSON.stringify({column:instrumentColumn,aliases,noAuto})}).then(r=>{if(live)setSymbols(r.symbols);}).catch(()=>{});
  return ()=>{live=false;};},[step,jobId,instrumentColumn,aliases,noAuto]);
 const setTarget=(header:string,target:MappingValue)=>setColumns(cs=>cs.map(c=>{
  if(c.header===header)return {header,target,status:target==='ignore'?'ignored':'matched'};
  // One column per field (except notes, tags and screenshots, which can combine).
  if(target!=='ignore'&&!['notes','tags','screenshots'].includes(target)&&c.target===target)return {header:c.header,target:'ignore',status:'ignored'};
  return c;}));
 const missingRequired=[...REQUIRED.filter(r=>!has(r)).map(r=>t(`jimport.req.${r==='openTime'?'date':r}` as MessageKey)),...(hasResult?[]:[t('jimport.req.result')])];
 // Steps 2→3, and every choice made in step 3: the whole file is read again with it. Nothing is saved as a trade.
 async function review(over:{dateOrder?:DateOrder;numberFormats?:Record<string,NumberFormat>;directionMap?:Record<string,'long'|'short'>;aliases?:Record<string,string>;noAuto?:string[];accountId?:string}={}){
  const target=over.accountId??accountId;
  if(!UUID.test(target)){setError(t('jimport.err.account'));return;}
  if(missingRequired.length){setError(fill(t('jimport.missingRequired'),{fields:missingRequired.join(', ')}));return;}
  if(analysis?.pdf&&!pdfChecked){setError(t('jimport.pdfConfirmFirst'));return;}
  const body={mapping,accountId:target,fromZone,toZone,dateOrder:over.dateOrder??dateOrder,numberFormats:over.numberFormats??numberFormats,directionMap:over.directionMap??directionMap,aliases:over.aliases??aliases,noAuto:over.noAuto??noAuto,language:language==='es'?'es':'en',groupFills:grouping,pdfChecked};
  setBusy('review');setError('');setRetry(null);
  try{
   // One answer holds the counts and every list of the review, so they always describe the same rows.
   const r=await api<{summary:Summary;fields:FieldCards;rows:ProblemRow[];total:number;autoRows:AutoRow[];duplicateRows:ProblemRow[];warnings:string[];accountId:string}>(`/api/imports/${jobId}/review`,{method:'POST',body:JSON.stringify(body)});
   if(r.accountId!==target)throw new Error(t('jimport.err.accountChanged'));
   setSummary(r.summary);setFields(r.fields);setProblems(r.rows);setProblemTotal(r.total);setProblemPage(1);setAutoRows(r.autoRows);setDuplicateRows(r.duplicateRows);
   setSaveWarning(r.warnings.length>0);setStep(s=>s<3?3:s);}
  // The choice stays applied in this import; the trader can retry the same request.
  catch(e){setError(importError(e));setRetry({run:()=>void review(over)});}finally{setBusy('');}
 }
 async function loadProblems(p:number){try{const r=await api<{rows:ProblemRow[];total:number}>(`/api/imports/${jobId}/rows?filter=problems&page=${p}`);setProblems(r.rows);setProblemTotal(r.total);setProblemPage(p);}catch(e){setError(importError(e));setRetry({run:()=>void loadProblems(p)});}}
 const undoAuto=(key:string)=>{const next=[...new Set([...noAuto,key])];setNoAuto(next);void review({noAuto:next});};
 const redoAuto=(key:string)=>{const next=noAuto.filter(k=>k!==key);setNoAuto(next);void review({noAuto:next});};
 const chooseDate=(o:'dmy'|'mdy')=>{setDateOrder(o);void review({dateOrder:o});};
 const chooseNumber=(h:string,f:NumberFormat)=>{const next={...numberFormats,[h]:f};setNumberFormats(next);void review({numberFormats:next});};
 const chooseDirection=(raw:string,side:'long'|'short')=>{const next={...directionMap,[raw]:side};setDirectionMap(next);void review({directionMap:next});};
 // A new destination: everything decided so far stays; duplicates are checked again against that account.
 const changeTarget=(id:string,created=false)=>{if(created)setCreatedAccount(id);setAccountId(id);if(step>=3)void review({accountId:id});};
 async function fixRow(row:number,fix:Record<string,unknown>,applyToSame:boolean){
  setBusy('review');setError('');setRetry(null);
  try{const r=await api<{rows:number}>(`/api/imports/${jobId}/rows`,{method:'PATCH',body:JSON.stringify({row,fix,applyToSame})});
   setBusy('');await review();notify(n('jimport.fix.done',r.rows));}
  catch(e){setError(importError(e));setRetry({run:()=>void fixRow(row,fix,applyToSame)});setBusy('');}
 }
 async function runImport(){
  if(!summary)return;setBusy('import');setError('');setRetry(null);setProgress({done:0,total:summary.ready});
  // Retrying is safe: only rows not yet saved as trades are imported.
  try{let done=0,outcome:Outcome|null=null;for(let i=0;i<200;i++){const r=await api<{imported:number;remaining:number;outcome?:Outcome}>(`/api/imports/${jobId}/commit`,{method:'POST'});done+=r.imported;setProgress({done,total:summary.ready});if(r.remaining===0){outcome=r.outcome??null;break;}}
   setResult({imported:done,outcome});setStep(5);await refresh();
   // "4 operaciones importadas en 2.1. Deshacer": this import (its id), undone exactly as from the import history.
   const id=jobId,account=selectedAccount?.name??'',imported=outcome?.imported??done;
   notify(fill(t(imported===1?'jimport.toast.imported1':'jimport.toast.imported'),{count:localNumber(imported,lang),account}),{label:t('jimport.toast.undo'),run:async()=>{
    try{const {removed,kept}=await undoImportJob(id);await refresh();notify(kept?fill(t('jimport.undoneKept'),{removed,kept}):fill(t('jimport.undone'),{removed}));}
    catch{notify(t('jimport.toast.cannotUndo'));}}});}
  catch(e){setError(`${t('jimport.err.notImported')} ${importError(e)}`);setRetry({run:()=>void runImport()});}finally{setBusy('');}
 }
 async function undo(){
  setBusy('undo');setError('');
  try{const {removed,kept}=await undoImportJob(jobId);
   notify(kept?fill(t('jimport.undoneKept'),{removed,kept}):fill(t('jimport.undone'),{removed}));setResult(null);setStep(1);setAnalysis(null);setFile(null);await refresh();}
  catch(e){setError(importError(e));}finally{setBusy('');}
 }
 const selectedAccount=analysis?.accounts.find(a=>a.id===accountId);
 // Numbers in the app's language (shared formatters): Spanish 1050,00 · 1,5% · +2,0R.
 const lang:Lang=language==='es'?'es':'en';
 const target=analysis?<TargetAccount accounts={analysis.accounts} accountId={accountId} source={analysis.job.source as SourceKey} sourceName={sourceName(analysis.job.source as SourceKey)} busy={busy!==''}
  onChange={id=>changeTarget(id)} onCreated={a=>{setAnalysis(x=>x?{...x,accounts:[...x.accounts.filter(y=>y.id!==a.id),a]}:x);changeTarget(a.id,true);void refresh();notify(t('jimport.account.created'));}}/>:null;
 // R from a real stop vs R estimated with the account's default risk (never shown as if it were planned).
 const defaultRisk=selectedAccount?.defaultRiskPercent?localPercent(Number(selectedAccount.defaultRiskPercent)*100,lang):null;
 const rLabel=(x:Summary)=>{if(x.netR===null)return t('jimport.kpi.noR');const r=localR(x.netR,lang);
  const estimated=Math.min(x.estimated,x.ready),fromStop=x.ready-estimated;
  if(estimated===0)return fill(t('jimport.kpi.rStop'),{r});
  if(fromStop===0)return fill(t('jimport.kpi.rEstimated'),{r,risk:defaultRisk??'—'});
  return fill(t('jimport.kpi.rMixed'),{r,stop:fromStop,estimated,risk:defaultRisk??'—'});};
 // Step 4: "4 operaciones a 1.1 · 3–28 nov 2026" (the trades that will really be imported, approved duplicates included).
 const range=(from:string|null,to:string|null)=>{if(!from||!to)return '';
  const es=language==='es',p=(x:string)=>{const d=new Date(`${x}T12:00:00Z`);return {day:d.getUTCDate(),year:d.getUTCFullYear(),
   month:new Intl.DateTimeFormat(es?'es-MX':'en-US',{month:'short',timeZone:'UTC'}).format(d).replace('.','')};};
  const a=p(from),b=p(to),dash='–';
  if(from===to)return es?`${a.day} ${a.month} ${a.year}`:`${a.month} ${a.day}, ${a.year}`;
  if(a.year===b.year&&a.month===b.month)return es?`${a.day}${dash}${b.day} ${a.month} ${a.year}`:`${a.month} ${a.day}${dash}${b.day}, ${a.year}`;
  if(a.year===b.year)return es?`${a.day} ${a.month} ${dash} ${b.day} ${b.month} ${a.year}`:`${a.month} ${a.day} ${dash} ${b.month} ${b.day}, ${a.year}`;
  return es?`${a.day} ${a.month} ${a.year} ${dash} ${b.day} ${b.month} ${b.year}`:`${a.month} ${a.day}, ${a.year} ${dash} ${b.month} ${b.day}, ${b.year}`;};
 // "«archivo» se importó el 11 dic 2026 en 6. Solo se saltan las operaciones que ya estén en la cuenta donde importas ahora (2.1)."
 const alreadyText=(a:NonNullable<typeof already>)=>{const name=a.fileName,date=fmtDate(a.importedAt?.slice(0,10)??null),where=a.previous?.accountName?fill(t('jimport.alreadyIn'),{account:a.previous.accountName}):'';
  return `${fill(t('jimport.alreadyWhen'),{name,date,where})} ${a.target?fill(t('jimport.alreadyScope'),{account:a.target.name}):t('jimport.alreadyScopeLater')}`;};
 const fmtDate=(d:string|null)=>d?new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`)):'—';
 const stepper=<ol className="import-steps">{([1,2,3,4] as const).map(n=><li key={n} className={step===n?'current':step>n?'done':''}><span>{step>n?<Check size={12}/>:n}</span>{t(`jimport.step${n}` as MessageKey)}</li>)}</ol>;

 return <div className="import-page">
  <span className="eyebrow">{t('jimport.eyebrow')}</span>
  <h1 className="import-title">{t('jimport.title')}</h1>
  <p className="muted import-lead">{t('jimport.description')}</p>
  {stepper}
  <ErrorMessage error={error}/>
  {error&&retry&&<div className="import-retry"><Button variant="secondary" disabled={busy!==''} onClick={()=>retry.run()}><RefreshCw size={14}/>{t('jimport.retry')}</Button></div>}
  {saveWarning&&step>=3&&!error&&<p className="info-note import-save-warning" role="status">{t('jimport.err.preference')} <button type="button" className="text-link" disabled={busy!==''} onClick={()=>void review()}>{t('jimport.retry')}</button></p>}

  {step===1&&<div className="import-step1">
   <details className="import-needs">
    <summary><FileSpreadsheet size={16}/><strong>{t('jimport.needsTitle')}</strong><ChevronDown size={15} className="chevron"/></summary>
    <div className="import-needs-body">
     <div><h3>{t('jimport.needsRequired')}</h3><ul>{(['date','instrument','direction','result'] as const).map(k=><li key={k}><Check size={13}/>{t(`jimport.needs.${k}`)}</li>)}</ul><p className="muted small">{t('jimport.needs.resultNote')}</p></div>
     <div><h3>{t('jimport.needsRecommended')}</h3><ul>{(['entry','stop','size','commission','notes','shots'] as const).map(k=><li key={k}>{t(`jimport.needs.${k}`)}</li>)}</ul></div>
     <div><h3>{t('jimport.needsStructure')}</h3><p>{t('jimport.needs.rows')}</p>
      <a className="button secondary" href={`/api/imports/template?lang=${language==='es'?'es':'en'}`} download><Download size={15}/>{t('jimport.template')}</a><p className="muted small">{t('jimport.templateHint')}</p></div>
    </div>
   </details>
   <div className="import-sources">
    {(['sheets','journals'] as const).map(group=><section key={group}><h2 className="import-group">{t(group==='sheets'?'jimport.groupSheets':'jimport.groupJournals')}</h2>
     <div className="import-source-grid">{SOURCES.filter(s=>s.group===group).map(s=><button type="button" key={s.key} className={`import-source ${source===s.key?'selected':''} ${s.enabled?'':'later'}`} aria-pressed={source===s.key} onClick={()=>{setSource(s.key);setError('');}}>
      <span className={`import-badge b-${s.key}`}>{s.badge}</span><span className="import-source-text"><strong>{sourceName(s.key)}</strong><small>{s.extensions.map(e=>`.${e}`).join(', ').replace(/, ([^,]*)$/,` ${language==='es'?'o':'or'} $1`)}</small></span>
      {s.beta&&<em className="import-tag beta">{t('jimport.beta')}</em>}{!s.enabled&&<em className="import-tag">{t('jimport.soon')}</em>}</button>)}</div></section>)}
    <p className="muted import-workbook">{t('jimport.workbookHint')} <button type="button" className="text-link" onClick={()=>setWorkbook(true)}>{t('jimport.workbookLink')}</button></p>
   </div>
   <aside className="import-panel" onPaste={onPaste}>
    <div className="import-panel-head"><span className={`import-badge b-${source}`}>{src.badge}</span><div><span className="eyebrow">{t('jimport.howTo')}</span><strong>{sourceName(source)}</strong></div></div>
    {src.enabled&&src.steps?<><ol className="import-howto">{src.steps[language==='es'?'es':'en'].map((s,i)=><li key={i}><span>{i+1}</span>{s}</li>)}</ol>
     {src.imports&&<p className="import-what"><strong>{t('jimport.whatComes')}</strong> {src.imports[language==='es'?'es':'en']}</p>}
     {!['csv','excel','other'].includes(source)&&<p className="muted small import-novisual">{t('jimport.noVisual')}</p>}
     <label className={`import-drop ${file?'has-file':''}`} onDragOver={e=>e.preventDefault()} onDrop={onDrop}>
      <input type="file" accept={src.accept} onChange={e=>{choose(e.target.files?.[0]);e.target.value='';}}/>
      <Upload size={22}/>{file?<><strong>{file.name}</strong><small>{localNumber(file.size/1024,lang,{max:0})} KB</small></>:<><strong>{t('jimport.drop')} <span className="text-link">{t('jimport.browse')}</span></strong><small>{fill(t('jimport.accepted'),{types:src.extensions.map(e=>`.${e}`).join(' or ')})}</small><small className="desktop-only">{t('jimport.paste')}</small></>}
     </label>
     <Button className="full-width" disabled={!file} loading={busy==='upload'||busy==='parse'} onClick={()=>void start()}>{busy==='upload'?t('jimport.uploading'):busy==='parse'?t('jimport.reading'):t('jimport.continue')}</Button></>
    :<div className="import-soon"><strong>{fill(t('jimport.soonTitle'),{source:sourceName(source)})}</strong><p className="muted">{t('jimport.soonText')}</p><Button variant="secondary" onClick={()=>setSource('csv')}>{t('jimport.anyCsv')}</Button></div>}
   </aside>
  </div>}

  {step===2&&analysis&&<div className="import-step2">
   <div className="import-file"><span className={`import-badge b-${analysis.job.source}`}>{sourceByKey(analysis.job.source)?.badge}</span>
    <div><strong>{analysis.job.fileName}</strong><small>{fill(t('jimport.fileMeta'),{source:sourceName(analysis.job.source as SourceKey),rows:localNumber(analysis.job.rows,lang),columns:analysis.job.columns})}{analysis.pdf&&` · ${fill(t('jimport.pdfMeta'),{pages:analysis.pdf.pages,text:analysis.pdf.textPages})}`}{analysis.metatrader&&` · ${fill(t('jimport.mtMeta'),{kind:analysis.metatrader.kind.toUpperCase(),account:analysis.metatrader.account||'—'})}`}{analysis.notion&&analysis.notion.pagesFound>0&&` · ${fill(t('jimport.notionMeta'),{pages:analysis.notion.pagesWithNotes,images:analysis.notion.images})}`}</small></div>
</div>
   {target}
   {analysis.notion&&analysis.job.fileName.toLowerCase().endsWith('.zip')&&analysis.notion.pagesFound===0&&<p className="info-note">{t('jimport.notionNoPages')}</p>}
   {analysis.pdf&&analysis.preview&&<div className="import-pdf"><div><strong>{t('jimport.pdfTitle')}</strong><p className="muted">{t('jimport.pdfText')}</p>{analysis.pdf.scannedPages>0&&<p className="warning-text">{fill(t('jimport.pdfScanned'),{count:analysis.pdf.scannedPages})}</p>}</div>
    <div className="import-table-wrap"><table className="import-preview"><thead><tr>{columns.map(c=><th key={c.header}>{c.header}</th>)}</tr></thead><tbody>{analysis.preview.map((r,i)=><tr key={i}>{r.map((v,k)=><td key={k}>{v||'—'}</td>)}</tr>)}</tbody></table></div>
    <label className="import-fills"><input type="checkbox" checked={pdfChecked} onChange={e=>setPdfChecked(e.target.checked)}/><span><strong>{t('jimport.pdfConfirm')}</strong></span></label></div>}
   {analysis.metatrader&&analysis.metatrader.skipped>0&&<p className="info-note">{n('jimport.mtSkipped',analysis.metatrader.skipped)}</p>}
   {analysis.notion&&analysis.notion.skippedImages>0&&<p className="info-note">{fill(t('jimport.notionSkipped'),{count:analysis.notion.skippedImages})}</p>}
   {analysis.sheets?.length>1&&<div className="import-sheets"><div><strong>{t('jimport.sheets')}</strong><p className="muted">{t('jimport.sheetsHint')}</p></div>
    <div className="import-sheet-list">{analysis.sheets.map(sh=><label key={sh.name} className={`soft-chip ${sheetPick.includes(sh.name)?'on':''}`}><input type="checkbox" checked={sheetPick.includes(sh.name)} onChange={()=>setSheetPick(p=>p.includes(sh.name)?p.filter(x=>x!==sh.name):[...p,sh.name])}/>{sh.name} · {n('jimport.sheetRows',sh.rows)}</label>)}</div>
    {(sheetPick.length!==analysis.selectedSheets.length||sheetPick.some(x=>!analysis.selectedSheets.includes(x)))&&<Button variant="secondary" loading={busy==='parse'} onClick={()=>void applySheets()}>{t('jimport.applySheets')}</Button>}</div>}
   <div className="import-required"><span>{t('jimport.required')}</span>{([['openTime','date'],['instrument','instrument'],['direction','direction']] as const).map(([target,key])=><em key={key} className={has(target)?'ok':''}>{has(target)&&<Check size={12}/>}{t(`jimport.req.${key}` as MessageKey)}</em>)}
    <em className={hasResult?'ok':''}>{hasResult&&<Check size={12}/>}{t('jimport.req.result')}</em>
    <small>{fill(t('jimport.matchedCount'),{matched:analysis.columns.filter(c=>c.status==='matched').length,total:analysis.columns.length})}</small></div>
   <div className="import-table-wrap"><table className="import-map">
    <thead><tr><th>{t('jimport.col.file')}</th><th>{t('jimport.col.goes')}</th><th>{t('jimport.col.sample')}</th><th>{t('jimport.col.status')}</th></tr></thead>
    <tbody>{columns.map((c,i)=><tr key={c.header} className={c.status}>
     <td><strong>{c.header}</strong></td>
     <td><select aria-label={`${t('jimport.col.goes')}: ${c.header}`} value={c.target} onChange={e=>setTarget(c.header,e.target.value as MappingValue)}>
      <option value="ignore">{t('jimport.target.ignore')}</option>{TARGETS.map(x=><option key={x} value={x}>{t(`jimport.target.${x}` as MessageKey)}</option>)}</select></td>
     <td className="import-sample"><span>{analysis.samples[i].join(' · ')||'—'}</span>{c.status==='check'&&c.reason&&<small>{t(`jimport.reason.${c.reason}` as MessageKey)}</small>}</td>
     <td><span className={`import-pill ${c.status}`}>{t(`jimport.status.${c.status}` as MessageKey)}</span></td></tr>)}</tbody></table></div>
   {(fillsLike||FILL_SOURCES.includes(analysis.job.source as SourceKey))&&<label className="import-fills"><input type="checkbox" checked={grouping} onChange={e=>setGroupFills(e.target.checked)}/><span><strong>{t('jimport.groupFills')}</strong><small>{t('jimport.groupFillsHint')}</small></span></label>}
   {analysis.metatrader&&<div className="import-zone-note"><strong>{t('jimport.mtZoneTitle')}</strong><p className="muted">{t('jimport.mtZoneText')}</p></div>}
   <div className="import-settings">
    <label><span>{t('jimport.fileZone')}</span><select value={fromZone} onChange={e=>setFromZone(e.target.value)}>{zones().map(z=><option key={z} value={z}>{z.replace(/_/g,' ')}</option>)}</select><small className="muted">{fill(t('jimport.yourZone'),{zone:toZone.replace(/_/g,' ')})}</small></label>
   </div>
   {symbols.some(s=>s.instrumentId&&s.symbol&&s.symbol!==s.raw.toUpperCase())&&<div className="import-fixed"><strong>{t('jimport.instrumentsFixed')}</strong>{symbols.filter(s=>s.instrumentId&&s.symbol!==s.raw.toUpperCase()).slice(0,12).map(s=><span key={s.raw} className="soft-chip">{s.raw} → {s.symbol} · {n('jimport.rowsCount',s.rows)}</span>)}</div>}
   {symbols.some(s=>!s.instrumentId)&&<div className="import-unknown"><strong>{t('jimport.unknownTitle')}</strong><p className="muted">{t('jimport.unknownText')}</p>
    <div className="import-unknown-list">{symbols.filter(s=>!s.instrumentId).slice(0,30).map(s=><button type="button" key={s.raw} className="soft-chip" onClick={()=>setPicking(s.raw)}>{s.raw} · {n('jimport.rowsCount',s.rows)} · <span className="text-link">{t('jimport.pick')}</span></button>)}</div></div>}
   <div className="import-foot"><Button variant="secondary" onClick={()=>{setStep(1);setError('');}}>{t('jimport.back')}</Button><span className="muted">{fill(t('jimport.savedHint'),{source:sourceName(analysis.job.source as SourceKey)})}</span>
    <Button loading={busy==='review'} disabled={!accountId} title={!accountId?t('jimport.chooseAccountHint'):undefined} onClick={()=>void review()}>{busy==='review'?t('jimport.reviewing'):t('jimport.reviewImport')}</Button></div>
  </div>}

  {step===3&&summary&&fields&&analysis&&target}
  {step===3&&summary&&fields&&analysis&&<ReviewValues duplicateRows={duplicateRows} accountName={selectedAccount?.name??''} fields={fields} symbols={symbols} currency={selectedAccount?.currency||'USD'} defaultRisk={selectedAccount?.defaultRiskPercent??null}
   counts={summary} problems={problems} problemTotal={problemTotal} page={problemPage} onPage={p=>void loadProblems(p)}
   onDateOrder={chooseDate} onNumberFormat={chooseNumber} onDirection={chooseDirection} onPickSymbol={raw=>setPicking(raw)}
   autoRows={autoRows} noAuto={noAuto} onUndo={undoAuto} onRedo={redoAuto} onPickForRow={row=>setRowPick(row)}
   onFix={(row,fix,same)=>void fixRow(row,fix,same)} reportHref={`/api/imports/${jobId}/report?lang=${language==='es'?'es':'en'}`} busy={busy!==''}
   onBack={()=>{setStep(2);setError('');}} onContinue={()=>{setStep(4);setError('');}}/>}

  {step===4&&summary&&analysis&&<div className="import-step4">
   <div className="review-head"><h2>{fill(t(summary.ready===1?'jimport.confirm.title1':'jimport.confirm.titleN'),{count:summary.ready,account:selectedAccount?.name??'',range:range(summary.from,summary.to)}).replace(/ · $/,'')}</h2>
    <p className="muted">{t('jimport.confirm.undoText')}</p></div>
   {target}
   <div className="import-kpis">
    <div className="import-kpi"><span>{t('jimport.kpi.ready')}</span><strong>{localNumber(summary.ready,lang)}</strong><small>{summary.from?`${fmtDate(summary.from)} – ${fmtDate(summary.to)}`:'—'}</small></div>
    <div className="import-kpi"><span>{t('jimport.kpi.notes')}</span><strong>{localNumber(summary.notes,lang)}</strong><small>{t('jimport.kpi.notesText')}</small></div>
    <div className="import-kpi"><span>{t('jimport.kpi.shots')}</span><strong>{localNumber(summary.shots,lang)}</strong><small>{fill(t('jimport.kpi.shotsText'),{count:summary.shots})}</small></div>
    <div className="import-kpi"><span>{t('jimport.kpi.net')}</span><strong className={summary.netUsd>=0?'positive':'negative'}>{localMoney(summary.netUsd,selectedAccount?.currency||'USD',lang)}</strong><small>{rLabel(summary)}</small></div>
   </div>
   {summary.groupedTrades!==undefined&&<p className="info-note">{fill(t('jimport.grouped'),{fills:summary.groupedFills??0,trades:summary.groupedTrades})}</p>}
   <p className={summary.needsFix+summary.duplicates+summary.skipped>0?'info-note':'muted'}>{[n('jimport.confirm.dup',summary.duplicates),n('jimport.confirm.skipped',summary.skipped),n('jimport.confirm.unresolved',summary.needsFix)].join(' · ')}{summary.approvedDuplicates?` · ${n('jimport.confirm.approved',summary.approvedDuplicates)}`:''}</p>
   <div className="import-foot"><Button variant="secondary" onClick={()=>setStep(3)} disabled={busy==='import'}>{t('jimport.back')}</Button><span className="muted">{t('jimport.undoNote')}</span>
    <Button loading={busy==='import'} disabled={!summary.ready} onClick={()=>void runImport()}>{busy==='import'?fill(t('jimport.importing'),{done:progress.done,total:progress.total}):n('jimport.importN',summary.ready)}</Button></div>
  </div>}

  {step===5&&result&&<div className="import-done"><CircleCheck size={34}/><h2>{n('jimport.doneTitle',result.imported)}</h2><p className="muted">{t('jimport.doneText')}</p>
   {result.outcome&&<div className="import-outcome"><strong>{t('jimport.outcome.title')}</strong><dl>
    {([['total',result.outcome.total],['imported',result.outcome.imported],['warnings',result.outcome.warnings],['skipped',result.outcome.skipped],['rejected',result.outcome.rejected],['duplicates',result.outcome.duplicates],['grouped',result.outcome.grouped]] as const).filter(([k,v])=>k==='total'||k==='imported'||v>0).map(([k,v])=><div key={k} className={k==='total'?'total':''}><dt>{t(`jimport.outcome.${k}` as MessageKey)}</dt><dd>{localNumber(v,lang)}</dd></div>)}</dl>
    <a className="text-link" href={`/api/imports/${jobId}/report?lang=${language==='es'?'es':'en'}`} download><Download size={14}/> {t('jimport.report')}</a></div>}
   <div className="dialog-actions"><Button variant="secondary" loading={busy==='undo'} onClick={()=>{if(window.confirm(t('jimport.undoConfirm')))void undo();}}>{t('jimport.undo')}</Button><Link className="button primary" href="/journal">{t('jimport.viewJournal')}</Link></div></div>}

  <Modal open={Boolean(already)} onOpenChange={v=>{if(!v)void cancelAlready();}} title={t('jimport.alreadyTitle')} description={already?alreadyText(already):''}>
   {already?.previous?.sameAccount&&already.target&&<p className="warning-text import-already-same" role="alert">{fill(t('jimport.alreadySame'),{account:already.target.name})}</p>}
   <div className="dialog-actions"><Button variant="secondary" onClick={()=>void cancelAlready()}>{t('jimport.cancel')}</Button><Button onClick={()=>already&&void upload(already.jobId,already.path,already.token)}>{t('jimport.continueAnyway')}</Button></div></Modal>
  <Modal open={picking!==null} onOpenChange={v=>{if(!v)setPicking(null);}} title={picking?fill(t('jimport.pickTitle'),{raw:picking}):''} wide>
   <InstrumentBrowser onPick={i=>{if(picking){const next={...aliases,[picking]:i.id};setAliases(next);if(step===3)void review({aliases:next});}setPicking(null);}}/></Modal>
  <Modal open={rowPick!==null} onOpenChange={v=>{if(!v)setRowPick(null);}} title={t('jimport.fix.pickInstrument')} wide>
   <InstrumentBrowser onPick={i=>{if(rowPick!==null)void fixRow(rowPick,{symbol:i.symbol},false);setRowPick(null);}}/></Modal>
  <ImportDialog open={workbook} onOpenChange={setWorkbook}/>
 </div>;
}
