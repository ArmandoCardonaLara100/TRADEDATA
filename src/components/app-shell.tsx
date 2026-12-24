'use client';
import Link from 'next/link';
import Image from 'next/image';
import {usePathname} from 'next/navigation';
import {createContext,useContext,useEffect,useRef,useState} from 'react';
import {Menu,MoreHorizontal,Upload,Check,X,ArrowUpRight,PlayCircle,TriangleAlert} from 'lucide-react';
import {LegalLinks} from '@/components/legal-links';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDialog} from '@/features/workspace/account-dialog';
import {ImportDialog} from '@/features/workspace/import-dialog';
import {ErrorMessage} from './ui';
import {authClient} from '@/lib/auth-client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {LanguageSelect,ThemeSelect} from './preference-controls';
import {DeleteAccountDialog} from '@/features/workspace/delete-account-dialog';
import {AccountScopePicker} from '@/features/workspace/account-scope';
import {SessionButton} from '@/features/session/start-session';
import {OPEN_SESSION_MODAL} from '@/features/session/session-data';
import {GuideProvider,HelpButton,useGuide,NO_NAV} from '@/features/guide/guide';
import {NotificationBell} from '@/features/notifications/bell';
import type {TradingAccount} from '@/types/trading';
import {QuoteTicker} from './quote-ticker';
import {locate} from '@/lib/navigation';
import {TOUR_REVEAL} from '@/lib/full-tour';

/** Tour targets that, on a phone, live in the drawer (menu items, and the top-bar actions it holds). */
const inDrawer=(id:string)=>id.startsWith('nav-')||id==='account-picker'||id==='session-start'||id==='help-button';
/** A target already on the page (outside the drawer). */
const onPage=(id:string)=>[...document.querySelectorAll(`[data-tour="${id}"]`)].some(el=>!el.closest('.mobile-drawer')&&el.getBoundingClientRect().width>0);
import {MobileDrawer,PHONE_QUERY,Sidebar,useMedia,type ShellUser} from './sidebar';

export function Brand({compact=false}:{compact?:boolean;themeAware?:boolean}){return <div className={`brand${compact?' compact':''}`}><span className="brand-logo-swap theme-aware" aria-hidden="true"><Image className="brand-logo brand-logo-light" src="/logo3.png" width={32} height={32} alt="" priority/><Image className="brand-logo brand-logo-dark" src="/logo2.png" width={32} height={32} alt="" priority/></span><span>TRADE<span className="brand-light">DATA</span></span></div>;}

/** The signed-in user as the shell knows it (Resumen reads the account's creation date). */
const ShellCtx=createContext<ShellUser|null>(null);
export const useShellUser=()=>useContext(ShellCtx);

/** Extra crumb for pages below a menu entry. */
function subPage(pathname:string):MessageKey|null{
 if(pathname==='/journal/import')return 'jimport.nav';
 if(pathname==='/session')return 'session.breadcrumb';
 if(pathname.startsWith('/sessions/templates'))return 'templates.myFormat';
 if(pathname==='/help')return 'guide.helpCenter';
 return null;
}

export function AppShell({children,user,fullAdmin=false,communityBeta=false}:{children:React.ReactNode;user:ShellUser;fullAdmin?:boolean;communityBeta?:boolean}){
 return <ShellCtx.Provider value={user}><GuideProvider><Shell user={user} fullAdmin={fullAdmin} beta={communityBeta}>{children}</Shell></GuideProvider></ShellCtx.Provider>;
}

