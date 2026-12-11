'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {ChevronDown,FileSpreadsheet,History,Landmark,Trash2,Undo2,Upload} from 'lucide-react';
import {Button,ErrorMessage} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import {ImportDialog} from '@/features/workspace/import-dialog';
import {sourceByKey} from '@/lib/import/sources';

/** Import: from another journal, from a broker report, or a TradeData workbook. Used in Resumen, the journal and empty states. */
export function ImportMenu({label,variant='secondary',tour}:{label?:string;variant?:'primary'|'secondary';tour?:string}={}){
 const {t}=useLanguage(),[open,setOpen]=useState(false),[workbook,setWorkbook]=useState(false),ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!open)return;const close=(e:MouseEvent)=>{if(!ref.current?.contains(e.target as Node))setOpen(false);};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};
  document.addEventListener('mousedown',close);document.addEventListener('keydown',esc);return ()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',esc);};},[open]);
 return <div className="export-menu" ref={ref} data-tour={tour}>
  <Button variant={variant} aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Upload size={16}/>{label??t('jimport.menu')}<ChevronDown size={14}/></Button>
  {open&&<div className="export-menu-list" role="menu">
   <Link role="menuitem" href="/journal/import" onClick={()=>setOpen(false)}><History size={15}/>{t('jimport.fromJournal')}</Link>
   <Link role="menuitem" href="/journal/import?source=metatrader" onClick={()=>setOpen(false)}><Landmark size={15}/>{t('jimport.fromBroker')}</Link>
   <button type="button" role="menuitem" onClick={()=>{setOpen(false);setWorkbook(true);}}><FileSpreadsheet size={15}/>{t('jimport.fromWorkbook')}</button>
  </div>}
  <ImportDialog open={workbook} onOpenChange={setWorkbook}/>
 </div>;
}

type Job={id:string;source:string;fileName:string;status:string;createdAt:string;importedAt:string|null;undoUntil:string|null;trades:number;keptAfterEdit:number};
/** Settings → Import & Export: past imports, with Undo for 7 days. */
export function ImportHistory(){
 const {t,language}=useLanguage(),{refresh,notify}=useWorkspace(),[jobs,setJobs]=useState<Job[]|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const load=useCallback(async()=>{try{setJobs((await api<{imports:Job[]}>('/api/imports')).imports);}catch(e){setError(message(e));}},[]);
 useEffect(()=>{void load();},[load]);
 const day=(iso:string)=>new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{dateStyle:'medium'}).format(new Date(iso));
 async function undo(job:Job){
  if(!window.confirm(t('jimport.undoConfirm')))return;
  setBusy(job.id);setError('');
  try{let removed=0,kept=0;for(let i=0;i<200;i++){const r=await api<{removed:number;kept:number;remaining:number}>(`/api/imports/${job.id}/undo`,{method:'POST'});removed+=r.removed;kept+=r.kept;if(r.remaining===0)break;}
   notify(kept?fill(t('jimport.undoneKept'),{removed,kept}):fill(t('jimport.undone'),{removed}));await Promise.all([load(),refresh()]);}
  catch(e){setError(message(e));}finally{setBusy('');}
 }
 async function remove(job:Job){setBusy(job.id);try{await api(`/api/imports/${job.id}`,{method:'DELETE'});await load();}catch(e){setError(message(e));}finally{setBusy('');}}
 return <div className="import-history">
  <div className="setting-row"><div><h3>{t('jimport.historyTitle')}</h3><p>{t('jimport.historyText')}</p></div><Link className="button secondary" href="/journal/import"><Upload size={15}/>{t('jimport.newImport')}</Link></div>
  <ErrorMessage error={error}/>
  {jobs===null?<p className="table-status" role="status">{t('common.loading')}</p>:!jobs.length?<p className="muted">{t('jimport.historyEmpty')}</p>:
   <ul className="import-history-list">{jobs.map(j=>{const canUndo=j.status==='imported'&&j.undoUntil&&new Date(j.undoUntil).getTime()>Date.now();const notImported=['uploaded','mapping','ready','failed'].includes(j.status);
    return <li key={j.id}><div><strong>{j.fileName}</strong><small>{[sourceByKey(j.source)?.name||t('jimport.anyCsv'),day(j.createdAt),j.status==='imported'||j.status==='undone'?fill(t('jimport.h.trades'),{count:j.trades}):''].filter(Boolean).join(' · ')}{canUndo?` · ${fill(t('jimport.h.undoUntil'),{date:day(j.undoUntil!)})}`:''}</small></div>
     <span className={`import-pill ${j.status==='imported'?'matched':j.status==='failed'?'check':'ignored'}`}>{t(`jimport.h.status.${j.status}` as MessageKey)}</span>
     {canUndo&&<Button variant="secondary" loading={busy===j.id} onClick={()=>void undo(j)}><Undo2 size={14}/>{t('jimport.undo')}</Button>}
     {notImported&&<button type="button" className="icon-button" aria-label={`${t('jimport.h.delete')} ${j.fileName}`} disabled={busy===j.id} onClick={()=>void remove(j)}><Trash2 size={14}/></button>}</li>;})}</ul>}
 </div>;
}
