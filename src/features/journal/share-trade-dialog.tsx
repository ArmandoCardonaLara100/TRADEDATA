'use client';
import {fill} from '@/lib/message-format';

import {Check,Copy,Link2,RefreshCcw,ShieldOff} from 'lucide-react';
import {useEffect,useState} from 'react';

import {Button,ErrorMessage,Modal} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';

type Visibility='private'|'friends'|'public';
type ShareState={enabled:boolean;hasLink?:boolean;url?:string;visibility?:Visibility;showAmounts?:boolean;showScreenshot?:boolean;note?:string;state?:string};
type Settings={visibility:Visibility;showAmounts:boolean;showScreenshot:boolean;note:string};
const settingsOf=(s:ShareState):Settings=>({visibility:s.visibility??'private',showAmounts:s.showAmounts??false,showScreenshot:s.showScreenshot??true,note:s.note??''});

/**
 * Compartir operación. Opening the dialog creates nothing: the owner chooses who sees the card and saves it.
 * Only a "Público" card has a public link; the server issues it and replaces its key whenever the card leaves
 * "Público", so an old link never comes back. Who may open a card is decided by the server (public.card_access).
 */
export function ShareTradeDialog({tradeId,sequence,open,onOpenChange}:{tradeId:string;sequence:number;open:boolean;onOpenChange:(open:boolean)=>void}){
 const {t}=useLanguage(),[state,setState]=useState<ShareState>({enabled:false}),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[copied,setCopied]=useState(false);
 useEffect(()=>{
  if(!open)return;
  let active=true;setLoading(true);setError('');setCopied(false);setState({enabled:false});
  api<ShareState>(`/api/trades/${tradeId}/share`).then(result=>{if(active)setState(result);}).catch(err=>{if(active)setError(message(err));}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[open,tradeId]);
 /** A new link for a "Público" card: the previous one stops working. */
 async function replace(){
  setBusy(true);setError('');setCopied(false);
  try{setState(await api<ShareState>(`/api/trades/${tradeId}/share`,{method:'POST',body:JSON.stringify(settingsOf(state))}));}
  catch(err){setError(message(err));}finally{setBusy(false);}
 }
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
 const isPublic=state.enabled&&state.visibility==='public';
 return <Modal open={open} onOpenChange={onOpenChange} title={t('share.title')} description={fill(t('share.description'),{number:String(sequence)})}>
  <div className="share-dialog-body"><ErrorMessage error={error}/>
   {loading?<div className="share-dialog-loading" role="status"><Link2 size={20}/><p>{t('share.loading')}</p></div>:<>
    <CardSettings tradeId={tradeId} state={state} onSaved={next=>{setCopied(false);setState(v=>({...next,url:next.url??(next.visibility==='public'&&v.visibility==='public'?v.url:undefined)}));}}/>
    {isPublic?state.url?<><label className="field"><span>{t('share.publicUrl')}</span><div className="share-url-row"><input readOnly value={state.url} onFocus={event=>event.currentTarget.select()} aria-label={t('share.publicUrl')}/><Button type="button" variant="secondary" onClick={copy}>{copied?<Check size={15}/>:<Copy size={15}/>} {copied?t('share.copied'):t('share.copy')}</Button></div></label><p className="share-dialog-note"><Link2 size={15}/>{t('share.linkNote')}</p></>
     :<div className="share-dialog-loading"><Link2 size={20}/><p>{t('share.existing')}</p></div>
     :<p className="share-dialog-note"><ShieldOff size={15}/>{t(state.enabled?'share.noLink':'share.notShared')}</p>}
   </>}
   <div className="dialog-actions spread">{state.enabled&&<Button type="button" variant="ghost" disabled={busy||loading} onClick={revoke}><ShieldOff size={15}/>{t('share.disable')}</Button>}<div className="share-dialog-primary"><Button type="button" variant="secondary" disabled={busy} onClick={()=>onOpenChange(false)}>{t('app.cancel')}</Button>{isPublic&&!state.url&&<Button type="button" loading={busy} onClick={replace}><RefreshCcw size={15}/>{t('share.replace')}</Button>}</div></div>
  </div>
 </Modal>;
}

/** Who sees the card, money, screenshots and its note (spec 4.2.3). The server and the database enforce all of it. */
function CardSettings({tradeId,state,onSaved}:{tradeId:string;state:ShareState;onSaved:(next:ShareState)=>void}){
 const {t}=useLanguage(),[v,setV]=useState<Settings>(()=>settingsOf(state));
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 async function save(){setBusy(true);setError('');setNotice('');
  try{
   // The first save creates the card; later saves change it (PATCH keeps or replaces the link as needed).
   const next=await api<ShareState>(`/api/trades/${tradeId}/share`,{method:state.enabled?'PATCH':'POST',body:JSON.stringify(v)});
   onSaved(next);setNotice(t(next.state==='pending'?'cm.share.pending':'cm.share.saved'));
  }
  catch(err){const code=(err as {code?:string}).code;setError(code&&code.startsWith('COMMUNITY_')?t(`cm.gate.${code}` as MessageKey):message(err));}finally{setBusy(false);}}
 const leavesPublic=state.enabled&&state.visibility==='public'&&v.visibility!=='public';
 return <div className="card-settings">
  <fieldset className="segmented-field"><legend>{t('cm.share.visibility')}</legend><div className="segmented" role="radiogroup" aria-label={t('cm.share.visibility')}>
   {(['private','friends','public'] as const).map(x=><button key={x} type="button" role="radio" aria-checked={v.visibility===x} className={v.visibility===x?'active':''} onClick={()=>setV(o=>({...o,visibility:x}))}>{t(`cm.share.${x}` as MessageKey)}</button>)}</div></fieldset>
  <label className="check-row"><input type="checkbox" checked={v.showAmounts} onChange={e=>setV(o=>({...o,showAmounts:e.target.checked}))}/>{t('cm.share.showAmounts')}</label>
  <label className="check-row"><input type="checkbox" checked={v.showScreenshot} onChange={e=>setV(o=>({...o,showScreenshot:e.target.checked}))}/>{t('cm.share.showScreenshot')}</label>
  <label className="field"><span>{t('cm.share.note')}</span><textarea rows={2} maxLength={500} value={v.note} onChange={e=>setV(o=>({...o,note:e.target.value}))}/></label>
  {v.visibility!=='private'&&<p className="muted small">{t('cm.filterNote')}</p>}
  {leavesPublic&&<p className="state-note">{t('share.leavesPublic')}</p>}
  {state.state&&state.state!=='visible'&&<p className="state-note">{t(state.state==='pending'?'cm.state.pending':'cm.state.hidden')}</p>}
  <ErrorMessage error={error}/>{notice&&<p className="info-note" role="status">{notice}</p>}
  <div><Button type="button" variant="secondary" loading={busy} onClick={()=>void save()}>{t(v.visibility==='public'&&!(state.enabled&&state.visibility==='public')?'share.savePublic':'cm.share.save')}</Button></div>
 </div>;
}
