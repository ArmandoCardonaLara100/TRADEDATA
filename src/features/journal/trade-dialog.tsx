'use client';
import {useEffect,useState,type ClipboardEvent,type FormEvent} from 'react';
import {ExternalLink,ImagePlus,Link2,LoaderCircle,Pencil,RotateCcw,Trash2,Upload,Users,X} from 'lucide-react';
import {Modal,Button,Field,ErrorMessage} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useWorkspace} from '@/features/workspace/context';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {D} from '@/lib/calculations/decimal';
import type {Trade,TradingAccount} from '@/types/trading';
import {AccountDot,StageChip,fill} from '@/features/workspace/account-scope';
import {executionR} from '@/lib/analytics/multi-account';
import {money,number,signedMoney,formatR,formatDate,percent,signedPercent} from '@/lib/format';
import {initialRisk,plannedR,realizedR} from '@/lib/analytics/risk';
import {RealizedR} from './trade-table';
import {useGuide} from '@/features/guide/guide';
import {classify} from '@/lib/analytics/journal';
import {numericInputValue} from '@/lib/numeric-input';
import {tradeResultPercent} from '@/lib/calculations/trade-return';
import {EVIDENCE_SLOTS,MAX_EVIDENCE_BYTES,evidencePathForSlot} from '@/lib/evidence';
import {localTradeDate} from '@/lib/trade-date';
import {EvidenceImage} from './evidence-image';
import {ShareTradeDialog} from './share-trade-dialog';
import {SavedValueField} from './saved-value-field';
import {InstrumentLabel} from '@/components/instrument-icon';
import {InstrumentField} from '@/features/instruments/instrument-picker';

/** 1.2708000000 → 1.2708 */
const trimPrice=(v:string)=>v.includes('.')?v.replace(/0+$/,'').replace(/\.$/,''):v;
const imageTypes=['image/png','image/jpeg','image/webp','image/gif'];
const mindsetValues=['euphoria','trust','neutral','fear','fomo','anxiety'] as const;
const sessionOptions=[['Asia','journal.session.asia'],['Sydney','journal.session.sydney'],['London','journal.session.london'],['New York','journal.session.newYork'],['Other','journal.session.other']] as const;
const evidenceLabelKeys=['journal.evidence.direction','journal.evidence.context','journal.evidence.narrative','journal.evidence.modelEntry'] as const;
type UploadStatus='empty'|'selected'|'uploading'|'uploaded'|'error';
type EvidenceSlot={file:File|null;status:UploadStatus;stored:boolean;remove:boolean;error:string};

function initialSlots(trade?:Trade):EvidenceSlot[]{
 return Array.from({length:EVIDENCE_SLOTS},(_,index)=>{const stored=Boolean(trade&&evidencePathForSlot(trade,index+1));return {file:null,status:stored?'uploaded':'empty',stored,remove:false,error:''};});
}

function SelectedImage({file,alt}:{file:File;alt:string}){
 const [src,setSrc]=useState('');
 useEffect(()=>{const url=URL.createObjectURL(file);setSrc(url);return()=>URL.revokeObjectURL(url);},[file]);
 return src?<img className="evidence-selected-image" src={src} alt={alt}/>:null;
}

const localTradeTime=()=>new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());