function Shell({children,user,fullAdmin,beta}:{children:React.ReactNode;user:ShellUser;fullAdmin:boolean;beta:boolean}){
 const pathname=usePathname(),{t,language}=useLanguage(),g=useGuide();
 const {error,notice,noticeAction,noticeTone,notify,loading}=useWorkspace();
 // A confirmation is plain text in the language it was raised in: dismiss it when the language changes.
 useEffect(()=>{notify('');},[language,notify]);
 const [drawer,setDrawer]=useState(false),[drawerByTour,setDrawerByTour]=useState(false),[more,setMore]=useState(false),[newAccount,setNewAccount]=useState(false),[editAccount,setEditAccount]=useState<TradingAccount|null>(null),[importOpen,setImportOpen]=useState(false),[deleteTarget,setDeleteTarget]=useState<TradingAccount|null>(null),[logoutError,setLogoutError]=useState(''),[logoutBusy,setLogoutBusy]=useState(false);
 const phone=useMedia(PHONE_QUERY),nav=g?.guide.nav??NO_NAV,touring=Boolean(g?.touring);
 const here=locate(pathname,fullAdmin,beta),sub=subPage(pathname);
 const page=here?t(here.item.label):sub?t(sub):t('app.settings');
 const crumbs:string[]=[...(here?.section?[t(here.section.label)]:[]),...(here?[t(here.item.label)]:[]),...(sub&&here?.item.href!=='/help'?[t(sub)]:[])];
 if(!crumbs.length)crumbs.push(page);
 const showQuoteTicker=!pathname.startsWith('/admin');

 // Close the drawer when the page changes or the screen grows past phone width.
 useEffect(()=>{setDrawer(false);setMore(false);},[pathname]);
 useEffect(()=>{if(!phone)setDrawer(false);},[phone]);
 // The tour opens the drawer for a menu step on a phone, and closes it again for the other steps.
 useEffect(()=>{const reveal=(e:Event)=>{const ids=(e as CustomEvent<{targets:string[]}>).detail.targets;
  const need=window.matchMedia(PHONE_QUERY).matches&&!ids.some(onPage)&&ids.some(inDrawer);
  if(need){setDrawer(true);setDrawerByTour(true);}
  else setDrawerByTour(by=>{if(by)setDrawer(false);return false;});};
  window.addEventListener(TOUR_REVEAL,reveal);return ()=>window.removeEventListener(TOUR_REVEAL,reveal);},[]);

 const logout=async()=>{if(logoutBusy)return;setLogoutBusy(true);setLogoutError('');const result=await authClient.signOut();if(result.error){setLogoutError(t('auth.logoutError'));setLogoutBusy(false);return;}window.location.replace('/');};
 const toggleRail=()=>g?.update({nav:{rail:!nav.rail}});
 const closeDrawer=()=>{setDrawer(false);setDrawerByTour(false);};
 const picker=<AccountScopePicker onEditAccount={a=>{closeDrawer();setEditAccount(a);}} onDeleteAccount={a=>{closeDrawer();setDeleteTarget(a);}} onNewAccount={()=>{closeDrawer();setNewAccount(true);}}/>;

 // Phone: the top bar keeps the menu, the title and notifications; the other actions are at the top of the drawer.
 const drawerActions=<div className="drawer-actions">
  <span data-tour="account-picker">{picker}</span>
  <button type="button" data-tour="session-start" className="button primary drawer-session" onClick={()=>{closeDrawer();window.dispatchEvent(new Event(OPEN_SESSION_MODAL));}}><PlayCircle size={16}/>{t('session.start')}</button>
  <div className="drawer-prefs"><LanguageSelect/><ThemeSelect/></div>
 </div>;

 return <div className={`app-shell shell-v2${nav.rail?' rail':''}`}>
  <a className="skip-link" href="#main">{t('app.skip')}</a>
  <aside className="app-sidebar" aria-label={t('common.mainNavigation')}>
   <Sidebar mode="desktop" user={user} admin={fullAdmin} beta={beta} rail={nav.rail} onToggleRail={toggleRail} onLogout={logout} logoutBusy={logoutBusy}/>
  </aside>
  <div className="shell-main">
   <header className="shell-topbar">
    <div className="shell-crumb">
     <button type="button" className="icon-button shell-menu-button" aria-label={t('menu.open')} aria-expanded={drawer} onClick={()=>setDrawer(true)}><Menu size={21}/></button>
     <nav className="shell-crumb-trail" aria-label={t('menu.breadcrumb')}><ol>{crumbs.map((c,i)=><li key={`${i}-${c}`} aria-current={i===crumbs.length-1?'page':undefined}>{c}</li>)}</ol></nav>
     <strong className="shell-page-title">{crumbs[crumbs.length-1]}</strong>
    </div>
    <div className="shell-actions">
     <span className="tour-target shell-wide-action" data-tour="account-picker">{picker}</span>
     <span className="shell-wide-action" data-tour="session-start"><SessionButton/></span>
     <span className="shell-wide-action"><HelpButton/></span>
     <NotificationBell/>
     <span className="shell-prefs"><LanguageSelect compact/><ThemeSelect compact/></span>
     <MoreMenu open={more} onOpenChange={setMore}/>
    </div>
   </header>
   {loading&&<div className="loading-line" aria-label={t('common.updatingAccount')}/>}
   <main id="main" className="main-content">{showQuoteTicker&&<QuoteTicker/>}<ErrorMessage error={error||logoutError}/>
    {notice&&<div className={`notice ${noticeTone==='error'?'is-error':''}`} role={noticeTone==='error'?'alert':'status'}>{noticeTone==='error'?<TriangleAlert size={17}/>:<Check size={17}/>}<span>{notice}</span>{noticeAction&&<button type="button" className="text-link notice-action" onClick={()=>{const run=noticeAction.run;notify('');void run();}}>{noticeAction.label}</button>}<button className="icon-button" onClick={()=>notify('')} aria-label={t('common.dismissNotification')}><X size={16}/></button></div>}
    {children}</main>
   <footer className="app-footer"><span>TRADEDATA <span className="footer-dot">·</span> {t('common.footerMotto')}</span><LegalLinks className="legal-links shell-footer-legal"/><button onClick={()=>setImportOpen(true)}><Upload size={13}/>{t('app.import')}<ArrowUpRight size={13}/></button></footer>
  </div>
  <MobileDrawer open={drawer&&phone} onClose={closeDrawer} touring={touring}>
   <Sidebar mode="drawer" user={user} admin={fullAdmin} beta={beta} onClose={closeDrawer} onLogout={logout} logoutBusy={logoutBusy} top={drawerActions}/>
  </MobileDrawer>
  <AccountDialog key={`new-${String(newAccount)}`} open={newAccount} onOpenChange={setNewAccount}/>
  <AccountDialog key={`edit-${editAccount?.id}`} open={!!editAccount} onOpenChange={value=>{if(!value)setEditAccount(null);}} account={editAccount||undefined}/>
  <DeleteAccountDialog account={deleteTarget} open={!!deleteTarget} onOpenChange={value=>{if(!value)setDeleteTarget(null);}}/>
  <ImportDialog open={importOpen} onOpenChange={setImportOpen}/>
 </div>;
}

/** Below 1280 px, language and theme move into "⋯". */
function MoreMenu({open,onOpenChange}:{open:boolean;onOpenChange:(v:boolean)=>void}){
 const {t}=useLanguage(),ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!open)return;const close=(e:MouseEvent)=>{if(!ref.current?.contains(e.target as Node))onOpenChange(false);};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){onOpenChange(false);ref.current?.querySelector<HTMLElement>('button')?.focus();}};
  document.addEventListener('mousedown',close);document.addEventListener('keydown',esc);return ()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',esc);};},[open,onOpenChange]);
 return <div className="shell-more" ref={ref}>
  <button type="button" className="icon-button" aria-label={t('menu.more')} title={t('menu.more')} aria-haspopup="true" aria-expanded={open} onClick={()=>onOpenChange(!open)}><MoreHorizontal size={18}/></button>
  {open&&<div className="shell-more-panel" role="group" aria-label={t('menu.more')}>
   <span className="shell-more-label">{t('menu.language')}</span><LanguageSelect/>
   <span className="shell-more-label">{t('menu.theme')}</span><ThemeSelect/>
  </div>}
 </div>;
}
