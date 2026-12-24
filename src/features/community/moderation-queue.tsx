'use client';
import {useCallback,useEffect,useState} from 'react';
import {PageHeading,Panel,Button,ErrorMessage,Empty} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {formatDate} from '@/lib/format';

type Name={id:string;name:string;username:string|null};
type Action={action:string;reason:string;at:string;previous:string|null;new:string|null;by:Name|null};
type History={warnings:number;hidden:number;suspensions:number;suspended:boolean;suspendedUntil:string|null};
type Item={id?:string;targetType:'profile'|'card'|'post'|'comment'|'community_post'|'community_comment';targetId:string;targetUser:string;target:Name;reporter?:Name;reason?:string;details?:string|null;createdAt:string;reports?:number;reasons?:string[];history?:History;actions?:Action[];content:Record<string,unknown>|null};
type Queue={reports:Item[];pending:Item[];suspended:{user:string;name:Name;since:string;until?:string|null;reason:string}[]};

/** Admin moderation queue (spec 4.1.5): reports with their content, filtered content waiting, suspended users. Every action needs a reason and is audited. */
export function ModerationQueue(){
 const {t}=useLanguage(),[q,setQ]=useState<Queue|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const load=useCallback(()=>api<Queue>('/api/admin/moderation').then(setQ).catch(e=>setError(message(e))),[]);
 useEffect(()=>{void load();},[load]);
 async function act(action:string,item:{targetType:string;targetId:string;reportId?:string;days?:1|7|null},reason:string){setError('');setNotice('');
  try{await api('/api/admin/moderation',{method:'POST',body:JSON.stringify({action,targetType:item.targetType,targetId:item.targetId,reason,reportId:item.reportId,days:item.days})});setNotice(t('cm.mod.done'));await load();}catch(e){setError(message(e));}}
 return <>
  <PageHeading eyebrow="ADMIN" title={t('cm.mod.title')}/>
  <ErrorMessage error={error}/>{notice&&<p className="info-note" role="status">{notice}</p>}
  <Panel title={t('cm.mod.reports')}>{!q?<p className="table-status">{t('common.loading')}</p>:!q.reports.length?<Empty title={t('cm.mod.empty')} description=""/>:<div className="mod-list">{q.reports.map(r=><ModItem key={r.id} item={r} onAct={act}/>)}</div>}</Panel>
  <Panel title={t('cm.mod.pending')}>{!q?null:!q.pending.length?<Empty title={t('cm.mod.empty')} description=""/>:<div className="mod-list">{q.pending.map(r=><ModItem key={`${r.targetType}-${r.targetId}`} item={r} onAct={act} pending/>)}</div>}</Panel>
  <Panel title={t('cm.mod.suspended')}>{!q?null:!q.suspended.length?<Empty title={t('cm.mod.empty')} description=""/>:<div className="mod-list">{q.suspended.map(s=><ModItem key={s.user} item={{targetType:'profile',targetId:s.user,targetUser:s.user,target:s.name,createdAt:s.since,content:{state:'suspended',reason:s.reason,until:s.until??null}}} onAct={act} suspended/>)}</div>}</Panel>
 </>;
}

