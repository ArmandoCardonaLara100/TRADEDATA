'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useCallback,useEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {ChevronDown,ChevronsLeft,ChevronsRight,LoaderCircle,LogOut,X} from 'lucide-react';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {useWorkspace} from '@/features/workspace/context';
import {useGuide,NO_NAV} from '@/features/guide/guide';
import {fill} from '@/features/workspace/account-scope';
import {OVERVIEW,isActive,locate,sectionsFor,type NavItem,type NavSection,type NavSectionId} from '@/lib/navigation';
import {navTarget,TOUR_REVEAL} from '@/lib/full-tour';
import {Brand} from './app-shell';

/** Below 1280 px the menu is the icon rail; below 768 px it is the phone drawer (see shell.css). */
export const RAIL_QUERY='(max-width: 1279px)',PHONE_QUERY='(max-width: 767px)';
export function useMedia(query:string){
 return useSyncExternalStore(cb=>{const m=window.matchMedia(query);m.addEventListener('change',cb);return ()=>m.removeEventListener('change',cb);},()=>window.matchMedia(query).matches,()=>false);
}
const DAY=86_400_000;
/** Descriptions: the user's choice, otherwise on during the first 14 days of the account. */
export function descriptionsOn(choice:boolean|null|undefined,createdAt:string|null|undefined,now=Date.now()){
 if(typeof choice==='boolean')return choice;
 const created=createdAt?Date.parse(createdAt):NaN;
 return Number.isFinite(created)&&now-created<14*DAY;
}
/** The section of the page being shown always stays open; the others keep the user's choice. */
export const sectionOpen=(id:NavSectionId,closed:readonly string[],active:NavSectionId|null,forced:readonly string[]=[])=>id===active||forced.includes(id)||!closed.includes(id);

export interface ShellUser{name:string;email:string;createdAt?:string|null}

/**
 * The menu. `desktop`: the sidebar (or the 72 px icon rail, by choice or below 1280 px).
 * `drawer`: the phone menu, always with descriptions. Both read lib/navigation.
 */
