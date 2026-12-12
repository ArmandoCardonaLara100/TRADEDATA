'use client';
import {useRef,useState,type FormEvent} from 'react';
import {Wallet} from 'lucide-react';
import {Button} from '@/components/ui';
import {ApiError,api} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import type {SourceKey} from '@/lib/import/sources';

type Created={id:string;name:string;initialBalance:string;defaultRiskPercent:string|null;currency:string};
const CURRENCIES=['USD','EUR','GBP','MXN'] as const;
/** Spreadsheet and journal sources get a name like "Mi journal de Excel"; any other file a plain one. */
const NAMED:Partial<Record<SourceKey,string>>={excel:'Excel',google_sheets:'Google Sheets',notion:'Notion',csv:'CSV',pdf:'PDF',metatrader:'MetaTrader',tradersync:'TraderSync',tradervue:'Tradervue',tradezella:'TradeZella',edgewonk:'Edgewonk',tradesviz:'TradesViz'};

/**
 * "¿En qué cuenta guardamos estos trades?": a trader with no account creates the first one here,
 * without leaving the import (the uploaded file and the column matching stay as they are).
 */
export function NewImportAccount({source,sourceName,onCreated}:{source:SourceKey;sourceName:string;onCreated:(account:Created)=>void}){
 const {t}=useLanguage();
 const named=NAMED[source];
 const [name,setName]=useState(named?`${t('jimport.account.defaultName')} ${named}`:t('jimport.account.defaultPlain'));
 const [kind,setKind]=useState<'funded'|'own_capital'>('funded'),[currency,setCurrency]=useState<(typeof CURRENCIES)[number]>('USD'),[balance,setBalance]=useState('');
 // A funded account keeps its prop firm's limits (in %): they are asked, never assumed.
 const [limits,setLimits]=useState({profitTarget:'',maxLossLimit:'',dailyLossLimit:''});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 // One account per click, even if the button is pressed twice before the answer arrives.
 const sent=useRef(false);
 const pct=(v:string)=>Number(v)>0&&Number(v)<=100;
 const limitsOk=kind!=='funded'||(pct(limits.profitTarget)&&pct(limits.maxLossLimit)&&pct(limits.dailyLossLimit)&&Number(limits.dailyLossLimit)<=Number(limits.maxLossLimit));
 const valid=name.trim().length>0&&Number(balance)>0&&limitsOk;
 async function submit(e:FormEvent){
  e.preventDefault();if(sent.current||!valid)return;
  sent.current=true;setBusy(true);setError('');
  try{
   const account=await api<Created>('/api/accounts',{method:'POST',body:JSON.stringify({name:name.trim(),currency,initialBalance:String(Number(balance)),breakEvenBand:'15',accountType:kind,currentPhase:null,
    rules:kind==='funded'?[{phaseNumber:null,profitTarget:String(Number(limits.profitTarget)),maxLossLimit:String(Number(limits.maxLossLimit)),dailyLossLimit:String(Number(limits.dailyLossLimit)),drawdownType:'static'}]:[]})});
   onCreated(account);
  }catch(err){sent.current=false;setError(err instanceof ApiError&&err.status<500?t('jimport.account.invalid'):t('jimport.account.failed'));}
  finally{setBusy(false);}
 }
 return <form className="import-account-card" onSubmit={submit} aria-labelledby="import-account-title">
  <div className="import-account-head"><span className="import-account-icon"><Wallet size={18}/></span><div><strong id="import-account-title">{t('jimport.account.title')}</strong><p className="muted">{t('jimport.account.text')}</p></div></div>
  <div className="import-account-fields">
   <label><span>{t('jimport.account.name')}</span><input value={name} maxLength={80} required onChange={e=>setName(e.target.value)} placeholder={sourceName}/></label>
   <label><span>{t('jimport.account.type')}</span><div className="segmented" role="group" aria-label={t('jimport.account.type')}>{(['funded','own_capital'] as const).map(k=><button type="button" key={k} className={kind===k?'selected':''} aria-pressed={kind===k} onClick={()=>setKind(k)}>{t(`jimport.account.${k}` as MessageKey)}</button>)}</div></label>
   <label><span>{t('jimport.account.currency')}</span><select value={currency} onChange={e=>setCurrency(e.target.value as typeof currency)}>{CURRENCIES.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
   <label><span>{t('jimport.account.balance')}</span><input type="number" inputMode="decimal" min="0.01" step="0.01" required value={balance} placeholder="10000" onChange={e=>setBalance(e.target.value)}/><small className="muted">{t('jimport.account.balanceHint')}</small></label>
  </div>
  {kind==='funded'&&<div className="import-account-fields"><p className="muted small import-account-note">{t('jimport.account.limitsText')}</p>
   {(['profitTarget','maxLossLimit','dailyLossLimit'] as const).map(k=><label key={k}><span>{t(`jimport.account.${k}` as MessageKey)}</span><input type="number" inputMode="decimal" min="0.01" max="100" step="0.01" required value={limits[k]} onChange={e=>setLimits(l=>({...l,[k]:e.target.value}))}/></label>)}
   {!limitsOk&&Number(limits.dailyLossLimit)>Number(limits.maxLossLimit)&&<p className="warning-text small">{t('jimport.account.dailyAboveMax')}</p>}</div>}
  {error&&<p className="warning-text" role="alert">{error}</p>}
  <Button type="submit" loading={busy} disabled={!valid||busy}>{t('jimport.account.create')}</Button>
 </form>;
}