type ExtraExecution={on:boolean;risk:string;gross:string;commission:string};
export function TradeDialog({open,onOpenChange,trade,onPersisted,onSaved,siblings=1}:{open:boolean;onOpenChange:(v:boolean)=>void;trade?:Trade;onPersisted?:()=>void|Promise<void>;onSaved?:()=>void|Promise<void>;siblings?:number}){
 const {account:primary,accounts,strategies=[],refresh,notify}=useWorkspace(),{t}=useLanguage();
 const [mainAccountId,setMainAccountId]=useState(trade?.accountId||primary?.id||'');
 const account:TradingAccount|null=accounts.find(a=>a.id===(trade?.accountId||mainAccountId))||primary;
 const [extra,setExtra]=useState<Record<string,ExtraExecution>>({});
 const others=trade?[]:accounts.filter(a=>a.id!==account?.id);
 const chosen=others.filter(a=>extra[a.id]?.on),executionCount=1+chosen.length;
 const updateExtra=(id:string,patch:Partial<ExtraExecution>)=>setExtra(current=>({...current,[id]:{...(current[id]??{on:false,risk:'',gross:'',commission:''}),...patch}}));
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[slots,setSlots]=useState<EvidenceSlot[]>(()=>initialSlots(trade)),[persistedTrade,setPersistedTrade]=useState<Trade|undefined>(trade);
 const [grossInput,setGrossInput]=useState(numericInputValue(trade?.grossPnl??trade?.pnl)),[commissionInput,setCommissionInput]=useState(numericInputValue(trade?.commission));
 const record=persistedTrade||trade;
 const updateSlot=(index:number,patch:Partial<EvidenceSlot>)=>setSlots(current=>current.map((slot,i)=>i===index?{...slot,...patch}:slot));
 function chooseImage(index:number,file:File|undefined){
  if(!file)return;
  if(!imageTypes.includes(file.type)){updateSlot(index,{file:null,status:'error',error:t('journal.evidenceTypeError')});return;}
  if(file.size>MAX_EVIDENCE_BYTES){updateSlot(index,{file:null,status:'error',error:t('journal.evidenceSizeError')});return;}
  updateSlot(index,{file,status:'selected',remove:false,error:''});setError('');
 }
 let netPreview='';
 try{if(grossInput.trim())netPreview=new D(grossInput).plus(new D(commissionInput||0).abs().negated()).toString();}catch{/* Validation displays when submitted. */}
 const calculatedRisk=tradeResultPercent(netPreview||null,account?.initialBalance);
 function pasteImage(index:number,event:ClipboardEvent<HTMLElement>){
  const file=[...event.clipboardData.items].find(item=>item.type.startsWith('image/'))?.getAsFile();
  if(file){event.preventDefault();chooseImage(index,file);}
 }
 function removeImage(index:number){
  const slot=slots[index];
  if(slot.file){updateSlot(index,{file:null,status:slot.stored?'uploaded':'empty',remove:false,error:''});return;}
  updateSlot(index,{file:null,status:'empty',stored:false,remove:slot.stored,error:''});
 }
 async function persistSlot(index:number,tradeId:string){
  const slot=slots[index];
  if(!slot.file&&!slot.remove)return true;
  updateSlot(index,{status:'uploading',error:''});
  try{
   if(slot.file){const form=new FormData();form.set('image',slot.file);await api(`/api/trades/${tradeId}/evidence?slot=${index+1}`,{method:'POST',body:form});updateSlot(index,{file:null,status:'uploaded',stored:true,remove:false,error:''});}
   else{await api(`/api/trades/${tradeId}/evidence?slot=${index+1}`,{method:'DELETE'});updateSlot(index,{status:'empty',stored:false,remove:false,error:''});}
   return true;
  }catch(err){updateSlot(index,{status:'error',error:message(err)});return false;}
 }
 async function retrySlot(index:number){
  if(!record)return;
  const ok=await persistSlot(index,record.id);await refresh();await onPersisted?.();
  if(ok){setError('');notify(t('journal.imageUploaded'));}
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!account)return;setBusy(true);setError('');
  const data=Object.fromEntries(new FormData(e.currentTarget));
  try{
   data.evidenceUrl=String(data.evidenceUrl||'').trim();data.tags=record?.tags||'';
   const risk=data.riskPercent?new D(String(data.riskPercent)).div(100).toString():null;
   const additionalEvidenceUrls=[2,3,4].map(index=>String(data[`evidenceLink${index}`]||'').trim());
   for(const index of [2,3,4])delete data[`evidenceLink${index}`];
   let saved:Trade;
   if(!record&&chosen.length){
    // One idea on several accounts: decision fields once, money and risk per account.
    const {grossPnl,commission,...shared}=data;delete shared.riskPercent;
    const percent=(value:string)=>value.trim()?new D(value).div(100).toString():null;
    const executions=[{accountId:account.id,riskPercent:risk,grossPnl,commission},...chosen.map(a=>({accountId:a.id,riskPercent:percent(extra[a.id].risk),grossPnl:extra[a.id].gross,commission:extra[a.id].commission}))];
    const list=await api<Trade[]>('/api/trade-ideas',{method:'POST',body:JSON.stringify({shared:{...shared,additionalEvidenceUrls},executions})});
    saved=list.find(item=>item.accountId===account.id)||list[0];
   }else saved=await api<Trade>(record?`/api/trades/${record.id}`:'/api/trades',{method:record?'PATCH':'POST',body:JSON.stringify({...data,additionalEvidenceUrls,accountId:account.id,riskPercent:risk,version:record?.version})});
   setPersistedTrade(saved);
   const results=await Promise.all(slots.map((_,index)=>persistSlot(index,saved.id)));
   await refresh();await onPersisted?.();
   if(results.some(ok=>!ok)){const copy=t('journal.savedImageError');setError(copy);notify(copy);return;}
   notify(record?t('journal.updated'):executionCount>1?fill(t('ideas.savedOn'),{count:executionCount}):t('journal.recorded'));await onSaved?.();onOpenChange(false);
  }catch(err){setError(message(err));}finally{setBusy(false);}
 }
 const hasEvidence=Boolean(record?.evidencePath||record?.additionalEvidencePaths?.some(Boolean)||record?.evidenceUrl||record?.additionalEvidenceUrls?.some(Boolean));
 return <Modal open={open} onOpenChange={onOpenChange} title={record?fill(t('journal.editTitle'),{number:String(record.sequence)}):t('journal.recordTitle')} description={t('journal.formDescription')} wide>
  <form onSubmit={submit} className="form-stack">
   <ErrorMessage error={error}/>
   {record&&siblings>1&&<p className="info-note">{fill(t('trade.sharedTitle'),{count:siblings})}. {t('trade.sharedNote')}</p>}
   {!record&&accounts.length>1&&<Field label={t('ideas.mainAccount')}><select value={account?.id||''} onChange={event=>{setMainAccountId(event.target.value);setExtra(current=>({...current,[event.target.value]:{...current[event.target.value],on:false,risk:'',gross:'',commission:''}}));}}>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
   <div className="form-grid trade-form-grid">
    <InstrumentField label={t('journal.instrument')} initialId={record?.instrumentId} initialSymbol={record?.symbol}/>
    <Field label={t('journal.tradeDate')} hint={t('journal.tradeDateHint')}><input name="date" type="date" defaultValue={record?record.date||'':localTradeDate()}/></Field>
    <Field label={`${t('journal.grossResult')} (${account?.currency||'USD'})`} hint={t('journal.grossResultHint')}><input name="grossPnl" type="number" step="0.00000001" max="1000000000000" min="-1000000000000" placeholder={t('journal.netResultPlaceholder')} value={grossInput} onChange={event=>setGrossInput(event.target.value)}/></Field>
    <Field label={`${t('journal.commission')} (${account?.currency||'USD'})`} hint={t('journal.commissionHint')}><input name="commission" type="number" step="0.00000001" max="1000000000000" min="-1000000000000" placeholder="-" value={commissionInput} onChange={event=>setCommissionInput(event.target.value)}/></Field>
    <Field label={`${t('journal.netResult')} (${account?.currency||'USD'})`} hint={t('journal.netResultFormula')}><output className={`net-result-preview ${netPreview&&Number(netPreview)<0?'negative':netPreview?'positive':''}`}>{netPreview?number(Number(netPreview)):'—'}</output></Field>
    <div className="trade-risk-fields">
     <Field label={t('journal.riskPercent')} hint={t('journal.riskPercentFormula')}><output className={`net-result-preview ${calculatedRisk!==null&&Number(calculatedRisk)<0?'negative':calculatedRisk!==null&&Number(calculatedRisk)>0?'positive':''}`}>{calculatedRisk===null?'—':signedPercent(Number(calculatedRisk))}</output></Field>
     <Field label={t('journal.riskPlannedPercent')}><input name="riskPercent" type="number" min="0" max="100" step="0.000001" placeholder="1.00" defaultValue={record?.riskPercent?numericInputValue(record.riskPercent,100):''}/></Field>
    </div>
    <Field label={t('journal.plannedR')}><input name="rewardRisk" type="number" min="0" max="1000" step="0.00000001" placeholder="2.50" defaultValue={numericInputValue(record?.rewardRisk)}/></Field>
    <Field label={t('journal.duration')}><input name="duration" type="number" min="0" max="10000000" step="0.01" placeholder="30" defaultValue={numericInputValue(record?.duration)}/></Field>
   </div>
   {others.length>0&&<section className="execution-section" aria-labelledby="executions-heading">
    <div className="execution-heading"><h3 id="executions-heading">{t('ideas.executedOn')}</h3><p>{t('ideas.executedOnHint')}</p></div>
    <div className="execution-list">
     <div className="execution-row-form main"><span className="execution-account"><input type="checkbox" checked disabled aria-label={account?.name}/><AccountDot color={account?.color||''}/><strong>{account?.name}</strong>{account&&<StageChip account={account}/>}</span><small className="muted">{t('ideas.mainAccount')}</small></div>
     {others.map(a=>{const row=extra[a.id];return <div className={`execution-row-form ${row?.on?'on':''}`} key={a.id}>
      <label className="execution-account"><input type="checkbox" aria-label={a.name} checked={Boolean(row?.on)} onChange={event=>updateExtra(a.id,{on:event.target.checked})}/><AccountDot color={a.color}/><strong>{a.name}</strong><StageChip account={a}/></label>
      {row?.on&&<div className="execution-inputs">
       <Field label={t('ideas.riskOnAccount')}><input type="number" min="0" max="100" step="0.000001" placeholder={a.defaultRiskPercent?numericInputValue(a.defaultRiskPercent,100):'0.50'} value={row.risk} onChange={event=>updateExtra(a.id,{risk:event.target.value})}/></Field>
       <Field label={`${t('ideas.resultOnAccount')} (${a.currency})`}><input type="number" step="0.00000001" max="1000000000000" min="-1000000000000" value={row.gross} onChange={event=>updateExtra(a.id,{gross:event.target.value})}/></Field>
       <Field label={`${t('ideas.commissionOnAccount')} (${a.currency})`}><input type="number" step="0.00000001" max="1000000000000" min="-1000000000000" placeholder="-" value={row.commission} onChange={event=>updateExtra(a.id,{commission:event.target.value})}/></Field>
      </div>}
     </div>;})}
    </div>
   </section>}
   <details className="form-details" open={Boolean(record?.notes||record?.strategy||record?.mindset||record?.entryPrice||hasEvidence)}>
    <summary>{t('journal.context')}</summary>
    <div className="form-grid context-grid">
     <Field label={t('journal.tradeTime')} hint={t('journal.tradeTimeHint')}><input name="tradeTime" type="time" step="60" defaultValue={record?.tradeTime?.slice(0,5)||localTradeTime()}/></Field>
     <Field label={t('journal.grade')}><select name="setupGrade" defaultValue={record?.setupGrade||''}><option value="">{t('journal.unspecified')}</option>{['A+','A','B+','B'].map(grade=><option key={grade} value={grade}>{grade}</option>)}</select></Field>
     <div className="context-grid-wide"><SavedValueField kind="strategy" name="strategy" label={t('journal.strategy')} initialValue={record?.strategy||''} placeholder={t('journal.strategyPlaceholder')} hint={t('journal.strategyHint')} items={strategies} maxLength={80}/></div>
     <Field label={t('journal.session')}><select name="session" defaultValue={record?.session||''}><option value="">{t('journal.unspecified')}</option>{sessionOptions.map(([value,key])=><option key={value} value={value}>{t(key)}</option>)}</select></Field>
     <Field label={t('journal.direction')}><select name="direction" defaultValue={record?.direction||''}><option value="">{t('journal.unspecified')}</option><option value="long">{t('journal.long')}</option><option value="short">{t('journal.short')}</option></select></Field>
    </div>
    <fieldset className="price-fields"><legend>{t('trade.prices')}</legend>{([['entryPrice','trade.entryPrice'],['exitPrice','trade.exitPrice'],['stopPrice','trade.stopLoss'],['targetPrice','trade.takeProfit']] as const).map(([name,key])=><Field key={name} label={t(key)}><input name={name} type="number" inputMode="decimal" min="0" step="any" defaultValue={record?.[name]?trimPrice(record[name]!):''}/></Field>)}</fieldset>
    <Field label={t('journal.analysis')}><textarea name="notes" rows={3} maxLength={10000} placeholder={t('journal.analysisPlaceholder')} defaultValue={record?.notes||''}/></Field>
    <Field label={t('journal.mindset')}><select name="mindset" defaultValue={record?.mindset||''}><option value="">{t('journal.unspecified')}</option>{mindsetValues.map(value=><option key={value} value={value}>{t(`journal.mindset.${value}`)}</option>)}</select></Field>
    <Field label={t('journal.mindsetNote')}><textarea name="feelings" rows={3} maxLength={5000} placeholder={t('journal.mindsetPlaceholder')} defaultValue={record?.feelings||''}/></Field>
    <section className="evidence-section" aria-labelledby="evidence-heading">
     <div className="evidence-heading"><div><h3 id="evidence-heading">{t('journal.evidenceTitle')}</h3><p>{t('journal.evidenceDescription')}</p></div><span>{t('journal.evidenceOptional')}</span></div>
     <div className="evidence-grid">
      {slots.map((slot,index)=>{const storedSrc=record&&slot.stored?`/api/trades/${record.id}/evidence?slot=${index+1}`:'';return <article className={`evidence-slot is-${slot.status}`} key={index} tabIndex={0} aria-label={`${t('journal.evidencePaste')}${index?` ${index+1}`:''}`} onPaste={event=>pasteImage(index,event)}>
       <div className="evidence-slot-heading"><strong>{t(evidenceLabelKeys[index])}</strong><span className={`evidence-status ${slot.status}`} role="status">{slot.status==='empty'&&slot.remove?t('journal.statusRemoved'):t(`journal.status.${slot.status}` as MessageKey)}</span></div>
       <div className="evidence-media">
        {slot.status==='uploaded'&&storedSrc?<EvidenceImage src={storedSrc} alt={`${t('journal.evidencePreview')}: ${t(evidenceLabelKeys[index])}`} openLabel={`${t('journal.openPreview')}: ${t(evidenceLabelKeys[index])}`} closeLabel={t('journal.closePreview')}/>:slot.file?<SelectedImage file={slot.file} alt={`${t('journal.selectedPreview')}: ${t(evidenceLabelKeys[index])}`}/>:<div className="evidence-empty"><ImagePlus size={20}/><span>{t('journal.imageOrLink')}</span></div>}
        {slot.status==='uploading'&&<div className="evidence-progress" aria-label={t('journal.status.uploading')}><LoaderCircle size={22} className="spin"/></div>}
       </div>
       <div className="evidence-slot-actions">
        <label className="button secondary evidence-picker"><Upload size={14}/>{slot.stored||slot.file?t('journal.replaceImage'):t('journal.chooseImage')}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={slot.status==='uploading'} aria-label={`${t('journal.chooseImage')} ${index+1}`} onChange={event=>{chooseImage(index,event.target.files?.[0]);event.target.value='';}}/></label>
        {(slot.file||slot.stored||slot.remove)&&<Button type="button" variant="ghost" disabled={slot.status==='uploading'} onClick={()=>removeImage(index)}><X size={14}/>{t('journal.removeImage')}</Button>}
        {slot.status==='error'&&record&&(slot.file||slot.remove)&&<Button type="button" variant="ghost" onClick={()=>void retrySlot(index)}><RotateCcw size={14}/>{t('journal.retryUpload')}</Button>}
       </div>
       {slot.error&&<p className="evidence-slot-error" role="alert">{slot.error}</p>}
       <Field label={fill(t('journal.evidenceLinkNamed'),{label:t(evidenceLabelKeys[index])})}><input name={index===0?'evidenceUrl':`evidenceLink${index+1}`} type="url" maxLength={2048} placeholder="https://www.tradingview.com/x/…" defaultValue={index===0?record?.evidenceUrl||'':record?.additionalEvidenceUrls?.[index-1]||''}/></Field>
      </article>;})}
     </div>
     <small className="evidence-hint">{t('journal.evidenceHint')}</small>
    </section>
   </details>
   <div className="dialog-actions"><Button type="button" variant="secondary" disabled={busy} onClick={()=>onOpenChange(false)}>{t('app.cancel')}</Button><Button loading={busy}>{record?t('journal.saveChanges'):executionCount>1?fill(t('ideas.saveOn'),{count:executionCount}):t('action.record')}</Button></div>
  </form>
 </Modal>;
}

