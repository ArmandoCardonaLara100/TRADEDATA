'use client';
import {useState} from 'react';
import {TriangleAlert} from 'lucide-react';
import {Button,Empty,ErrorMessage,Field,Modal,Panel} from '@/components/ui';
import {api,ApiError,message} from '@/lib/client';
import {formatDate,signedMoney} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {stagePhase} from '@/lib/analytics/stages';
import {fill} from '@/features/workspace/account-scope';
import {MoveConfirm,tradeAction} from './phase-overview';
import type {PhaseChange,PhaseMove,PhaseTrade} from '@/lib/server/repository';
import type {AccountStage} from '@/types/trading';

type Translate=(key:MessageKey)=>string;
/** A phase as trades see it: the stage after a burned account holds what came afterwards. */
export function phaseLabel(stage:string,t:Translate){
 const phase=stagePhase(stage);
 return phase!==null?fill(t('stages.phase'),{phase}):t(stage==='funded'?'stages.funded':'phase.afterBurn');
}
export function phaseError(error:unknown,t:Translate){
 const text=message(error);
 if(/cannot start before/.test(text))return t('phase.errorBefore');
 if(/withdrawals first/.test(text))return t('phase.errorWithdrawals');
 return text;
}
export type TradeLike=Pick<PhaseTrade,'sequence'|'symbol'|'direction'|'pnl'|'date'|'time'|'at'|'closeKnown'|'futureDated'>;
/** Date, time, number, instrument, direction and net result of one trade. */
export function TradeLine({trade,currency,zone,t}:{trade:TradeLike;currency:string;zone:string;t:Translate}){
 const when=trade.at?formatDate(trade.at,{timeZone:zone,withTime:true}):trade.date?`${formatDate(trade.date)}, ${t('phase.noTime')}`:'—',net=trade.pnl===null?null:Number(trade.pnl);
 return <span className="phase-trade">
  <span className="phase-trade-main"><strong>#{trade.sequence} {trade.symbol||'—'}</strong>{trade.direction&&<small>{t(trade.direction==='long'?'journal.long':'journal.short')}</small>}</span>
  <span className={`phase-trade-net ${net===null||net===0?'':net>0?'positive':'negative'}`}>{net===null?'—':signedMoney(net,currency)}</span>
  <span className="phase-trade-when">{when}{trade.futureDated&&<em><TriangleAlert size={11}/>{t('phase.futureDated')}</em>}</span>
 </span>;
}

export interface Boundary {tradeId:string|null;manual:boolean;startedAt:string}
/** Which trade ended the phase: the ten most recent closed ones, or a date and time typed by hand. */
export function BoundaryPicker({question,trades,currency,zone,value,onChange,confirmText}:{question:string;trades:PhaseTrade[];currency:string;zone:string;value:Boundary;onChange:(value:Boundary)=>void;confirmText?:string}){
 const {t}=useLanguage(),[shown,setShown]=useState(10);
 const closed=trades.filter(tr=>tr.pnl!==null&&tr.at),selected=closed.find(tr=>tr.id===value.tradeId);
 const list=closed.slice(0,shown);if(selected&&!list.includes(selected))list.push(selected);
 return <fieldset className="phase-picker">
  <legend>{question}</legend>
  {/* With a pass or burn sentence, that sentence is the explanation; the generic hint would contradict a burn. */}
  {(!confirmText||!closed.length)&&<p className="phase-picker-hint">{closed.length?t('phase.pickHint'):t('phase.noClosed')}</p>}
  {closed.length>0&&<p className="phase-picker-hint faint">{fill(t('phase.pickRecent'),{count:list.length,zone})}</p>}
  {closed.length>0&&<div className="phase-options">
   {list.map(tr=><label key={tr.id} className="phase-option"><input type="radio" name="phase-boundary" checked={!value.manual&&value.tradeId===tr.id} onChange={()=>onChange({...value,manual:false,tradeId:tr.id})}/><TradeLine trade={tr} currency={currency} zone={zone} t={t}/></label>)}
   {closed.length>shown&&<button type="button" className="text-link phase-more" onClick={()=>setShown(n=>n+10)}>{t('phase.more')}</button>}
  </div>}
  <div className="phase-options">
   <label className="phase-option"><input type="radio" name="phase-boundary" checked={value.manual} onChange={()=>onChange({...value,manual:true})}/><span className="phase-trade"><strong>{t('phase.manual')}</strong></span></label>
  </div>
  {confirmText&&(value.manual||value.tradeId)&&<p className="info-note" role="status">{confirmText}</p>}
  {value.manual&&<Field label={t('phase.manual')} hint={fill(t('phase.manualHint'),{zone})}><input type="datetime-local" step="1" required value={value.startedAt} onChange={e=>onChange({...value,startedAt:e.target.value})}/></Field>}
 </fieldset>;
}

