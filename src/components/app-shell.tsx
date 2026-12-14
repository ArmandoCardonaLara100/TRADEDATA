'use client';
import Link from 'next/link';
import {LegalLinks} from '@/components/legal-links';
import Image from 'next/image';
import {usePathname} from 'next/navigation';
import {useEffect,useState} from 'react';
import {Settings,Menu,LogOut,Upload,Check,X,ArrowUpRight,LoaderCircle,ShieldCheck} from 'lucide-react';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDialog} from '@/features/workspace/account-dialog';
import {ImportDialog} from '@/features/workspace/import-dialog';
import {Button,Modal,ErrorMessage} from './ui';
import {authClient} from '@/lib/auth-client';
import {message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {LanguageSelect,ThemeSelect} from './preference-controls';
import {DeleteAccountDialog} from '@/features/workspace/delete-account-dialog';
import {AccountScopePicker} from '@/features/workspace/account-scope';
import {SessionButton} from '@/features/session/start-session';
import {GuideProvider,HelpButton} from '@/features/guide/guide';
import {NotificationBell} from '@/features/notifications/bell';
import type {TradingAccount} from '@/types/trading';
import {QuoteTicker} from './quote-ticker';
import {navigation} from '@/lib/navigation';
import {navTarget} from '@/lib/full-tour';
export function Brand({compact=false}:{compact?:boolean;themeAware?:boolean}){return <div className={`brand${compact?' compact':''}`}><span className="brand-logo-swap theme-aware" aria-hidden="true"><Image className="brand-logo brand-logo-light" src="/logo3.png" width={32} height={32} alt="" priority/><Image className="brand-logo brand-logo-dark" src="/logo2.png" width={32} height={32} alt="" priority/></span><span>TRADE<span className="brand-light">DATA</span></span></div>;}
export function AppShell({children,user,fullAdmin=false}:{children:React.ReactNode;user:{name:string;email:string};fullAdmin?:boolean}){
 const pathname=usePathname(),{t,language}=useLanguage();const {error,notice,noticeAction,notify,loading,pendingFriends}=useWorkspace();
 // A confirmation is plain text in the language it was raised in: dismiss it when the language changes.
 useEffect(()=>{notify('');},[language,notify]);
 const [menu,setMenu]=useState(false),[newAccount,setNewAccount]=useState(false),[editAccount,setEditAccount]=useState<TradingAccount|null>(null),[importOpen,setImportOpen]=useState(false),[deleteTarget,setDeleteTarget]=useState<TradingAccount|null>(null),[logoutError,setLogoutError]=useState(''),[logoutBusy,setLogoutBusy]=useState(false);
 const linksForUser=fullAdmin?[...navigation,{href:'/admin',label:'app.admin' as const,icon:ShieldCheck}]:navigation;
 const active=linksForUser.find(n=>n.href===pathname);const title=active?t(active.label as MessageKey):pathname==='/journal/import'?`${t('app.journal')} / ${t('jimport.nav')}`:pathname==='/session'?t('session.breadcrumb'):pathname.startsWith('/sessions/templates')?t('templates.myFormat'):pathname.startsWith('/sessions')?t('sessions.nav'):pathname==='/help'?t('guide.helpCenter'):pathname.startsWith('/friends/')?t('friends.nav'):t('app.settings');
 const showQuoteTicker=!pathname.startsWith('/admin');
 const logout=async()=>{if(logoutBusy)return;setLogoutBusy(true);setLogoutError('');const result=await authClient.signOut();if(result.error){setLogoutError(t('auth.logoutError'));setLogoutBusy(false);return;}window.location.replace('/');};
 const navLinks=<nav aria-label={t('common.mainNavigation')}>{linksForUser.map(link=>{const {href,label,icon:Icon}=link;return <Link href={href} key={href} data-tour={navTarget(href)} className={`nav-link ${pathname===href||pathname.startsWith(`${href}/`)?'active':''}`} aria-current={pathname===href?'page':undefined} onClick={()=>setMenu(false)}><Icon size={19}/>{t(label as MessageKey)}{'badge' in link&&pendingFriends>0?<span className="nav-badge" aria-label={String(pendingFriends)}>{pendingFriends}</span>:'dot' in link&&link.dot&&pathname!==href?<span className="nav-new" aria-hidden="true"/>:pathname===href&&<span className="nav-marker"/>}</Link>;})}</nav>;
 const settingsLink=<Link href="/settings" className={`nav-link ${pathname==='/settings'?'active':''}`} onClick={()=>setMenu(false)}><Settings size={19}/>{t('app.settings')}</Link>;
 const profile=<div className="profile"><span className="avatar">{user.name.slice(0,2).toUpperCase()}</span><div><strong>{user.name}</strong><span>{t('app.personal')}</span></div><button className="profile-logout" aria-label={t('app.logout')} aria-busy={logoutBusy} disabled={logoutBusy} onClick={logout}>{logoutBusy?<LoaderCircle size={15} className="spin"/>:<LogOut size={15}/>}<span>{t('app.logout')}</span></button></div>;
 const principle=<div className="principle"><span className="eyebrow">{t('app.perspective')}</span><p>{t('app.dataEmotion')}</p><span>{t('app.recordReview')}</span></div>;
 return <GuideProvider><div className="app-shell"><a className="skip-link" href="#main">{t('app.skip')}</a><aside className="sidebar"><Link className="brand-home" href="/" aria-label={t('app.home')}><Brand/></Link><div className="sidebar-navigation"><div className="nav-caption">{t('app.workspace')}</div>{navLinks}</div><div className="sidebar-fixed-bottom">{principle}{settingsLink}{profile}<LegalLinks className="legal-links sidebar-legal"/></div></aside><div className="main-wrap"><header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-only" aria-label={t('common.openNavigation')} onClick={()=>setMenu(true)}><Menu size={22}/></button><Link className="mobile-home-link" href="/" aria-label={t('app.home')}><Brand compact/></Link><span className="desktop-only">{t('app.workspace')}</span><span className="desktop-only breadcrumb-divider">/</span><strong>{title}</strong></div><div className="topbar-actions"><span className="tour-target" data-tour="account-picker"><AccountScopePicker onEditAccount={setEditAccount} onDeleteAccount={setDeleteTarget} onNewAccount={()=>setNewAccount(true)}/></span><span data-tour="session-start"><SessionButton/></span><HelpButton/><NotificationBell/><span className="toolbar-divider"/><LanguageSelect compact/><ThemeSelect compact/></div></header>{loading&&<div className="loading-line" aria-label={t('common.updatingAccount')}/>}<main id="main" className="main-content">{showQuoteTicker&&<QuoteTicker/>}<ErrorMessage error={error||logoutError}/>{notice&&<div className="notice" role="status"><Check size={17}/><span>{notice}</span>{noticeAction&&<button type="button" className="text-link notice-action" onClick={()=>{const run=noticeAction.run;notify('');void run();}}>{noticeAction.label}</button>}<button className="icon-button" onClick={()=>notify('')} aria-label={t('common.dismissNotification')}><X size={16}/></button></div>}{children}</main><footer className="app-footer"><span>TRADEDATA <span className="footer-dot">·</span> {t('common.footerMotto')}</span><button onClick={()=>setImportOpen(true)}><Upload size={13}/>{t('app.import')}<ArrowUpRight size={13}/></button></footer></div><Modal open={menu} onOpenChange={setMenu} title={t('common.mobileNavigation')}><div className="mobile-nav"><div className="nav-caption">{t('app.workspace')}</div>{navLinks}{settingsLink}{profile}</div></Modal><AccountDialog key={`new-${String(newAccount)}`} open={newAccount} onOpenChange={setNewAccount}/><AccountDialog key={`edit-${editAccount?.id}`} open={!!editAccount} onOpenChange={value=>{if(!value)setEditAccount(null);}} account={editAccount||undefined}/><DeleteAccountDialog account={deleteTarget} open={!!deleteTarget} onOpenChange={value=>{if(!value)setDeleteTarget(null);}}/><ImportDialog open={importOpen} onOpenChange={setImportOpen}/></div></GuideProvider>;
}
