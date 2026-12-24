'use client';
import {useState,type FormEvent} from 'react';
import {Ellipsis,Flag,Ban} from 'lucide-react';
import {Button,ErrorMessage,Field,Modal} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {REPORT_REASONS} from '@/lib/community/rules';

/**
 * "Reportar" and "Bloquear usuario" for a profile, a trade card, a post or a comment (spec 4.1.4). Both go to the
 * server, which checks who is acting; blocking is enforced in the database, not by hiding things here.
 */
export function ReportBlock({targetType,targetId,userId,name,onBlocked,onNotice}:{targetType:'profile'|'card'|'post'|'comment'|'community_post'|'community_comment';targetId:string;userId:string;name:string;onBlocked?:()=>void;onNotice?:(text:string)=>void}){
 const {t}=useLanguage(),[open,setOpen]=useState(false),[mode,setMode]=useState<'report'|'block'|null>(null),[reason,setReason]=useState<string>(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState('');
 const close=()=>{setMode(null);setError('');setReason('');};
 async function sendReport(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!reason)return;setBusy(true);setError('');
  try{await api('/api/community/report',{method:'POST',body:JSON.stringify({targetType,targetId,reason,details:String(new FormData(e.currentTarget).get('details')||'')||undefined})});close();setDone(t('cm.reported'));onNotice?.(t('cm.reported'));}
  catch(err){setError(message(err));}finally{setBusy(false);}}
 async function block(){setBusy(true);setError('');
  try{await api('/api/community/block',{method:'POST',body:JSON.stringify({userId,block:true})});close();const text=fill(t('cm.blocked'),{name});setDone(text);onNotice?.(text);onBlocked?.();}
  catch(err){setError(message(err));}finally{setBusy(false);}}
 return <span className="report-block">
  <button type="button" className="icon-button" aria-label={t('cm.more')} aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Ellipsis size={16}/></button>
  {open&&<span className="report-block-menu" role="menu" onKeyDown={e=>{if(e.key==='Escape')setOpen(false);}}>
   <button type="button" role="menuitem" onClick={()=>{setOpen(false);setMode('report');}}><Flag size={14}/>{t('cm.report')}</button>
   <button type="button" role="menuitem" className="danger" onClick={()=>{setOpen(false);setMode('block');}}><Ban size={14}/>{t('cm.block')}</button>
  </span>}
  {done&&!onNotice&&<span className="sr-only" role="status">{done}</span>}
  <Modal open={mode==='report'} onOpenChange={v=>{if(!v)close();}} title={t('cm.reportTitle')} description={t('cm.reportText')}>
   <form className="form-stack" onSubmit={sendReport}><ErrorMessage error={error}/>
    <fieldset className="report-reasons"><legend>{t('cm.reason')}</legend>{REPORT_REASONS.map(r=><label key={r}><input type="radio" name="reason" value={r} checked={reason===r} onChange={()=>setReason(r)} required/>{t(`cm.reason.${r}` as MessageKey)}</label>)}</fieldset>
    <Field label={t('cm.details')}><textarea name="details" maxLength={500} rows={3}/></Field>
    <div className="dialog-actions"><Button type="button" variant="secondary" onClick={close}>{t('app.cancel')}</Button><Button loading={busy} disabled={!reason}>{t('cm.send')}</Button></div>
   </form>
  </Modal>
  <Modal open={mode==='block'} onOpenChange={v=>{if(!v)close();}} title={fill(t('cm.blockTitle'),{name})} description={t('cm.blockText')}>
   <ErrorMessage error={error}/><div className="dialog-actions"><Button type="button" variant="secondary" onClick={close}>{t('app.cancel')}</Button><Button variant="danger" loading={busy} onClick={()=>void block()}>{t('cm.block')}</Button></div>
  </Modal>
 </span>;
}
