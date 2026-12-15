'use client';
import {useEffect,useState} from 'react';
import {InstrumentIcon} from '@/components/instrument-icon';
import {Link2} from 'lucide-react';
import {Button,ErrorMessage,Modal} from '@/components/ui';
import {api,message} from '@/lib/client';
import {signedMoney,formatDate} from '@/lib/format';
import {useLanguage} from '@/lib/i18n';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDots,fill} from '@/features/workspace/account-scope';

type Suggestion={tradeIds:string[];accountIds:string[];symbol:string;date:string;tradeTime:string|null;direction:''|'long'|'short';usd:number|null};
/** Review likely copies of one idea across accounts and link them on confirmation. */
export function LinkExecutionsDialog({onClose,onLinked}:{onClose:()=>void;onLinked:()=>void|Promise<void>}){
 const {scopeQuery,accounts,refresh,notify}=useWorkspace(),{t}=useLanguage();
 const [items,setItems]=useState<Suggestion[]|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
 useEffect(()=>{const abort=new AbortController();api<{suggestions:Suggestion[]}>(`/api/trade-ideas/suggestions?${scopeQuery}`,{signal:abort.signal}).then(r=>setItems(r.suggestions)).catch(e=>{if(!abort.signal.aborted){setError(message(e));setItems([]);}});return ()=>abort.abort();},[scopeQuery]);
 async function link(list:Suggestion[]){
  setBusy(list.length>1?'all':list[0].tradeIds[0]);setError('');
  try{
   for(const item of list)await api('/api/trade-ideas/link',{method:'POST',body:JSON.stringify({tradeIds:item.tradeIds})});
   setItems(current=>(current||[]).filter(item=>!list.includes(item)));
   notify(list.length>1?fill(t('ideas.linkedMany'),{count:list.length}):t('ideas.linked'));
   await refresh();await onLinked();
  }catch(e){setError(message(e));}finally{setBusy('');}
 }
 const directionLabel=(d:Suggestion['direction'])=>d?t(d==='long'?'journal.long':'journal.short'):'';
 return <Modal open onOpenChange={value=>{if(!value)onClose();}} title={t('ideas.linkTitle')} description={t('ideas.linkDescription')} wide>
  <ErrorMessage error={error}/>
  {items===null?<p className="table-status" role="status">{t('ideas.loadingSuggestions')}</p>:!items.length?<p className="info-note">{t('ideas.noSuggestions')}</p>:
   <ul className="link-list">{items.map(item=><li key={item.tradeIds.join()}>
    <div><strong className="inline-instrument"><InstrumentIcon symbol={item.symbol} size={18}/>{[item.symbol,directionLabel(item.direction),item.tradeTime?.slice(0,5)].filter(Boolean).join(' · ')}</strong>
     <small>{formatDate(item.date)} · <AccountDots ids={item.accountIds} accounts={accounts}/> {item.accountIds.map(id=>accounts.find(a=>a.id===id)?.name).join(', ')}</small></div>
    <span className={`numeric ${(item.usd??0)>=0?'positive':'negative'}`}>{item.usd===null?'—':signedMoney(item.usd,accounts.find(a=>a.id===item.accountIds[0])?.currency||'USD')}</span>
    <Button variant="secondary" loading={busy===item.tradeIds[0]} disabled={Boolean(busy)} onClick={()=>void link([item])}><Link2 size={14}/>{t('ideas.linkOne')}</Button>
   </li>)}</ul>}
  <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>{t('common.closeDialog')}</Button>{items&&items.length>1&&<Button loading={busy==='all'} disabled={Boolean(busy)} onClick={()=>void link(items)}>{fill(t('ideas.linkAll'),{count:items.length})}</Button>}</div>
 </Modal>;
}
