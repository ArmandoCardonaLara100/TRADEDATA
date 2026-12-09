'use client';
import {useEffect,useMemo,useRef,useState,type ClipboardEvent,type DragEvent} from 'react';
import Link from 'next/link';
import {AlertTriangle,Check,CircleCheck,Copy,Upload} from 'lucide-react';
import {Button,ErrorMessage,Modal} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {signedMoney} from '@/lib/format';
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

type Account={id:string;name:string;initialBalance:string;defaultRiskPercent:string|null;currency:string};
type Analysis={job:{id:string;source:string;fileName:string;rows:number;columns:number};sheets:{name:string;rows:number}[];selectedSheets:string[];metatrader?:{kind:string;account:string;skipped:number}|null;pdf?:{pages:number;textPages:number;scannedPages:number}|null;preview?:string[][]|null;notion?:{pagesWithNotes:number;images:number;imageRows:number;skippedImages:number;pagesFound:number}|null;columns:ColumnMatch[];samples:string[][];remembered:boolean;dateOrder:{order:'mdy'|'dmy';certain:boolean};accounts:Account[]};
type Symbol={raw:string;rows:number;instrumentId:string|null;symbol:string|null};
type Summary={groupedFills?:number;groupedTrades?:number;ready:number;needsFix:number;duplicates:number;noStop:number;estimated:number;notes:number;shots:number;netUsd:number;netR:number|null;from:string|null;to:string|null};
type Preview={date:string|null;time:string|null;symbol:string;rawSymbol:string;side:'long'|'short'|null;entry:number|null;pnl:number|null;r:number|null;rEstimated:boolean;notes:string;shots:number};
type Row={row:number;status:string;issues:string[];preview:Preview|null;error:string|null};
type Filter='all'|'needs_fix'|'duplicate'|'no_stop';
const BUCKET='journal-imports';