export function Sidebar({mode,user,admin,beta=false,rail=false,onToggleRail,onClose,onLogout,logoutBusy,top}:{mode:'desktop'|'drawer';user:ShellUser;admin:boolean;beta?:boolean;rail?:boolean;onToggleRail?:()=>void;onClose?:()=>void;onLogout:()=>void;logoutBusy:boolean;top?:ReactNode}){
 const pathname=usePathname(),{t}=useLanguage(),{pendingFriends}=useWorkspace(),g=useGuide();
 const nav=g?.guide.nav??NO_NAV,drawer=mode==='drawer';
 const narrow=useMedia(RAIL_QUERY),iconRail=!drawer&&(rail||narrow);
 const describe=drawer||descriptionsOn(nav.descriptions,user.createdAt);
 const sections=sectionsFor(admin,beta),here=locate(pathname,admin,beta),activeSection=here?.section?.id??null;
 // Sections a tour step opened (not saved).
 const [forced,setForced]=useState<string[]>([]);
 useEffect(()=>{const reveal=(e:Event)=>{const ids=(e as CustomEvent<{targets:string[]}>).detail.targets;
  const open=sections.filter(s=>s.items.some(i=>i.href&&ids.includes(navTarget(i.href)))).map(s=>s.id);if(open.length)setForced(f=>[...new Set([...f,...open])]);};
  window.addEventListener(TOUR_REVEAL,reveal);return ()=>window.removeEventListener(TOUR_REVEAL,reveal);},[sections]);
 const toggleSection=(id:NavSectionId)=>{if(!g||id===activeSection)return;const closed=nav.closed.includes(id)?nav.closed.filter(x=>x!==id):[...nav.closed,id];setForced(f=>f.filter(x=>x!==id));g.update({nav:{closed}});};

 // Icon rail: name and description beside the icon, on hover and on keyboard focus (fixed, so the rail never clips it).
 const [tip,setTip]=useState<{id:string;title:string;text:string;top:number;left:number}|null>(null);
 const showTip=(item:NavItem,el:HTMLElement)=>{if(!iconRail)return;const r=el.getBoundingClientRect();
  setTip({id:item.id,title:`${t(item.label)}${item.soon?` · ${t('menu.soon')}`:''}`,text:t(item.description),top:r.top+r.height/2,left:(el.closest('.app-sidebar')?.getBoundingClientRect().right??r.right)+10});};
 const hideTip=()=>setTip(null);
 useEffect(()=>{if(!iconRail)setTip(null);},[iconRail]);
 useEffect(()=>{if(!tip)return;const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setTip(null);};window.addEventListener('keydown',esc);window.addEventListener('scroll',hideTip,true);return ()=>{window.removeEventListener('keydown',esc);window.removeEventListener('scroll',hideTip,true);};},[tip]);

 const entry=(item:NavItem)=>{
  const Icon=item.icon,active=isActive(item,pathname==='/session'?'/sessions':pathname),label=t(item.label),friends=item.badge==='friends'&&pendingFriends>0;
  const tipProps={onMouseEnter:(e:React.MouseEvent<HTMLElement>)=>showTip(item,e.currentTarget),onMouseLeave:hideTip,onFocus:(e:React.FocusEvent<HTMLElement>)=>showTip(item,e.currentTarget),onBlur:hideTip,'aria-describedby':tip?.id===item.id?'nav-tip':undefined};
  const body=<><span className="nav-icon"><Icon size={19} aria-hidden="true"/>{friends&&<span className="nav-dot" aria-hidden="true"/>}</span>
   <span className="nav-text"><span className="nav-label"><span className="nav-name">{label}</span>
    {item.soon&&<span className="nav-soon" title={t('menu.soonLabel')}>{t('menu.soon')}</span>}
    {friends&&<span className="nav-count" aria-label={fill(t('menu.pendingFriends'),{count:pendingFriends})}>{pendingFriends}</span>}</span>
    {describe&&<span className="nav-desc">{t(item.description)}</span>}</span></>;
  if(item.action==='help')return <button type="button" className="nav-item" data-tour={drawer?'help-button':undefined} onClick={()=>{onClose?.();g?.openHelp();}} {...tipProps}>{body}</button>;
  return <Link href={item.href!} data-tour={navTarget(item.href!)} className={`nav-item${active?' active':''}`} aria-current={active?'page':undefined} onClick={()=>{hideTip();onClose?.();}} {...tipProps}>{body}</Link>;
 };
 const section=(s:NavSection)=>{const open=sectionOpen(s.id,nav.closed,activeSection,forced),locked=s.id===activeSection,list=`nav-${mode}-${s.id}`;
  return <div key={s.id} className={`nav-section${open?'':' closed'}${s.id==='account'?' nav-account':''}`}>
   <button type="button" className="nav-section-head" aria-expanded={open} aria-controls={list} onClick={()=>toggleSection(s.id)} title={locked?t('menu.sectionActive'):undefined} aria-disabled={locked||undefined}>
    <span>{t(s.label)}</span><ChevronDown size={14} aria-hidden="true"/><span className="sr-only">{fill(t('menu.sectionToggle'),{section:t(s.label)})}</span></button>
   <ul id={list} className="nav-list">{s.items.map(i=><li key={i.id}>{entry(i)}</li>)}</ul></div>;};
 const main=sections.filter(s=>s.id!=='account'),account=sections.find(s=>s.id==='account')!;
 const initials=user.name.split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()||'TD';

 return <>
  <div className="nav-head">
   <Link className="brand-home" href="/" aria-label={t('app.home')} onClick={onClose}><Brand/></Link>
   {drawer?<button type="button" className="nav-head-button" aria-label={t('menu.close')} onClick={onClose}><X size={18}/></button>
    :<button type="button" className="nav-head-button nav-rail-toggle" aria-label={t(rail?'menu.expand':'menu.collapse')} title={t(rail?'menu.expand':'menu.collapse')} aria-pressed={rail} onClick={onToggleRail}>{rail?<ChevronsRight size={17}/>:<ChevronsLeft size={17}/>}</button>}
  </div>
  {top}
  <nav className="nav-scroll" aria-label={t('common.mainNavigation')}>
   <ul className="nav-list nav-overview"><li>{entry(OVERVIEW)}</li></ul>
   {main.map(section)}
   {section(account)}
  </nav>
  {!drawer&&<label className="nav-switch"><span>{t('menu.showDescriptions')}</span><input type="checkbox" role="switch" checked={describe} onChange={e=>g?.update({nav:{descriptions:e.target.checked}})}/><i aria-hidden="true"/></label>}
  <div className="nav-profile">
   <span className="avatar" aria-hidden="true">{initials}</span>
   <div className="nav-profile-text"><strong>{user.name}</strong><span>{t('app.personal')}</span></div>
   <button type="button" className="nav-head-button nav-logout" aria-label={t('app.logout')} title={t('app.logout')} aria-busy={logoutBusy} disabled={logoutBusy} onClick={onLogout}>{logoutBusy?<LoaderCircle size={16} className="spin"/>:<LogOut size={16}/>}</button>
  </div>
  {tip&&iconRail&&<div id="nav-tip" role="tooltip" className="nav-tip" style={{top:tip.top,left:tip.left}}><strong>{tip.title}</strong><span>{tip.text}</span></div>}
 </>;
}

/** Phone menu: over the page, dark overlay, closes with ✕, Esc or a tap outside; focus stays inside and goes back to the menu button. */
export function MobileDrawer({open,onClose,touring,children}:{open:boolean;onClose:()=>void;touring:boolean;children:ReactNode}){
 const panel=useRef<HTMLDivElement>(null),{t}=useLanguage();
 const close=useCallback(()=>onClose(),[onClose]);
 useEffect(()=>{if(!open)return;
  const before=document.activeElement as HTMLElement|null,main=document.querySelector<HTMLElement>('.shell-main'),overflow=document.body.style.overflow;
  document.body.style.overflow='hidden';main?.setAttribute('inert','');
  const first=setTimeout(()=>{if(!touring)panel.current?.querySelector<HTMLElement>('.nav-head-button')?.focus();},30);
  return ()=>{clearTimeout(first);document.body.style.overflow=overflow;main?.removeAttribute('inert');if(before&&document.contains(before))before.focus();};
 },[open,touring]);
 useEffect(()=>{if(!open||touring)return;const key=(e:KeyboardEvent)=>{
  if(e.key==='Escape'){e.preventDefault();close();return;}
  if(e.key==='Tab'&&panel.current){const items=[...panel.current.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input,select')].filter(el=>el.offsetParent!==null);if(!items.length)return;
   const firstEl=items[0],lastEl=items[items.length-1];if(e.shiftKey&&document.activeElement===firstEl){e.preventDefault();lastEl.focus();}else if(!e.shiftKey&&document.activeElement===lastEl){e.preventDefault();firstEl.focus();}}
 };window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);},[open,touring,close]);
 if(!open)return null;
 return <div className="mobile-drawer-layer">
  <div className="mobile-drawer-scrim" onClick={close} aria-hidden="true"/>
  <div ref={panel} className="mobile-drawer app-sidebar" role="dialog" aria-modal="true" aria-label={t('common.mobileNavigation' as MessageKey)}>{children}</div>
 </div>;
}