export interface ChangeRequest {action:'start'|'transition'|'edit'|'undo';data?:Record<string,unknown>}
/** Ask the server what a change would do; nothing is saved. */
export const previewChange=(accountId:string,request:ChangeRequest)=>api<PhaseChange>(`/api/accounts/${accountId}/stages/change`,{method:'POST',body:JSON.stringify({...request,confirm:false})});
export const confirmChange=(accountId:string,request:ChangeRequest,token:string,keep:string[]=[])=>api<PhaseChange>(`/api/accounts/${accountId}/stages/change`,{method:'POST',body:JSON.stringify({...request,confirm:true,token,keep})});

/** Every trade the change would move, with the choice to leave some where they are. */
export function ChangePreview({accountId,request,initial,currency,danger,first,onDone,onCancel}:{accountId:string;first?:boolean;request:ChangeRequest;initial:PhaseChange;currency:string;danger?:boolean;onDone:()=>void;onCancel:()=>void}){
 const {t}=useLanguage(),[preview,setPreview]=useState(initial),[keep,setKeep]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[changed,setChanged]=useState(false);
 const groups=new Map<string,PhaseMove[]>();
 for(const move of preview.moves){const key=`${move.from}>${move.to}`;groups.set(key,[...(groups.get(key)||[]),move]);}
 async function confirm(){
  setBusy(true);setError('');
  try{await confirmChange(accountId,request,preview.token,keep);onDone();}
  catch(e){
   if(e instanceof ApiError&&e.status===409){try{setPreview(await previewChange(accountId,request));setKeep([]);setChanged(true);}catch(again){setError(phaseError(again,t));}}
   else setError(phaseError(e,t));
  }finally{setBusy(false);}
 }
 return <Modal open onOpenChange={open=>{if(!open&&!busy)onCancel();}} title={t('phase.previewTitle')} description={preview.boundaryAt?fill(t(first?'phase.startsAt':'phase.boundary'),{date:formatDate(preview.boundaryAt,{timeZone:preview.zone,withTime:true}),zone:preview.zone}):t('phase.undoHint')}>
  <div className="phase-preview">
   <ErrorMessage error={error}/>
   {changed&&<p className="info-note" role="status">{t('phase.changed')}</p>}
   {!preview.moves.length&&<p className="phase-preview-none">{t('phase.previewNone')}</p>}
   {[...groups].map(([key,moves])=>{const moving=moves.filter(m=>!keep.includes(m.tradeId)).length;return <section key={key}>
    <h3>{fill(t('phase.previewMoves'),{count:moving,from:phaseLabel(moves[0].from,t),to:phaseLabel(moves[0].to,t)})}</h3>
    <ul>{moves.map(m=><li key={m.tradeId}><label className="phase-option">{m.canKeep&&<input type="checkbox" aria-label={`${t('phase.move')} #${m.sequence}`} checked={!keep.includes(m.tradeId)} onChange={e=>setKeep(k=>e.target.checked?k.filter(id=>id!==m.tradeId):[...k,m.tradeId])}/>}<TradeLine trade={m} currency={currency} zone={preview.zone} t={t}/>{!m.certain&&<em className="phase-tag warn">{t('phase.uncertain')}</em>}</label></li>)}</ul>
   </section>;})}
   {preview.moves.length>0&&<p className="phase-picker-hint">{t('phase.previewHint')}</p>}
   {preview.review>0&&<p className="info-note">{fill(t('phase.reviewAfter'),{count:preview.review})}</p>}
  </div>
  <div className="dialog-actions"><Button variant="secondary" disabled={busy} onClick={onCancel}>{t('app.cancel')}</Button><Button loading={busy} variant={danger?'danger':'primary'} onClick={()=>void confirm()}>{t('stages.confirm')}</Button></div>
 </Modal>;
}