async function sha256(file:File){const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');}
const browserZone=()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';}catch{return 'UTC';}};
const zones=()=>{try{return (Intl as unknown as {supportedValuesOf:(k:string)=>string[]}).supportedValuesOf('timeZone');}catch{return ['UTC','America/Mexico_City','America/New_York','Europe/London'];}};

/** "Bring your journal to TradeData": choose and upload, match columns, review and import. */
export function ImportWizard(){
 const {t,language}=useLanguage(),{account,refresh,notify}=useWorkspace();
 const [step,setStep]=useState<1|2|3|4>(1),[error,setError]=useState(''),[busy,setBusy]=useState<''|'upload'|'parse'|'review'|'import'|'undo'>('');
 const [source,setSource]=useState<SourceKey>('csv'),[file,setFile]=useState<File|null>(null),[workbook,setWorkbook]=useState(false);
 const [already,setAlready]=useState<{jobId:string;path:string;token:string;fileName:string;importedAt:string}|null>(null);
 const [analysis,setAnalysis]=useState<Analysis|null>(null),[columns,setColumns]=useState<ColumnMatch[]>([]);
 const [accountId,setAccountId]=useState(''),[dateOrder,setDateOrder]=useState<DateOrder>('mdy'),[fromZone,setFromZone]=useState(browserZone()),toZone=useMemo(browserZone,[]);
 const [symbols,setSymbols]=useState<Symbol[]>([]),[aliases,setAliases]=useState<Record<string,string>>({}),[picking,setPicking]=useState<string|null>(null);
 const [pdfChecked,setPdfChecked]=useState(false);
 const [sheetPick,setSheetPick]=useState<string[]>([]),[groupFills,setGroupFills]=useState<boolean|null>(null);
 const [summary,setSummary]=useState<Summary|null>(null),[rows,setRows]=useState<Row[]>([]),[total,setTotal]=useState(0),[page,setPage]=useState(1),[filter,setFilter]=useState<Filter>('all');
 const [progress,setProgress]=useState({done:0,total:0}),[result,setResult]=useState<{imported:number}|null>(null);
 // Singular wording when the count is 1.
 const n=(key:string,count:number,extra:Record<string,string|number>={})=>count===1?t(`${key}1` as MessageKey):fill(t(key as MessageKey),{count,...extra});
 const src=sourceByKey(source)!,sourceName=(k:SourceKey)=>k==='csv'?t('jimport.anyCsv'):k==='other'?t('jimport.other'):sourceByKey(k)!.name;
 const jobId=analysis?.job.id??'';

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
   const created=await api<{jobId:string;path:string;token:string;alreadyImported:{fileName:string;importedAt:string}|null}>('/api/imports',{method:'POST',body:JSON.stringify({source,fileName:file.name,size:file.size,sha256:await sha256(file)})});
   if(created.alreadyImported){setAlready({...created,...created.alreadyImported});setBusy('');return;}
   await upload(created.jobId,created.path,created.token);
  }catch(e){setError(message(e));setBusy('');}
 }
 async function upload(id:string,path:string,token:string){
  setBusy('upload');setAlready(null);
  try{
   const {error:upErr}=await supabaseBrowser().storage.from(BUCKET).uploadToSignedUrl(path,token,file!,{contentType:file!.type||'text/csv'});
   if(upErr)throw new Error(upErr.message);
   setBusy('parse');
   const a=await api<Analysis>(`/api/imports/${id}/parse`,{method:'POST'});
   setAnalysis(a);setColumns(a.columns);setDateOrder(a.dateOrder.order);setSheetPick(a.selectedSheets||[]);
   // MetaTrader times are the broker's server time: most brokers use GMT+2 / GMT+3 (Eastern European time).
   if(a.metatrader)setFromZone('Europe/Athens');
   setAccountId(a.accounts.some(x=>x.id===account?.id)?account!.id:a.accounts[0]?.id??'');
   setStep(2);
  }catch(e){setError(message(e));}finally{setBusy('');}
 }
 // A different set of sheets: read the workbook again with them.
 async function applySheets(){
  if(!sheetPick.length){setError(t('jimport.sheetNone'));return;}
  setBusy('parse');setError('');
  try{const a=await api<Analysis>(`/api/imports/${jobId}/parse`,{method:'POST',body:JSON.stringify({sheets:sheetPick})});setAnalysis(a);setColumns(a.columns);setDateOrder(a.dateOrder.order);setSheetPick(a.selectedSheets);}
  catch(e){setError(message(e));}finally{setBusy('');}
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
 useEffect(()=>{if(step!==2||!jobId||!instrumentColumn){setSymbols([]);return;}let live=true;
  api<{symbols:Symbol[]}>(`/api/imports/${jobId}/symbols`,{method:'POST',body:JSON.stringify({column:instrumentColumn,aliases})}).then(r=>{if(live)setSymbols(r.symbols);}).catch(()=>{});
  return ()=>{live=false;};},[step,jobId,instrumentColumn,aliases]);
 const setTarget=(header:string,target:MappingValue)=>setColumns(cs=>cs.map(c=>{
  if(c.header===header)return {header,target,status:target==='ignore'?'ignored':'matched'};
  // One column per field (except notes, tags and screenshots, which can combine).
  if(target!=='ignore'&&!['notes','tags','screenshots'].includes(target)&&c.target===target)return {header:c.header,target:'ignore',status:'ignored'};
  return c;}));
 const missingRequired=[...REQUIRED.filter(r=>!has(r)).map(r=>t(`jimport.req.${r==='openTime'?'date':r}` as MessageKey)),...(hasResult?[]:[t('jimport.req.result')])];
 async function review(){
  if(missingRequired.length){setError(fill(t('jimport.missingRequired'),{fields:missingRequired.join(', ')}));return;}
  if(analysis?.pdf&&!pdfChecked){setError(t('jimport.pdfConfirmFirst'));return;}
  setBusy('review');setError('');
  try{const r=await api<{summary:Summary;rows:Row[];total:number}>(`/api/imports/${jobId}/review`,{method:'POST',body:JSON.stringify({mapping,accountId,fromZone,toZone,dateOrder,aliases,groupFills:grouping,pdfChecked})});
   setSummary(r.summary);setRows(r.rows);setTotal(r.total);setPage(1);setFilter('all');setStep(3);}
  catch(e){setError(message(e));}finally{setBusy('');}
 }

 // ---- Step 3: review and import ----
 async function loadRows(f:Filter,p:number){try{const r=await api<{rows:Row[];total:number}>(`/api/imports/${jobId}/rows?filter=${f}&page=${p}`);setRows(r.rows);setTotal(r.total);setFilter(f);setPage(p);}catch(e){setError(message(e));}}
 async function fixRow(row:number,fix:Record<string,unknown>){
  try{await api(`/api/imports/${jobId}/rows`,{method:'PATCH',body:JSON.stringify({row,fix})});
   const r=await api<{summary:Summary;rows:Row[];total:number}>(`/api/imports/${jobId}/review`,{method:'POST',body:JSON.stringify({mapping,accountId,fromZone,toZone,dateOrder,aliases,groupFills:grouping,pdfChecked})});
   setSummary(r.summary);await loadRows(filter,page);notify(t('jimport.fix.saved'));}catch(e){setError(message(e));}
 }
 async function runImport(){
  if(!summary)return;setBusy('import');setError('');setProgress({done:0,total:summary.ready});
  try{let done=0;for(let i=0;i<200;i++){const r=await api<{imported:number;remaining:number}>(`/api/imports/${jobId}/commit`,{method:'POST'});done+=r.imported;setProgress({done,total:summary.ready});if(r.remaining===0)break;}
   setResult({imported:done});setStep(4);await refresh();}
  catch(e){setError(message(e));}finally{setBusy('');}
 }
 async function undo(){
  setBusy('undo');setError('');
  try{let removed=0,kept=0;for(let i=0;i<200;i++){const r=await api<{removed:number;kept:number;remaining:number}>(`/api/imports/${jobId}/undo`,{method:'POST'});removed+=r.removed;kept+=r.kept;if(r.remaining===0)break;}
   notify(kept?fill(t('jimport.undoneKept'),{removed,kept}):fill(t('jimport.undone'),{removed}));setResult(null);setStep(1);setAnalysis(null);setFile(null);await refresh();}
  catch(e){setError(message(e));}finally{setBusy('');}
 }
 const selectedAccount=analysis?.accounts.find(a=>a.id===accountId);
 const fmtDate=(d:string|null)=>d?new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`)):'—';
 const stepper=<ol className="import-steps">{([1,2,3] as const).map(n=><li key={n} className={step===n?'current':step>n?'done':''}><span>{step>n?<Check size={12}/>:n}</span>{t(`jimport.step${n}` as MessageKey)}</li>)}</ol>;

 return <div className="import-page">
  <span className="eyebrow">{t('jimport.eyebrow')}</span>
  <h1 className="import-title">{t('jimport.title')}</h1>
  <p className="muted import-lead">{t('jimport.description')}</p>
  {stepper}
  <ErrorMessage error={error}/>

  {step===1&&<div className="import-step1">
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
     <label className={`import-drop ${file?'has-file':''}`} onDragOver={e=>e.preventDefault()} onDrop={onDrop}>
      <input type="file" accept={src.accept} onChange={e=>{choose(e.target.files?.[0]);e.target.value='';}}/>
      <Upload size={22}/>{file?<><strong>{file.name}</strong><small>{(file.size/1024).toFixed(0)} KB</small></>:<><strong>{t('jimport.drop')} <span className="text-link">{t('jimport.browse')}</span></strong><small>{fill(t('jimport.accepted'),{types:src.extensions.map(e=>`.${e}`).join(' or ')})}</small><small className="desktop-only">{t('jimport.paste')}</small></>}
     </label>
     <Button className="full-width" disabled={!file} loading={busy==='upload'||busy==='parse'} onClick={()=>void start()}>{busy==='upload'?t('jimport.uploading'):busy==='parse'?t('jimport.reading'):t('jimport.continue')}</Button></>
    :<div className="import-soon"><strong>{fill(t('jimport.soonTitle'),{source:sourceName(source)})}</strong><p className="muted">{t('jimport.soonText')}</p><Button variant="secondary" onClick={()=>setSource('csv')}>{t('jimport.anyCsv')}</Button></div>}
   </aside>
  </div>}

  {step===2&&analysis&&<div className="import-step2">
   <div className="import-file"><span className={`import-badge b-${analysis.job.source}`}>{sourceByKey(analysis.job.source)?.badge}</span>
    <div><strong>{analysis.job.fileName}</strong><small>{fill(t('jimport.fileMeta'),{source:sourceName(analysis.job.source as SourceKey),rows:analysis.job.rows.toLocaleString(),columns:analysis.job.columns})}{analysis.pdf&&` · ${fill(t('jimport.pdfMeta'),{pages:analysis.pdf.pages,text:analysis.pdf.textPages})}`}{analysis.metatrader&&` · ${fill(t('jimport.mtMeta'),{kind:analysis.metatrader.kind.toUpperCase(),account:analysis.metatrader.account||'—'})}`}{analysis.notion&&analysis.notion.pagesFound>0&&` · ${fill(t('jimport.notionMeta'),{pages:analysis.notion.pagesWithNotes,images:analysis.notion.images})}`}</small></div>
    <label className="import-into"><span>{t('jimport.into')}</span><select value={accountId} onChange={e=>setAccountId(e.target.value)}>{analysis.accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label></div>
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
    <label><span>{t('jimport.dateOrder')}</span><select value={dateOrder} onChange={e=>setDateOrder(e.target.value as DateOrder)}><option value="mdy">{t('jimport.mdy')}</option><option value="dmy">{t('jimport.dmy')}</option></select>
     {!analysis.dateOrder.certain&&<small className="warning-text"><AlertTriangle size={12}/> {t('jimport.dateUnsure')}</small>}</label>
    <label><span>{t('jimport.fileZone')}</span><select value={fromZone} onChange={e=>setFromZone(e.target.value)}>{zones().map(z=><option key={z} value={z}>{z.replace(/_/g,' ')}</option>)}</select><small className="muted">{fill(t('jimport.yourZone'),{zone:toZone.replace(/_/g,' ')})}</small></label>
   </div>
   {symbols.some(s=>s.instrumentId&&s.symbol&&s.symbol!==s.raw.toUpperCase())&&<div className="import-fixed"><strong>{t('jimport.instrumentsFixed')}</strong>{symbols.filter(s=>s.instrumentId&&s.symbol!==s.raw.toUpperCase()).slice(0,12).map(s=><span key={s.raw} className="soft-chip">{s.raw} → {s.symbol} · {n('jimport.rowsCount',s.rows)}</span>)}</div>}
   {symbols.some(s=>!s.instrumentId)&&<div className="import-unknown"><strong>{t('jimport.unknownTitle')}</strong><p className="muted">{t('jimport.unknownText')}</p>
    <div className="import-unknown-list">{symbols.filter(s=>!s.instrumentId).slice(0,30).map(s=><button type="button" key={s.raw} className="soft-chip" onClick={()=>setPicking(s.raw)}>{s.raw} · {n('jimport.rowsCount',s.rows)} · <span className="text-link">{t('jimport.pick')}</span></button>)}</div></div>}
   <div className="import-foot"><Button variant="secondary" onClick={()=>{setStep(1);setError('');}}>{t('jimport.back')}</Button><span className="muted">{fill(t('jimport.savedHint'),{source:sourceName(analysis.job.source as SourceKey)})}</span>
    <Button loading={busy==='review'} onClick={()=>void review()}>{busy==='review'?t('jimport.reviewing'):t('jimport.reviewImport')}</Button></div>
  </div>}

  {step===3&&summary&&analysis&&<div className="import-step3">
   <div className="import-kpis">
    <div className="import-kpi"><span>{t('jimport.kpi.ready')}</span><strong>{summary.ready.toLocaleString()}</strong><small>{summary.from?`${fmtDate(summary.from)} – ${fmtDate(summary.to)}`:'—'}</small></div>
    <div className="import-kpi"><span>{t('jimport.kpi.notes')}</span><strong>{summary.notes.toLocaleString()}</strong><small>{t('jimport.kpi.notesText')}</small></div>
    <div className="import-kpi"><span>{t('jimport.kpi.shots')}</span><strong>{summary.shots.toLocaleString()}</strong><small>{fill(t('jimport.kpi.shotsText'),{count:summary.shots})}</small></div>
    <div className="import-kpi"><span>{t('jimport.kpi.net')}</span><strong className={summary.netUsd>=0?'positive':'negative'}>{signedMoney(summary.netUsd,selectedAccount?.currency||'USD')}</strong><small>{fill(t('jimport.kpi.recalculated'),{r:summary.netR===null?'—':`${summary.netR>0?'+':''}${summary.netR.toFixed(1)}R`})}</small></div>
   </div>
   {summary.groupedTrades!==undefined&&<p className="info-note">{fill(t('jimport.grouped'),{fills:summary.groupedFills??0,trades:summary.groupedTrades})}</p>}
   <div className="import-issues">
    {summary.needsFix>0&&<div className="import-issue warn"><span className="import-issue-icon">!</span><p><strong>{n('jimport.issue.needsFix',summary.needsFix)}</strong> {t('jimport.issue.needsFixText')}</p><button type="button" className="text-link" onClick={()=>void loadRows('needs_fix',1)}>{t('jimport.fixNow')}</button></div>}
    {summary.duplicates>0&&<div className="import-issue"><span className="import-issue-icon"><Copy size={13}/></span><p><strong>{n('jimport.issue.duplicates',summary.duplicates)}</strong> {t('jimport.issue.duplicatesText')}</p><button type="button" className="text-link" onClick={()=>void loadRows('duplicate',1)}>{t('jimport.seeThem')}</button></div>}
    {summary.noStop>0&&<div className="import-issue info"><span className="import-issue-icon">R</span><p><strong>{n('jimport.issue.noStop',summary.noStop)}</strong> {selectedAccount?.defaultRiskPercent?fill(t('jimport.issue.noStopText'),{risk:`${(Number(selectedAccount.defaultRiskPercent)*100).toFixed(2).replace(/\.?0+$/,'')}%`}):t('jimport.issue.noStopNoRisk')}</p><button type="button" className="text-link" onClick={()=>void loadRows('no_stop',1)}>{t('jimport.seeThem')}</button></div>}
    <div className="import-issue ok"><span className="import-issue-icon"><Check size={13}/></span><p><strong>{fill(t('jimport.issue.zone'),{zone:fromZone.replace(/_/g,' ')})}</strong> {t('jimport.issue.zoneText')}</p><button type="button" className="text-link" onClick={()=>setStep(2)}>{t('jimport.change')}</button></div>
   </div>
   <div className="segmented import-filters" role="tablist">{(['all','needs_fix','duplicate','no_stop'] as const).map(f=><button type="button" role="tab" key={f} aria-selected={filter===f} className={filter===f?'selected':''} onClick={()=>void loadRows(f,1)}>{t(`jimport.filter.${f}` as MessageKey)}</button>)}</div>
   <div className="import-table-wrap"><table className="import-preview">
    <thead><tr><th>{t('jimport.th.date')}</th><th>{t('jimport.th.instrument')}</th><th>{t('jimport.th.side')}</th><th className="num">{t('jimport.th.entry')}</th><th className="num">{t('jimport.th.pnl')}</th><th className="num">{t('jimport.th.r')}</th><th>{t('jimport.th.notes')}</th><th className="num">{t('jimport.th.shots')}</th></tr></thead>
    <tbody>{rows.map(r=><PreviewRow key={r.row} row={r} currency={selectedAccount?.currency||'USD'} onFix={fix=>void fixRow(r.row,fix)}/>)}</tbody></table>
    <div className="import-pager"><span className="muted">{fill(t('jimport.showing'),{from:total?(page-1)*25+1:0,to:Math.min(page*25,total),total})}</span>
     <Button variant="secondary" disabled={page<=1} onClick={()=>void loadRows(filter,page-1)}>{t('jimport.prev')}</Button><Button variant="secondary" disabled={page*25>=total} onClick={()=>void loadRows(filter,page+1)}>{t('jimport.next')}</Button></div></div>
   <div className="import-foot"><Button variant="secondary" onClick={()=>setStep(2)} disabled={busy==='import'}>{t('jimport.back')}</Button><span className="muted">{t('jimport.undoNote')}</span>
    <Button loading={busy==='import'} disabled={!summary.ready} onClick={()=>void runImport()}>{busy==='import'?fill(t('jimport.importing'),{done:progress.done,total:progress.total}):n('jimport.importN',summary.ready)}</Button></div>
  </div>}

  {step===4&&result&&<div className="import-done"><CircleCheck size={34}/><h2>{n('jimport.doneTitle',result.imported)}</h2><p className="muted">{t('jimport.doneText')}</p>
   <div className="dialog-actions"><Button variant="secondary" loading={busy==='undo'} onClick={()=>{if(window.confirm(t('jimport.undoConfirm')))void undo();}}>{t('jimport.undo')}</Button><Link className="button primary" href="/journal">{t('jimport.viewJournal')}</Link></div></div>}

  <Modal open={Boolean(already)} onOpenChange={v=>{if(!v)void cancelAlready();}} title={t('jimport.alreadyTitle')} description={already?fill(t('jimport.alreadyText'),{name:already.fileName,date:fmtDate(already.importedAt?.slice(0,10)??null)}):''}>
   <div className="dialog-actions"><Button variant="secondary" onClick={()=>void cancelAlready()}>{t('jimport.cancel')}</Button><Button onClick={()=>already&&void upload(already.jobId,already.path,already.token)}>{t('jimport.continueAnyway')}</Button></div></Modal>
  <Modal open={picking!==null} onOpenChange={v=>{if(!v)setPicking(null);}} title={picking?fill(t('jimport.pickTitle'),{raw:picking}):''} wide>
   <InstrumentBrowser onPick={i=>{if(picking)setAliases(a=>({...a,[picking]:i.id}));setPicking(null);}}/></Modal>
  <ImportDialog open={workbook} onOpenChange={setWorkbook}/>
 </div>;
}

function PreviewRow({row:r,currency,onFix}:{row:Row;currency:string;onFix:(fix:Record<string,unknown>)=>void}){
 const {t}=useLanguage(),p=r.preview,[edit,setEdit]=useState(false),form=useRef<HTMLFormElement>(null);
 const problems=r.issues.filter(i=>i!=='no_stop'&&i!=='from_pdf'),fromPdf=r.issues.includes('from_pdf');
 const tone=p?.pnl===null||p?.pnl===undefined?'':p.pnl>0?'positive':p.pnl<0?'negative':'';
 return <>
  <tr className={`status-${r.status}`}>
   <td>{p?.date?`${p.date.slice(5)}${p.time?`, ${p.time.slice(0,5)}`:''}`:'—'}{fromPdf&&<span className="import-pill check"> {t('jimport.pdfCheck')}</span>}</td>
   <td>{p?.symbol?<InstrumentLabel symbol={p.symbol} size={18}/>:'—'}</td>
   <td className={p?.side==='long'?'positive':p?.side==='short'?'negative':''}>{p?.side?t(p.side==='long'?'jimport.long':'jimport.short'):'—'}</td>
   <td className="num">{p?.entry??'—'}</td>
   <td className={`num ${tone}`}>{p?.pnl===null||p?.pnl===undefined?'—':signedMoney(p.pnl,currency)}</td>
   <td className={`num ${tone}`}>{p?.r===null||p?.r===undefined?'—':`${p.r>0?'+':''}${p.r.toFixed(1)}R`}{p?.rEstimated&&p.r!==null&&<small> · {t('jimport.estimated')}</small>}</td>
   <td className="import-notes">{problems.length?<span className="import-problems">{problems.map(i=>t(`jimport.problem.${i}` as MessageKey)).join(' · ')}{r.status==='needs_fix'&&<button type="button" className="text-link" onClick={()=>setEdit(v=>!v)}> · {t('jimport.fixNow')}</button>}</span>:(p?.notes||'—')}</td>
   <td className="num">{p?.shots??0}</td>
  </tr>
  {edit&&<tr className="import-fix-row"><td colSpan={8}><form ref={form} className="import-fix" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget),fix:Record<string,string>={};
    for(const k of ['date','time','symbol','direction','netPnl']){const v=String(f.get(k)||'').trim();if(v)fix[k]=v;}setEdit(false);onFix(fix);}}>
   <input type="date" name="date" defaultValue={p?.date??''} aria-label={t('jimport.th.date')}/><input type="time" name="time" defaultValue={p?.time?.slice(0,5)??''} aria-label={t('jimport.fix.time')}/>
   <input name="symbol" defaultValue={p?.rawSymbol??''} placeholder={t('jimport.th.instrument')} maxLength={30} aria-label={t('jimport.th.instrument')}/>
   <select name="direction" defaultValue={p?.side??''} aria-label={t('jimport.th.side')}><option value="">{t('jimport.th.side')}</option><option value="long">{t('jimport.long')}</option><option value="short">{t('jimport.short')}</option></select>
   <input name="netPnl" inputMode="decimal" defaultValue={p?.pnl??''} placeholder={t('jimport.th.pnl')} aria-label={t('jimport.th.pnl')}/>
   <Button type="submit">{t('jimport.fix.save')}</Button><Button type="button" variant="ghost" onClick={()=>{setEdit(false);onFix({skip:true});}}>{t('jimport.fix.skip')}</Button></form></td></tr>}
 </>;
}
