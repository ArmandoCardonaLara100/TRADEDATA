'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {Bell as BellIcon,X} from 'lucide-react';
import {Button,ErrorMessage} from '@/components/ui';
import {api,message} from '@/lib/client';
import {money} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/features/workspace/account-scope';
import type {AppNotification} from '@/types/trading';

type Tab='all'|'friends'|'reminders'|'community'|'platform';
type Translate=(key:MessageKey)=>string;
export const NOTIFICATIONS_CHANGED='tradedata:notifications-changed';

/** Text, initials and action for a notification; built at render time so it follows the language. */
export function describe(n:AppNotification,t:Translate){
 const p=n.payload as Record<string,string|number|undefined>,str=(v:unknown)=>String(v??'');
 const name=str(p.name||p.username);
 switch(n.type){
  case 'reminder':
   if(p.kind==='journal')return {icon:'D',text:fill(t('notify.journal'),{count:str(p.count)}),action:t('notify.journalAction')};
   if(p.kind==='weekly_recap')return {icon:'R',text:fill(t('notify.weekly'),{ideas:str(p.ideas),net:money(Number(p.net||0))}),action:t('notify.weeklyAction')};
   return {icon:'P',text:t('notify.premarket'),action:t('notify.premarketAction')};
  case 'news_alert':return {icon:'!',text:fill(t('notify.news'),{event:str(p.event),currency:str(p.currency)}),action:t('notify.newsAction'),tone:'warning'};
  case 'risk_alert':return {icon:'%',text:fill(t(p.limit==='daily'?'notify.riskDaily':'notify.riskMax'),{account:str(p.accountName),pct:str(p.usedPct),room:money(Number(p.room||0))}),action:t('notify.riskAction'),tone:'danger'};
  case 'friend_request':
   if(p.kind==='accepted')return {icon:initials(name),text:fill(t('notify.friendAccepted'),{name}),action:t('notify.friendAcceptedAction')};
   if(p.kind==='access_request')return {icon:initials(name),text:fill(t('notify.accessRequest'),{name,what:modulesText(p.modules,t)}),action:t('notify.accessRequestAction')};
   if(p.kind==='access_granted')return {icon:initials(name),text:fill(t('notify.accessGranted'),{name,what:modulesText(p.modules,t)}),action:t('friendView.open')};
   if(p.kind==='access_declined')return {icon:initials(name),text:fill(t('notify.accessDeclined'),{name}),action:t('friendView.open')};
   return {icon:initials(name),text:fill(t('notify.friendRequest'),{name}),action:'',request:str(p.friendshipId)};
  case 'friend_activity':
   if(p.kind==='accepted')return {icon:initials(name),text:fill(t('notify.friendAccepted'),{name}),action:t('notify.friendAcceptedAction')};
   if(p.kind==='comment')return {icon:initials(name),text:fill(t('notify.friendComment'),{name,text:str(p.text).slice(0,120)}),action:t('notify.friendAction')};
   if(p.kind==='like')return {icon:initials(name),text:fill(t('notify.friendLike'),{name}),action:t('notify.friendAction')};
   return {icon:initials(name),text:fill(t('notify.friendShared'),{name,what:t(`notify.what.${p.what==='trade'?'trade':p.what==='recap'?'recap':'premarket'}` as MessageKey)}),action:t('notify.friendAction')};
  case 'community':{
   const what=t(`notify.what.${['post','thread','comment','card'].includes(str(p.what))?str(p.what):'post'}` as MessageKey);
   if(p.kind==='content_hidden')return {icon:'!',text:p.auto?fill(t('notify.communityHiddenAuto'),{what}):fill(t('notify.communityHidden'),{what,reason:str(p.reason)}),action:t('notify.communityRulesAction'),tone:'warning'};
   if(p.kind==='community_useful')return {icon:initials(name),text:fill(t('notify.communityUseful'),{name,title:str(p.title)}),action:t('notify.communityAction')};
   if(p.kind==='community_reply')return {icon:initials(name),text:fill(t('notify.communityReply'),{name,text:str(p.text).slice(0,120)}),action:t('notify.communityAction')};
   return {icon:initials(name),text:fill(t('notify.communityComment'),{name,title:str(p.title),text:str(p.text).slice(0,120)}),action:t('notify.communityAction')};
  }
  default:
   if(p.kind==='report_ready')return {icon:'PDF',text:fill(t('report.notifyReady'),{pages:str(p.pages)}),action:t('report.notifyAction')};
   return {icon:'T',text:str(p.title)||t('notify.platform'),action:t('notify.open')};
 }
}
const modulesText=(modules:unknown,t:Translate)=>(Array.isArray(modules)?modules:[]).filter(m=>typeof m==='string'&&/^[a-z_]+$/.test(m)).map(m=>t(`friendView.module.${m}` as MessageKey)).join(', ');
const initials=(name:string)=>name.split(/[\s._-]+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()||'?';
export function timeAgo(iso:string,t:Translate){
 const minutes=Math.max(0,Math.round((Date.now()-new Date(iso).getTime())/60000));
 if(minutes<1)return t('notify.ago.now');if(minutes<60)return fill(t('notify.ago.min'),{value:minutes});
 const hours=Math.round(minutes/60);return hours<48?fill(t('notify.ago.hour'),{value:hours}):fill(t('notify.ago.day'),{value:Math.round(hours/24)});
}

export function NotificationBell(){
 const {t}=useLanguage(),[open,setOpen]=useState(false),[tab,setTab]=useState<Tab>('all'),[items,setItems]=useState<AppNotification[]>([]),[unread,setUnread]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState('');
 const root=useRef<HTMLDivElement>(null);
 const count=useCallback(async()=>{try{setUnread((await api<{unread:number}>('/api/notifications/count')).unread);}catch{/* The badge can wait. */}},[]);
 const load=useCallback(async(which:Tab)=>{setError('');try{const r=await api<{items:AppNotification[];unread:number}>(`/api/notifications?tab=${which}&limit=30`);setItems(r.items);setUnread(r.unread);}catch(e){setError(message(e));}},[]);
 useEffect(()=>{void count();const timer=setInterval(()=>void count(),60000);const focus=()=>void count();window.addEventListener('focus',focus);window.addEventListener(NOTIFICATIONS_CHANGED,focus);
  return ()=>{clearInterval(timer);window.removeEventListener('focus',focus);window.removeEventListener(NOTIFICATIONS_CHANGED,focus);};},[count]);
 useEffect(()=>{if(open)void load(tab);},[open,tab,load]);
 useEffect(()=>{if(!open)return;const close=(e:PointerEvent)=>{if(root.current&&!root.current.contains(e.target as Node))setOpen(false);};const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',key);return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key);};},[open]);
 async function markAll(){try{await api('/api/notifications/read',{method:'POST',body:JSON.stringify({})});setItems(c=>c.map(n=>({...n,readAt:n.readAt||new Date().toISOString()})));setUnread(0);}catch(e){setError(message(e));}}
 async function markOne(n:AppNotification){if(n.readAt)return;setItems(c=>c.map(x=>x.id===n.id?{...x,readAt:new Date().toISOString()}:x));setUnread(u=>Math.max(0,u-1));api('/api/notifications/read',{method:'POST',body:JSON.stringify({ids:[n.id]})}).catch(()=>{});}
 async function dismiss(n:AppNotification){setItems(c=>c.filter(x=>x.id!==n.id));if(!n.readAt)setUnread(u=>Math.max(0,u-1));api(`/api/notifications/${n.id}`,{method:'DELETE'}).catch(()=>{});}
 async function respond(n:AppNotification,friendshipId:string,accept:boolean){
  setBusy(n.id);setError('');
  try{await api(`/api/friends/${friendshipId}`,{method:'PATCH',body:JSON.stringify({action:accept?'accept':'decline'})});await markOne(n);await load(tab);window.dispatchEvent(new Event('tradedata:friends-changed'));}
  catch(e){setError(message(e));}finally{setBusy('');}
 }
 return <div className="bell" ref={root}>
  <button type="button" className="icon-button bell-button" aria-label={unread?`${t('notify.bell')} · ${fill(t('notify.unread'),{count:unread})}`:t('notify.bell')} aria-expanded={open} onClick={()=>setOpen(o=>!o)}>
   <BellIcon size={18}/>{unread>0&&<span className="bell-badge">{unread>99?'99+':unread}</span>}</button>
  {open&&<div className="bell-popover" role="dialog" aria-label={t('notify.bell')}>
   <div className="bell-head"><strong>{t('notify.bell')}</strong>{unread>0&&<small>· {fill(t('notify.unread'),{count:unread})}</small>}{unread>0&&<button type="button" className="text-link" onClick={()=>void markAll()}>{t('notify.markAll')}</button>}</div>
   <div className="bell-tabs" role="tablist">{(['all','friends','reminders','community','platform'] as Tab[]).map(v=><button key={v} type="button" role="tab" aria-selected={tab===v} className={tab===v?'selected':''} onClick={()=>setTab(v)}>{t(`notify.tab.${v}` as MessageKey)}</button>)}</div>
   <ErrorMessage error={error}/>
   <ul className="bell-list">{!items.length&&<li className="bell-empty">{t('notify.empty')}</li>}{items.map(n=>{const d=describe(n,t);return <li key={n.id} className={n.readAt?'':'unread'}>
    <span className={`bell-icon ${d.tone||''}`}>{d.icon}</span>
    <div><p>{d.text}</p><small>{timeAgo(n.createdAt,t)}</small>
     {d.request?<div className="bell-actions"><Button variant="secondary" disabled={busy===n.id} onClick={()=>void respond(n,d.request!,true)}>{t('notify.accept')}</Button><Button variant="ghost" disabled={busy===n.id} onClick={()=>void respond(n,d.request!,false)}>{t('notify.decline')}</Button></div>
      :n.link&&d.action&&(n.link.startsWith('/api/')?<a className="text-link" href={n.link} onClick={()=>{void markOne(n);setOpen(false);}}>{d.action}</a>:<Link className="text-link" href={n.link} onClick={()=>{void markOne(n);setOpen(false);}}>{d.action}</Link>)}</div>
    <button type="button" className="icon-button bell-dismiss" aria-label={t('notify.delete')} onClick={()=>void dismiss(n)}><X size={13}/></button>
   </li>;})}</ul>
  </div>}
 </div>;
}