export function TradeDetails({trade,onClose,onChanged}:{trade:Trade|null;onClose:()=>void;onChanged?:()=>void|Promise<void>}){
 const {account:primary,accounts,refresh,notify}=useWorkspace(),{t}=useLanguage(),guide=useGuide();const [editing,setEditing]=useState(false),[deleting,setDeleting]=useState(false),[sharing,setSharing]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [executions,setExecutions]=useState<Trade[]>([]),[revision,setRevision]=useState(0);
 useEffect(()=>{if(!trade?.ideaId)return;const abort=new AbortController();api<{trades:Trade[]}>(`/api/trade-ideas/${trade.ideaId}`,{signal:abort.signal}).then(r=>setExecutions(r.trades)).catch(()=>{});return ()=>abort.abort();},[trade?.ideaId,revision]);
 const account=accounts.find(a=>a.id===trade?.accountId)||primary;
 if(!trade||!account)return null;
 async function unlink(id:string){setBusy(true);setError('');try{await api('/api/trade-ideas/unlink',{method:'POST',body:JSON.stringify({tradeId:id})});notify(t('ideas.unlinked'));await refresh();await onChanged?.();if(id===trade!.id)onClose();else setRevision(v=>v+1);}catch(e){setError(message(e));}finally{setBusy(false);}}
 const shared=executions.length>1,closedExecutions=executions.filter(e=>e.pnl!==null);
 const combined=shared&&closedExecutions.length&&new Set(executions.map(e=>accounts.find(a=>a.id===e.accountId)?.currency)).size===1?closedExecutions.reduce((sum,e)=>sum+Number(e.pnl),0):null;
 const prices:[string,string|null|undefined][]=[[t('trade.entryPrice'),trade.entryPrice],[t('trade.stopLoss'),trade.stopPrice],...(trade.targetPrice?[[t('trade.takeProfit'),trade.targetPrice] as [string,string]]:[]),[t('trade.exitPrice'),trade.exitPrice]];
 // Risk and result: 1 R, realized R (est. when it uses the account default) and planned R only with a valid stop and target.
 const risk=initialRisk(trade,account),realized=realizedR(trade,account),planned=plannedR(trade);
 const outcome=classify(trade.pnl,account.breakEvenBand),calculatedRisk=tradeResultPercent(trade.pnl,account.initialBalance),paths=Array.from({length:EVIDENCE_SLOTS},(_,index)=>evidencePathForSlot(trade,index+1)),links=[trade.evidenceUrl,...(trade.additionalEvidenceUrls||[])],tradeId=trade.id,tradeVersion=trade.version;
 async function remove(){setBusy(true);setError('');try{await api(`/api/trades/${tradeId}?version=${tradeVersion}`,{method:'DELETE'});await refresh();await onChanged?.();notify(t('journal.deleted'));setDeleting(false);onClose();}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <><Modal open={!editing&&!deleting} onOpenChange={v=>{if(!v)onClose();}} title={`${t('journal.operation')} #${trade.sequence}`} description={`${accounts.length>1&&executions.length<2?`${account.name} · `:''}${trade.symbol||t('journal.unspecified')} · ${trade.date?formatDate(trade.date):t('journal.noDate')}${trade.tradeTime?` · ${trade.tradeTime.slice(0,5)}`:''}`} wide>
  <div className="trade-detail-result"><div className="trade-detail-identity"><InstrumentLabel instrumentId={trade.instrumentId} symbol={trade.symbol} name size={36} fallback={t('journal.unspecified')}/><span className={`outcome-badge ${outcome}`}>{t(outcome==='breakeven'?'journal.breakEven':outcome==='open'?'journal.incomplete':outcome==='win'?'journal.win':'journal.loss')}</span>{trade.direction&&<span className={`direction-chip ${trade.direction}`}>{t(`journal.${trade.direction}`)}</span>}</div>{shared?<div className="trade-detail-total"><small>{t('trade.combinedNet')}</small><strong className={combined===null?'muted':combined>=0?'positive':'negative'}>{combined===null?'—':signedMoney(combined,account.currency)}</strong></div>:<strong className={Number(trade.pnl)>=0?'positive':'negative'}>{trade.pnl===null?t('journal.awaitingResult'):signedMoney(Number(trade.pnl),account.currency)}</strong>}</div>
  {shared&&<p className="trade-shared-note"><Link2 size={14}/><span><strong>{fill(t('trade.sharedTitle'),{count:executions.length})}.</strong> {t('trade.sharedNote')}</span></p>}
  <dl className="details-grid">{[[t('ideas.account'),account.name],[t('journal.tradeTime'),trade.tradeTime?.slice(0,5)||'—'],[t('journal.direction'),trade.direction?t(`journal.${trade.direction}`):'—'],...(trade.lots?[[t('trade.lots'),trimPrice(trade.lots)]]:[]),...(shared?[]:[[t('journal.grossResult'),trade.grossPnl===null?'—':signedMoney(Number(trade.grossPnl),account.currency)],[t('journal.commission'),signedMoney(Number(trade.commission),account.currency)],[t('journal.netResult'),trade.pnl===null?'—':signedMoney(Number(trade.pnl),account.currency)],[t('journal.riskPercent'),calculatedRisk===null?'—':signedPercent(Number(calculatedRisk))],...(trade.riskPercent?[[t('journal.riskPlannedPercent'),percent(Number(trade.riskPercent)*100)]]:[])]),[t('journal.duration'),trade.duration===null?'—':`${number(trade.duration)} ${t('journal.minutesShort')}`],[t('journal.strategy'),trade.strategy||'—'],[t('journal.grade'),trade.setupGrade||'—'],[t('journal.mindset'),trade.mindset?t(`journal.mindset.${trade.mindset}`):'—'],[t('journal.session'),trade.session||'—']].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  {prices.some(([,v])=>v)&&<section className="trade-prices"><h3>{t('trade.prices')}</h3><dl>{prices.map(([k,v])=><div key={k}><dt>{k}</dt><dd className="mono">{v?trimPrice(v):'—'}</dd></div>)}</dl></section>}
  {!shared&&(risk.amount||realized!==null||planned!==null)&&<section className="trade-risk"><h3>{t('trade.riskSection')}</h3><dl>
   {risk.amount&&<div><dt>{t('trade.oneR')}</dt><dd>{money(risk.amount.toNumber(),account.currency)}</dd></div>}
   {realized!==null&&<div><dt>{t('trade.realizedR')}</dt><dd><RealizedR r={realized} estimated={risk.source==='default'} risk={account.defaultRiskPercent?percent(Number(account.defaultRiskPercent)*100):null}/></dd></div>}
   {planned!==null&&<div><dt>{t('trade.plannedR')}</dt><dd>{formatR(planned,{signed:false})}</dd></div>}
  </dl><button type="button" className="text-link what-is-r" onClick={()=>guide?.openHelp('r')}>{t('help.r.link')}</button></section>}
  <TradeProvenance tradeId={trade.id}/>
  {shared&&<section className="idea-executions"><h3>{t('trade.byAccount')}</h3><ErrorMessage error={error}/><div className="table-scroll"><table className="execution-table"><thead><tr><th>{t('trade.accountColumn')}</th><th className="numeric">{t('trade.grossColumn')}</th><th className="numeric">{t('trade.commissionColumn')}</th><th className="numeric">{t('trade.netColumn')}</th><th className="numeric">{t('ideas.riskOnAccount')}</th><th className="numeric">{t('trade.rColumn')}</th><th><span className="sr-only">{t('ideas.unlink')}</span></th></tr></thead><tbody>{executions.map(e=>{const owner=accounts.find(a=>a.id===e.accountId),money=owner?.currency||'USD',r=owner?executionR(e,owner):null;return <tr key={e.id} className={e.id===trade.id?'current':''}><td><span className="table-account"><AccountDot color={owner?.color||''}/>{owner?.name}</span></td><td className="numeric">{e.grossPnl===null?'—':signedMoney(Number(e.grossPnl),money)}</td><td className="numeric muted">{signedMoney(-Math.abs(Number(e.commission)),money)}</td><td className={`numeric table-pnl ${e.pnl===null?'muted':Number(e.pnl)>=0?'positive':'negative'}`}>{e.pnl===null?'—':signedMoney(Number(e.pnl),money)}</td><td className="numeric muted">{e.riskPercent?percent(Number(e.riskPercent)*100):'—'}</td><td className="numeric">{r===null?'—':`${formatR(r)}`}</td><td><Button variant="ghost" disabled={busy} onClick={()=>void unlink(e.id)}>{t('ideas.unlink')}</Button></td></tr>;})}</tbody></table></div></section>}
  {trade.notes&&<div className="detail-notes"><h3>{t('journal.analysis')}</h3><p>{trade.notes}</p></div>}{trade.feelings&&<div className="detail-notes"><h3>{t('journal.mindsetNote')}</h3><p>{trade.feelings}</p></div>}{trade.tags&&<p className="muted">{t('journal.tags')}: {trade.tags}</p>}
  {(paths.some(Boolean)||links.some(Boolean))&&<section className="trade-evidence"><h3>{t('journal.evidenceTitle')}</h3><div className="trade-evidence-grid">{paths.map((path,index)=>(path||links[index])&&<div className="trade-evidence-slot" key={index}><strong>{t(evidenceLabelKeys[index])}</strong>{path&&<EvidenceImage src={`/api/trades/${trade.id}/evidence?slot=${index+1}`} alt={`${t('journal.evidencePreview')}: ${t(evidenceLabelKeys[index])}`} openLabel={`${t('journal.openPreview')}: ${t(evidenceLabelKeys[index])}`} closeLabel={t('journal.closePreview')}/>} {links[index]&&<a href={links[index]} target="_blank" rel="noopener noreferrer" className="text-link" aria-label={`${t('journal.openEvidence')}: ${t(evidenceLabelKeys[index])}`}>{t('journal.openEvidence')}<ExternalLink size={15}/></a>}</div>)}</div></section>}
  {trade.sourceRow&&<p className="source-caption">{fill(t('journal.sourceCaption'),{sheet:account.sourceSheet||'',row:String(trade.sourceRow)})}</p>}
  <div className="dialog-actions spread"><Button variant="ghost" onClick={()=>setDeleting(true)}><Trash2 size={15}/>{t('journal.delete')}</Button><div className="trade-detail-actions"><Button variant="secondary" onClick={()=>void api('/api/feed/share',{method:'POST',body:JSON.stringify({type:'trade',ideaId:trade.ideaId})}).then(()=>notify(t('friends.tradeShared'))).catch(e=>setError(message(e)))}><Users size={15}/>{t('friends.shareTrade')}</Button><Button variant="secondary" onClick={()=>setSharing(true)}><Link2 size={15}/>{t('share.action')}</Button><Button onClick={()=>setEditing(true)}><Pencil size={15}/>{t('journal.edit')}</Button></div></div>
 </Modal><TradeDialog key={`${trade.id}-${trade.version}`} open={editing} onOpenChange={setEditing} trade={trade} siblings={executions.length} onPersisted={onChanged} onSaved={onClose}/><ShareTradeDialog tradeId={trade.id} sequence={trade.sequence} open={sharing} onOpenChange={setSharing}/><Modal open={deleting} onOpenChange={setDeleting} title={t('journal.deleteTitle')} description={fill(t('journal.deleteDescription'),{number:String(trade.sequence)})}><ErrorMessage error={error}/><div className="dialog-actions"><Button variant="secondary" onClick={()=>setDeleting(false)}>{t('journal.keep')}</Button><Button variant="danger" loading={busy} onClick={remove}>{t('journal.delete')}</Button></div></Modal></>;
}

/** "Importado de «archivo» el 14 dic 2026": shown only for trades that came from an import. */
function TradeProvenance({tradeId}:{tradeId:string}){
 const {t}=useLanguage(),[source,setSource]=useState<{fileName:string;importedAt:string}|null>(null);
 useEffect(()=>{setSource(null);const abort=new AbortController();api<{fileName:string;importedAt:string}|null>(`/api/trades/${tradeId}/provenance`,{signal:abort.signal}).then(r=>setSource(r&&typeof r.fileName==='string'&&typeof r.importedAt==='string'&&r.fileName&&r.importedAt?r:null)).catch(()=>{});return ()=>abort.abort();},[tradeId]);
 return source?<p className="source-caption trade-provenance">{fill(t('trade.importedFrom'),{file:source.fileName,date:formatDate(source.importedAt)})}</p>:null;
}