function ModItem({item,onAct,pending=false,suspended=false}:{item:Item;onAct:(action:string,item:{targetType:string;targetId:string;reportId?:string;days?:1|7|null},reason:string)=>Promise<void>;pending?:boolean;suspended?:boolean}){
 const {t}=useLanguage(),[reason,setReason]=useState(''),[busy,setBusy]=useState(''),c=item.content??{};
 const run=async(action:string,target:string=item.targetType,id=item.targetId,days?:1|7|null,key=action)=>{setBusy(key);await onAct(action,{targetType:target,targetId:id,reportId:item.id,days},reason);setBusy('');};
 const text=String(c.note??c.text??c.name??c.reason??'');
 const canHide=item.targetType!=='profile';
 return <article className="mod-item">
  <header><strong>{item.target.name}</strong>{item.target.username&&<span className="muted"> @{item.target.username}</span>}<span className="tag">{item.targetType.startsWith('community_')?t(`ch.mod.type.${item.targetType}` as MessageKey):item.targetType}</span>{c.state!==undefined&&<span className="tag">{String(c.state)}</span>}<small className="muted">{formatDate(item.createdAt)}</small></header>
  {item.reporter&&<p className="muted small">{fill(t('cm.mod.reportedBy'),{name:item.reporter.name,reason:t(`cm.reason.${item.reason}` as MessageKey)})}{item.reports&&item.reports>1?` · ${fill(t('cm.mod.count'),{count:item.reports})}`:''}</p>}
  {item.reports!==undefined&&item.reports>1&&<p className="small"><strong>{fill(t('ch.mod.reporters'),{n:item.reports})}</strong>{item.reasons?.length?` · ${fill(t('ch.mod.reasons'),{reasons:item.reasons.map(r=>t(`cm.reason.${r}` as MessageKey)).join(', ')})}`:''}</p>}
  {item.history&&<p className="muted small">{fill(t('ch.mod.history'),{warnings:item.history.warnings,hidden:item.history.hidden,suspensions:item.history.suspensions})}</p>}
  {item.details&&<p className="mod-details">“{item.details}”</p>}
  {suspended&&<p className="muted small">{c.until?fill(t('ch.mod.until'),{date:formatDate(String(c.until),{withTime:true})}):t('ch.mod.permanentLabel')}</p>}
  {text&&<blockquote className="mod-content">{text}</blockquote>}
  {c.title?<p><strong>{String(c.title)}</strong></p>:null}
  {item.actions&&item.actions.length>0&&<details className="mod-history"><summary>{t('ch.mod.previous')}</summary><ul>{item.actions.map((a,i)=><li key={i} className="small">{formatDate(a.at,{withTime:true})} · {a.action} · {a.previous??'—'} → {a.new??'—'} · {a.by?.name??t('ch.mod.auto')} · “{a.reason}”</li>)}</ul></details>}
  {c.symbol!==undefined&&<p className="muted small">{[c.symbol,c.direction,c.visibility].filter(v=>v!==undefined&&v!==null&&v!=='').map(String).join(' · ')}</p>}
  <label className="field"><span>{t('cm.mod.reason')}</span><input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
  <div className="mod-actions">
   {pending&&<Button variant="secondary" loading={busy==='approve'} disabled={reason.trim().length<3} onClick={()=>void run('approve')}>{t('cm.mod.approve')}</Button>}
   {canHide&&!suspended&&c.state!=='hidden'&&<Button variant="secondary" loading={busy==='hide'} disabled={reason.trim().length<3} onClick={()=>void run('hide')}>{t('cm.mod.hide')}</Button>}
   {canHide&&c.state==='hidden'&&<Button variant="secondary" loading={busy==='restore'} disabled={reason.trim().length<3} onClick={()=>void run('restore')}>{t('cm.mod.restore')}</Button>}
   {!suspended&&<Button variant="secondary" loading={busy==='warn'} disabled={reason.trim().length<3} onClick={()=>void run('warn','user',item.targetUser)}>{t('cm.mod.warn')}</Button>}
   {suspended?<Button variant="secondary" loading={busy==='unsuspend'} disabled={reason.trim().length<3} onClick={()=>void run('unsuspend','user',item.targetUser)}>{t('cm.mod.unsuspend')}</Button>
    :<>{([[1,'ch.mod.days1'],[7,'ch.mod.days7'],[null,'ch.mod.permanent']] as [1|7|null,MessageKey][]).map(([days,label])=><Button key={label} variant="danger" loading={busy===label} disabled={reason.trim().length<3} onClick={()=>void run('suspend','user',item.targetUser,days,label)}>{t(label)}</Button>)}</>}
   {item.id&&<Button variant="ghost" loading={busy==='dismiss'} disabled={reason.trim().length<3} onClick={()=>void run('dismiss')}>{t('cm.mod.dismiss')}</Button>}
  </div>
 </article>;
}
