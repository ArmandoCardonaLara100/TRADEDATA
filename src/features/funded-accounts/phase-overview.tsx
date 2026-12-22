'use client';
import {useState} from 'react';
import {ArrowRightLeft,CircleSlash,TriangleAlert,Undo2} from 'lucide-react';
import {Button,ErrorMessage,Field,Modal,Panel} from '@/components/ui';
import {api} from '@/lib/client';
import {formatDate,formatR,signedMoney} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/features/workspace/account-scope';
import {phaseError,phaseLabel,TradeLine} from './phase-change';
import type {PhaseTrade,getAccountStages} from '@/lib/server/repository';
import type {AccountStage,TradingAccount} from '@/types/trading';

type Data=Awaited<ReturnType<typeof getAccountStages>>;
type Translate=(key:MessageKey)=>string;
/** One trade action, sent to the server; the page reloads with the result. */
export const tradeAction=(tradeId:string,body:{stageId:string}|{excluded:boolean}|{accountId:string})=>api<{sequence?:number}>(`/api/trades/${tradeId}/phase`,{method:'PATCH',body:JSON.stringify(body)});

/** Pasada, Quemada, Fondeada or En curso: what each recorded stage became. */
function statusOf(stage:AccountStage,next:AccountStage|undefined):'active'|'passed'|'burned'|'funded'{
 if(next?.stage==='breached')return 'burned';
 if(stage.stage==='funded')return 'funded';
 return stage.endedAt===null?'active':'passed';
}
/** Spec C9: every phase with its dates (in the user's zone), status, P&L, realized R and trades. Clicking one lists its trades. */
export function PhaseTimeline({data,zone,currency,selected,onSelect}:{data:Data;zone:string;currency:string;selected:string|null;onSelect:(stageId:string)=>void}){
 const {t}=useLanguage(),stages=[...data.stages].sort((a,b)=>a.stageOrder-b.stageOrder);
 const when=(v:string|null|undefined)=>v?formatDate(v,{timeZone:zone,withTime:true}):t('phase.now');
 // After the burn there is no phase: its trades are listed apart (spec 0.2).
 return <ol className="phase-timeline" aria-label={t('phase.timeline')}>{stages.filter(s=>s.stage!=='breached').map(stage=>{
  const ledger=data.ledgers.find(l=>l.stageId===stage.id),after=stage.stage==='breached',status=statusOf(stage,stages.find(s=>s.stageOrder===stage.stageOrder+1));
  const net=ledger?.net??0,count=after?data.trades.filter(tr=>tr.stageId===stage.id).length:ledger?.operations??0;
  return <li key={stage.id} className={`${after?'after-burn':`is-${status}`}${selected===stage.id?' selected':''}`}>
   <button type="button" onClick={()=>onSelect(stage.id)} aria-pressed={selected===stage.id}>
    <span className="phase-timeline-head"><strong>{after?fill(t('phase.afterBurnCount'),{count}):phaseLabel(stage.stage,t)}</strong>{!after&&<em className={`phase-status ${status}`}>{t(`phase.status.${status}` as MessageKey)}</em>}</span>
    <span className="phase-timeline-dates">{when(stage.startsAt??null)} → {after?t('phase.now'):when(stage.endsAt??null)}</span>
    {!after&&<span className="phase-timeline-figures"><b className={net>0?'positive':net<0?'negative':''}>{signedMoney(net,currency)}</b><span>{ledger?.totalR===null||ledger?.totalR===undefined?'—':formatR(ledger.totalR)}</span><span>{fill(t('phase.segmentTrades'),{count})}</span></span>}
    {after&&<span className="phase-timeline-figures"><span>{t('phase.afterBurnShort')}</span></span>}
   </button></li>;})}</ol>;
}