/** The account's trades and the phase each one counts in; unclear ones first, to confirm. */
export function PhaseTrades({trades:all,stages,currency,zone,onMoved,choice,onChoice}:{trades:PhaseTrade[];stages:AccountStage[];currency:string;zone:string;onMoved:(text:string)=>void;choice:string|null;onChoice:(value:string)=>void}){
 // Trades outside the funded record are listed after the burn, not here.
 // Trades after the burn (or outside the record) are listed only in their own section (spec 0.2).
 const {t}=useLanguage(),phases=stages.filter(s=>s.stage!=='breached'),trades=all.filter(tr=>tr.status!=='excluded'&&phases.some(s=>s.id===tr.stageId)),review=trades.filter(tr=>tr.status==='review').length;
 const setChoice=onChoice,[moving,setMoving]=useState<{trade:PhaseTrade;to:string}|null>(null),[shown,setShown]=useState(10),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const filter=choice==='review'&&!review?'all':choice??(review?'review':'all');
 const list=trades.filter(tr=>filter==='all'||(filter==='review'?tr.status==='review':tr.stageId===filter));
 const name=(id:string|null)=>{const stage=stages.find(s=>s.id===id);return stage?phaseLabel(stage.stage,t):'—';};
 async function move(trade:PhaseTrade,stageId:string){
  setBusy(trade.id);setError('');
  try{await tradeAction(trade.id,{stageId});onMoved(fill(t('phase.moved'),{n:trade.sequence,phase:name(stageId)}));}
  catch(e){setError(phaseError(e,t));}finally{setBusy('');}
 }
 return <Panel className="phase-trades-panel" title={t('phase.trades')} description={t('phase.tradesHint')} actions={<select className="filter-control" aria-label={t('phase.filter')} value={filter} onChange={e=>{setChoice(e.target.value);setShown(10);}}>
   {review>0&&<option value="review">{fill(t('phase.filterReview'),{count:review})}</option>}<option value="all">{t('phase.filterAll')}</option>{phases.map(s=><option key={s.id} value={s.id}>{phaseLabel(s.stage,t)}</option>)}</select>}>
  <div className="phase-trades">
   <ErrorMessage error={error}/>
   {!list.length&&<Empty title={t('phase.trades')} description={t('phase.emptyFilter')}/>}
   <ul>{list.slice(0,shown).map(tr=><li key={tr.id}>
    <TradeLine trade={tr} currency={currency} zone={zone} t={t}/>
    <span className="phase-trade-actions">
     {tr.status==='review'&&!tr.closeKnown&&tr.at&&<small className="phase-tag">{t('phase.noClose')}</small>}{tr.status==='manual'&&<small className="phase-tag">{t('phase.manualTag')}</small>}
     {tr.status==='review'&&tr.stageId&&<Button variant="secondary" loading={busy===tr.id} onClick={()=>void move(tr,tr.stageId!)}>{fill(t('phase.confirmHere'),{phase:name(tr.stageId)})}</Button>}
     {phases.length>1&&<select className="filter-control" aria-label={fill(t('phase.moveTo'),{n:tr.sequence})} disabled={busy===tr.id} value={tr.stageId??''} onChange={e=>{const to=e.target.value;if(to&&to!==tr.stageId)setMoving({trade:tr,to});}}>{phases.map(s=><option key={s.id} value={s.id}>{phaseLabel(s.stage,t)}</option>)}</select>}
    </span></li>)}</ul>
   {list.length>shown&&<Button variant="ghost" onClick={()=>setShown(n=>n+20)}>{t('phase.showMore')}</Button>}
  </div>
  {moving&&<MoveConfirm trade={moving.trade} from={name(moving.trade.stageId)} to={name(moving.to)} currency={currency} zone={zone} onCancel={()=>setMoving(null)} onConfirm={async()=>{await tradeAction(moving.trade.id,{stageId:moving.to});setMoving(null);onMoved(fill(t('phase.moved'),{n:moving.trade.sequence,phase:name(moving.to)}));}}/>}
 </Panel>;
}
