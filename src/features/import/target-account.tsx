'use client';
import {useState} from 'react';
import {Wallet} from 'lucide-react';
import {useLanguage} from '@/lib/i18n';
import {fill} from '@/features/workspace/account-scope';
import type {SourceKey} from '@/lib/import/sources';
import {NewImportAccount} from './new-import-account';

type Account={id:string;name:string;initialBalance:string;defaultRiskPercent:string|null;currency:string};
const NEW='__new__';

/**
 * "Se importan en 1.1 · Cambiar": the import's destination, the same account id every request uses.
 * Changing it (another account, or a new one created here) is the only way it moves.
 */
export function TargetAccount({accounts,accountId,source,sourceName,busy,onChange,onCreated}:{accounts:Account[];accountId:string;source:SourceKey;sourceName:string;busy:boolean;
 onChange:(id:string)=>void;onCreated:(account:Account)=>void}){
 const {t}=useLanguage(),current=accounts.find(a=>a.id===accountId);
 const [editing,setEditing]=useState(false),[creating,setCreating]=useState(false);
 // With no account at all, the import starts by creating one.
 if(!accounts.length)return <NewImportAccount source={source} sourceName={sourceName} onCreated={a=>{onCreated(a);}}/>;
 const choosing=editing||!current;
 return <div className="import-target">
  {current&&!choosing&&<p className="import-target-line"><Wallet size={15}/><span>{fill(t('jimport.target.line'),{account:''})}<strong>{current.name}</strong></span>
   <button type="button" className="text-link" disabled={busy} onClick={()=>setEditing(true)}>{t('jimport.target.change')}</button></p>}
  {choosing&&!creating&&<label className="import-into"><span>{t('jimport.into')}</span>
   <select value={current?.id??''} aria-invalid={!current} disabled={busy} onChange={e=>{if(e.target.value===NEW){setCreating(true);return;}onChange(e.target.value);setEditing(false);}}>
    <option value="" disabled>{t('jimport.chooseAccount')}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}<option value={NEW}>{t('jimport.target.createNew')}</option></select>
   {!current&&<small className="warning-text">{t('jimport.chooseAccountHint')}</small>}
   {current&&<button type="button" className="text-link" onClick={()=>setEditing(false)}>{t('jimport.cancel')}</button>}</label>}
  {creating&&<><NewImportAccount source={source} sourceName={sourceName} onCreated={a=>{setCreating(false);setEditing(false);onCreated(a);}}/>
   <button type="button" className="text-link" onClick={()=>setCreating(false)}>{t('jimport.cancel')}</button></>}
 </div>;
}
