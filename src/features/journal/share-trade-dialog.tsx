'use client';
import {fill} from '@/lib/message-format';

import {Check,Copy,Link2,RefreshCcw,ShieldOff} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';

import {Button,ErrorMessage,Modal} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {ApiError} from '@/lib/client';

type ShareState={enabled:boolean;url?:string;visibility?:'private'|'friends'|'public';showAmounts?:boolean;showScreenshot?:boolean;note?:string;state?:string};

export function ShareTradeDialog({tradeId,sequence,open,onOpenChange}:{tradeId:string;sequence:number;open:boolean;onOpenChange:(open:boolean)=>void}){
 const {t}=useLanguage(),[state,setState]=useState<ShareState>({enabled:false}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[copied,setCopied]=useState(false);
 const firstLinkRequest=useRef<Promise<ShareState>|null>(null);
 async function enable(){
  setBusy(true);setError('');setCopied(false);
  try{setState(await api<ShareState>(`/api/trades/${tradeId}/share`,{method:'POST'}));}
  catch(err){setError(message(err));}finally{setBusy(false);}
 }
 useEffect(()=>{
  if(!open){firstLinkRequest.current=null;return;}
  let active=true;setBusy(true);setError('');setCopied(false);setState({enabled:false});
  async function load(){
   try{
    const result=await api<ShareState>(`/api/trades/${tradeId}/share`);
    if(!active)return;
    if(result.enabled)setState(result);
    else {firstLinkRequest.current??=api<ShareState>(`/api/trades/${tradeId}/share`,{method:'POST'});const created=await firstLinkRequest.current;if(active)setState(created);}
   }catch(err){if(active)setError(message(err));}finally{if(active)setBusy(false);}
  }
  void load();
  return()=>{active=false;};
 },[open,tradeId]);
 async function copy(){
  if(!state.url)return;
  try{await navigator.clipboard.writeText(state.url);setCopied(true);setError('');}
  catch{setError(t('share.copyError'));}
 }
 async function revoke(){
  setBusy(true);setError('');
  try{await api(`/api/trades/${tradeId}/share`,{method:'DELETE'});setState({enabled:false});setCopied(false);}
  catch(err){setError(message(err));}finally{setBusy(false);}
 }
 return <Modal open={open} onOpenChange={onOpenChange} title={t('share.title')} description={fill(t('share.description'),{number:String(sequence)})}>
  <div className="share-dialog-body"><ErrorMessage error={error}/>{state.enabled&&<CardSettings tradeId={tradeId} state={state} onSaved={next=>setState(v=>({...v,...next}))}/>}{busy&&!state.url?<div className="share-dialog-loading" role="status"><Link2 size={20}/><p>{t('share.generating')}</p></div>:state.url?<><label className="field"><span>{t('share.publicUrl')}</span><div className="share-url-row"><input readOnly value={state.url} onFocus={event=>event.currentTarget.select()} aria-label={t('share.publicUrl')}/><Button type="button" variant="secondary" onClick={copy}>{copied?<Check size={15}/>:<Copy size={15}/>} {copied?t('share.copied'):t('share.copy')}</Button></div></label><p className="share-dialog-note"><Link2 size={15}/>{t('share.linkNote')}</p></>:state.enabled?<div className="share-dialog-loading"><Link2 size={20}/><p>{t('share.existing')}</p></div>:!busy&&<div className="share-dialog-loading"><ShieldOff size={20}/><p>{t('share.disabled')}</p></div>}<div className="dialog-actions spread">{state.enabled&&<Button type="button" variant="ghost" disabled={busy} onClick={revoke}><ShieldOff size={15}/>{t('share.disable')}</Button>}<div className="share-dialog-primary"><Button type="button" variant="secondary" disabled={busy} onClick={()=>onOpenChange(false)}>{t('app.cancel')}</Button>{state.enabled&&!state.url&&<Button type="button" loading={busy} onClick={enable}><RefreshCcw size={15}/>{t('share.replace')}</Button>}{!state.enabled&&!busy&&<Button type="button" onClick={enable}><Link2 size={15}/>{t('share.generate')}</Button>}</div></div></div>
 </Modal>;
}

/** Who sees the card, money, screenshots and its note (spec 4.2.3). The server and the database enforce all of it. */
function CardSettings({tradeId,state,onSaved}:{tradeId:string;state:ShareState;onSaved:(next:ShareState)=>void}){
 const {t}=useLanguage(),[v,setV]=useState({visibility:state.visibility??'private',showAmounts:state.showAmounts??false,showScreenshot:state.showScreenshot??true,note:state.note??''});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 async function save(){setBusy(true);setError('');setNotice('');
  try{const next=await api<ShareState>(`/api/trades/${tradeId}/share`,{method:'PATCH',body:JSON.stringify(v)});onSaved(next);setNotice(t(next.state==='pending'?'cm.share.pending':'cm.share.saved'));}
  catch(err){const code=(err as {code?:string}).code;setError(code&&code.startsWith('COMMUNITY_')?t(`cm.gate.${code}` as MessageKey):message(err));}finally{setBusy(false);}}
 return <div className="card-settings">
  <fieldset className="segmented-field"><legend>{t('cm.share.visibility')}</legend><div className="segmented" role="radiogroup" aria-label={t('cm.share.visibility')}>
   {(['private','friends','public'] as const).map(x=><button key={x} type="button" role="radio" aria-checked={v.visibility===x} className={v.visibility===x?'active':''} onClick={()=>setV(o=>({...o,visibility:x}))}>{t(`cm.share.${x}` as MessageKey)}</button>)}</div></fieldset>
  <label className="check-row"><input type="checkbox" checked={v.showAmounts} onChange={e=>setV(o=>({...o,showAmounts:e.target.checked}))}/>{t('cm.share.showAmounts')}</label>
  <label className="check-row"><input type="checkbox" checked={v.showScreenshot} onChange={e=>setV(o=>({...o,showScreenshot:e.target.checked}))}/>{t('cm.share.showScreenshot')}</label>
  <label className="field"><span>{t('cm.share.note')}</span><textarea rows={2} maxLength={500} value={v.note} onChange={e=>setV(o=>({...o,note:e.target.value}))}/></label>
  {v.visibility!=='private'&&<p className="muted small">{t('cm.filterNote')}</p>}
  {state.state&&state.state!=='visible'&&<p className="state-note">{t(state.state==='pending'?'cm.state.pending':'cm.state.hidden')}</p>}
  <ErrorMessage error={error}/>{notice&&<p className="info-note" role="status">{notice}</p>}
  <div><Button type="button" variant="secondary" loading={busy} onClick={()=>void save()}>{t('cm.share.save')}</Button></div>
 </div>;
}