/** Ask before one trade changes phase (spec C7): the trade, where it is and where it goes. */
export function MoveConfirm({trade,from,to,currency,zone,onConfirm,onCancel}:{trade:PhaseTrade;from:string;to:string;currency:string;zone:string;onConfirm:()=>Promise<void>;onCancel:()=>void}){
 const {t}=useLanguage(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <Modal open onOpenChange={open=>{if(!open&&!busy)onCancel();}} title={t('phase.previewTitle')} description={t('phase.previewHintOne')}>
  <div className="phase-preview"><ErrorMessage error={error}/><section><h3>{fill(t('phase.previewMoves'),{count:1,from,to})}</h3><ul><li><span className="phase-option"><TradeLine trade={trade} currency={currency} zone={zone} t={t}/></span></li></ul></section></div>
  <div className="dialog-actions"><Button variant="secondary" disabled={busy} onClick={onCancel}>{t('app.cancel')}</Button><Button loading={busy} onClick={async()=>{setBusy(true);setError('');try{await onConfirm();}catch(e){setError(phaseError(e,t));setBusy(false);}}}>{t('stages.confirm')}</Button></div>
 </Modal>;
}

/** Spec C10: trades from a boundary day (and boundaries read without a time zone) until the user confirms each one. */
export function PhaseReviewCard({data,zone,currency,onDone,onCorrect}:{data:Data;zone:string;currency:string;onDone:(text:string)=>void;onCorrect:()=>void}){
 const {t}=useLanguage(),[busy,setBusy]=useState(''),[error,setError]=useState(''),[moving,setMoving]=useState<{trade:PhaseTrade;to:string}|null>(null);
 const name=(id:string|null)=>{const s=data.stages.find(x=>x.id===id);return s?phaseLabel(s.stage,t):'—';};
 const trades=data.trades.filter(tr=>tr.status!=='excluded'&&(tr.status==='review'||tr.review==='boundary_day'));
 const zones=data.stages.filter(s=>s.needsZoneReview);
 if(!trades.length&&!zones.length)return null;
 async function keep(tr:PhaseTrade){setBusy(tr.id);setError('');try{await tradeAction(tr.id,{stageId:tr.stageId!});onDone(fill(t('phase.kept'),{n:tr.sequence,phase:name(tr.stageId)}));}catch(e){setError(phaseError(e,t));}finally{setBusy('');}}
 async function confirmZone(stage:AccountStage){setBusy(stage.id);setError('');try{await api(`/api/stages/${stage.id}/confirm`,{method:'POST'});onDone(t('phase.zoneConfirmed'));}catch(e){setError(phaseError(e,t));}finally{setBusy('');}}
 return <section className="phase-review-card" aria-labelledby="phase-review-title">
  <div className="phase-review-head"><TriangleAlert size={18}/><div><h2 id="phase-review-title">{t('phase.reviewTitle')}</h2><p>{t('phase.reviewText')}</p></div></div>
  <ErrorMessage error={error}/>
  {zones.map(s=><div key={s.id} className="phase-review-row"><span className="phase-review-zone">{fill(t('phase.zoneReview'),{phase:phaseLabel(s.stage,t),date:formatDate(s.startsAt??s.startedAt,{timeZone:'UTC',withTime:true})})}</span>
   <span className="phase-trade-actions"><Button variant="secondary" loading={busy===s.id} onClick={()=>void confirmZone(s)}>{t('phase.zoneOk')}</Button>{s.endedAt===null&&<Button variant="ghost" onClick={onCorrect}>{t('phase.zoneFix')}</Button>}</span></div>)}
  <ul>{trades.map(tr=>{const proposal=!tr.proposedCertain?t('phase.noProposal'):tr.proposedId&&tr.proposedId!==tr.stageId?fill(t('phase.proposed'),{phase:name(tr.proposedId)}):fill(t('phase.proposedSame'),{phase:name(tr.stageId)});
   return <li key={tr.id} className="phase-review-row"><TradeLine trade={tr} currency={currency} zone={zone} t={t}/>
    <span className="phase-review-assign"><span>{fill(t('phase.current'),{phase:name(tr.stageId)})}</span><span>{proposal}</span></span>
    <span className="phase-trade-actions">{tr.stageId&&<Button variant="secondary" loading={busy===tr.id} onClick={()=>void keep(tr)}>{fill(t('phase.keepIn'),{phase:name(tr.stageId)})}</Button>}
     {tr.proposedCertain&&tr.proposedId&&tr.proposedId!==tr.stageId&&<Button onClick={()=>setMoving({trade:tr,to:tr.proposedId!})}>{fill(t('phase.moveToPhase'),{phase:name(tr.proposedId)})}</Button>}</span></li>;})}</ul>
  {moving&&<MoveConfirm trade={moving.trade} from={name(moving.trade.stageId)} to={name(moving.to)} currency={currency} zone={zone} onCancel={()=>setMoving(null)}
   onConfirm={async()=>{await tradeAction(moving.trade.id,{stageId:moving.to});setMoving(null);onDone(fill(t('phase.moved'),{n:moving.trade.sequence,phase:name(moving.to)}));}}/>}
 </section>;
}

/** Spec C8: trades after the burn count in no phase. Each can move to another account or leave this account's record (it stays in the journal). */
export function AfterBurnPanel({data,accounts,zone,currency,onDone}:{data:Data;accounts:TradingAccount[];zone:string;currency:string;onDone:(text:string)=>void}){
 const {t}=useLanguage(),burned=data.stages.find(s=>s.stage==='breached');
 const after=data.trades.filter(tr=>burned&&tr.stageId===burned.id),outside=data.trades.filter(tr=>tr.status==='excluded');
 const others=accounts.filter(a=>a.id!==data.account.id);
 const [dialog,setDialog]=useState<{kind:'move'|'remove';trade:PhaseTrade}|null>(null),[target,setTarget]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
 if(!burned&&!outside.length)return null;
 async function run(trade:PhaseTrade,body:{excluded:boolean}|{accountId:string},text:(r:{sequence?:number})=>string){
  setBusy(trade.id);setError('');try{const r=await tradeAction(trade.id,body);setDialog(null);onDone(text(r));}catch(e){setError(phaseError(e,t));}finally{setBusy('');}
 }
 const open=(kind:'move'|'remove',trade:PhaseTrade)=>{setTarget(others[0]?.id??'');setError('');setDialog({kind,trade});};
 return <Panel className="after-burn-panel" title={fill(t('phase.afterBurnCount'),{count:after.length})} description={t('phase.afterBurnText')}>
  <div className="phase-trades">
   <ErrorMessage error={dialog?'':error}/>
   {!after.length&&<p className="phase-picker-hint">{t('phase.afterBurnNone')}</p>}
   <ul>{after.map(tr=><li key={tr.id}><TradeLine trade={tr} currency={currency} zone={zone} t={t}/>
    <span className="phase-trade-actions"><Button variant="secondary" disabled={!others.length} title={others.length?undefined:t('phase.noOtherAccount')} onClick={()=>open('move',tr)}><ArrowRightLeft size={14}/>{t('phase.moveAccount')}</Button>
     <Button variant="ghost" onClick={()=>open('remove',tr)}><CircleSlash size={14}/>{t('phase.removeRecord')}</Button></span></li>)}</ul>
   {outside.length>0&&<><h3 className="after-burn-sub">{fill(t('phase.excludedCount'),{count:outside.length})}</h3>
    <ul>{outside.map(tr=><li key={tr.id}><TradeLine trade={tr} currency={currency} zone={zone} t={t}/>
     <span className="phase-trade-actions"><Button variant="ghost" loading={busy===tr.id} onClick={()=>void run(tr,{excluded:false},()=>fill(t('phase.included'),{n:tr.sequence}))}><Undo2 size={14}/>{t('phase.include')}</Button></span></li>)}</ul></>}
  </div>
  {dialog&&<Modal open onOpenChange={v=>{if(!v&&!busy)setDialog(null);}} title={fill(t(dialog.kind==='move'?'phase.moveAccountTitle':'phase.removeTitle'),{n:dialog.trade.sequence})} description={t(dialog.kind==='move'?'phase.moveAccountText':'phase.removeText')}>
   <div className="phase-preview"><ErrorMessage error={error}/><ul><li><span className="phase-option"><TradeLine trade={dialog.trade} currency={currency} zone={zone} t={t}/></span></li></ul>
    {dialog.kind==='move'&&<Field label={t('phase.targetAccount')}><select className="filter-control" value={target} onChange={e=>setTarget(e.target.value)}>{others.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}</div>
   <div className="dialog-actions"><Button variant="secondary" disabled={Boolean(busy)} onClick={()=>setDialog(null)}>{t('app.cancel')}</Button>
    <Button loading={busy===dialog.trade.id} disabled={dialog.kind==='move'&&!target} onClick={()=>void(dialog.kind==='move'
     ?run(dialog.trade,{accountId:target},r=>fill(t('phase.movedAccount'),{n:dialog.trade.sequence,account:others.find(a=>a.id===target)?.name??'',m:r.sequence??''}))
     :run(dialog.trade,{excluded:true},()=>fill(t('phase.removed'),{n:dialog.trade.sequence})))}>{t('stages.confirm')}</Button></div>
  </Modal>}
 </Panel>;
}
