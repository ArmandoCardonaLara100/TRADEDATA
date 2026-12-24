'use client';
import {CommunityInvite} from '@/features/community-hub/invite';
import {usernameError} from '@/lib/community/username';
import {fill} from '@/lib/message-format';
import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {useTheme} from 'next-themes';
import {Plus,Pencil,Trash2,Archive,ArchiveRestore,FileDown,Compass,CircleHelp,Mail,Camera,X,ShieldCheck} from 'lucide-react';
import {useGuide} from '@/features/guide/guide';
import {PageHeading,Panel,Button,ErrorMessage,Field} from '@/components/ui';
import {useWorkspace} from '@/features/workspace/context';
import {AccountDialog} from '@/features/workspace/account-dialog';
import {money,percent} from '@/lib/format';
import {api,message} from '@/lib/client';
import type {TradingAccount} from '@/types/trading';
import {useLanguage,type Language,type MessageKey} from '@/lib/i18n';
import {DeleteAccountDialog} from '@/features/workspace/delete-account-dialog';
import {accountTypeKey} from '@/features/workspace/account-rules-summary';
import {NotificationSettings} from '@/features/notifications/notification-settings';
import {ExportPdfDialog} from '@/features/report/export-pdf';
import {ImportHistory} from '@/features/import/import-menu';
import {descriptionsOn} from '@/components/sidebar';
import type {HelpModule} from '@/lib/help-content';
import {CommunitySettings} from '@/features/community/community-settings';

export const SETTINGS_TABS=['profile','accounts','alerts','appearance','data','help'] as const;
export type SettingsTab=typeof SETTINGS_TABS[number];
const isTab=(v:string|null|undefined):v is SettingsTab=>SETTINGS_TABS.includes(v as SettingsTab);
export const CONTACT_EMAIL='tradedata.contact1@gmail.com';

/** Configuración in six tabs (spec 2.2). The last tab is remembered (preference) and kept in the address (?tab=). */
export function Settings(){
 const guide=useGuide(),{t}=useLanguage();
 const [tab,setTab]=useState<SettingsTab>(()=>guide?.guide.settingsTab??'profile'),refs=useRef<(HTMLButtonElement|null)[]>([]);
 useEffect(()=>{const fromUrl=new URLSearchParams(window.location.search).get('tab');if(isTab(fromUrl))setTab(fromUrl);},[]);
 const choose=(next:SettingsTab)=>{setTab(next);guide?.update({settingsTab:next});const url=new URL(window.location.href);url.searchParams.set('tab',next);window.history.replaceState(window.history.state,'',url);};
 const onKey=(e:KeyboardEvent,index:number)=>{const dir=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(!dir)return;e.preventDefault();const next=(index+dir+SETTINGS_TABS.length)%SETTINGS_TABS.length;choose(SETTINGS_TABS[next]);refs.current[next]?.focus();};
 return <>
  <PageHeading eyebrow={t('settings.eyebrow')} title={t('settings.title')} description={t('settings.description')}/>
  <div className="settings-tabs" role="tablist" aria-label={t('settings.title')} data-tour="settings-main">
   {SETTINGS_TABS.map((id,i)=><button key={id} ref={el=>{refs.current[i]=el;}} type="button" role="tab" id={`settings-tab-${id}`} aria-controls={`settings-panel-${id}`} aria-selected={tab===id} tabIndex={tab===id?0:-1} className={tab===id?'active':''} onClick={()=>choose(id)} onKeyDown={e=>onKey(e,i)}>{t(`settings.tab.${id}` as MessageKey)}</button>)}
  </div>
  <div className="settings-layout" role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`}>
   {tab==='profile'&&<ProfileTab/>}
   {tab==='accounts'&&<AccountsTab/>}
   {tab==='alerts'&&<NotificationSettings/>}
   {tab==='appearance'&&<AppearanceTab/>}
   {tab==='data'&&<DataTab/>}
   {tab==='help'&&<HelpTab/>}
  </div>
 </>;
}

/** A picture resized on the device to 160 × 160 (cover) so the stored image stays small. */
async function resizeAvatar(file:File):Promise<string>{
 const bitmap=await createImageBitmap(file),size=160,canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
 const side=Math.min(bitmap.width,bitmap.height),ctx=canvas.getContext('2d')!;
 ctx.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,size,size);
 for(const q of [0.85,0.7,0.55]){const url=canvas.toDataURL('image/jpeg',q);if(url.length<=70000)return url;}
 throw new Error('too-large');
}
const zones=():string[]=>{try{return (Intl as unknown as {supportedValuesOf:(k:string)=>string[]}).supportedValuesOf('timeZone');}catch{return ['UTC'];}};

function ProfileTab(){
 const {t}=useLanguage(),{profile,timezone,timezoneAuto,refresh,notify}=useWorkspace();
 const [name,setName]=useState(profile.name),[username,setUsername]=useState(profile.username??''),[busy,setBusy]=useState(''),[error,setError]=useState('');
 // Read after mount: the server's zone and zone list can differ from this browser's.
 const [browserZone,setBrowserZone]=useState('UTC'),[zoneList,setZoneList]=useState<string[]>([]);
 useEffect(()=>{setBrowserZone(Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC');setZoneList(zones());},[]);
 const file=useRef<HTMLInputElement>(null);
 async function run(key:string,work:()=>Promise<unknown>,done:string){setBusy(key);setError('');try{await work();await refresh();notify(done);}catch(e){setError(key==='username'?usernameError(e,t):message(e));}finally{setBusy('');}}
 const saveProfile=(body:Record<string,unknown>,key:string)=>run(key,()=>api('/api/profile',{method:'PATCH',body:JSON.stringify(body)}),t('settings.saved'));
 async function pick(f:File|undefined){if(!f)return;if(!/^image\/(jpeg|png|webp)$/.test(f.type)){setError(t('settings.avatarType'));return;}
  try{const avatar=await resizeAvatar(f);await saveProfile({avatar},'avatar');}catch{setError(t('settings.avatarTooLarge'));}finally{if(file.current)file.current.value='';}}
 const initials=(profile.name||'T').split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
 return <>
  <ErrorMessage error={error}/>
  <Panel title={t('settings.profileTitle')} description={t('settings.profileText')}>
   <div className="profile-avatar-row">
    {profile.avatar?<img className="profile-avatar" src={profile.avatar} alt={t('settings.avatarAlt')}/>:<span className="profile-avatar initials" aria-hidden="true">{initials}</span>}
    <div className="inline-actions">
     <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e=>void pick(e.target.files?.[0])}/>
     <Button variant="secondary" loading={busy==='avatar'} onClick={()=>file.current?.click()}><Camera size={15}/>{t(profile.avatar?'settings.avatarChange':'settings.avatarAdd')}</Button>
     {profile.avatar&&<Button variant="ghost" onClick={()=>void saveProfile({avatar:null},'avatar')}><X size={15}/>{t('settings.avatarRemove')}</Button>}
    </div>
   </div>
   <form className="settings-form" onSubmit={e=>{e.preventDefault();void saveProfile({name},'name');}}>
    <Field label={t('settings.name')}><input required maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></Field>
    <Button variant="secondary" loading={busy==='name'} disabled={!name.trim()||name.trim()===profile.name}>{t('settings.save')}</Button>
   </form>
   <form className="settings-form" onSubmit={e=>{e.preventDefault();void run('username',()=>api('/api/profile/username',{method:'PUT',body:JSON.stringify({username})}),t('settings.saved'));}}>
    <Field label={t('settings.username')} hint={t('settings.usernameHint')}><div className="input-prefix"><span>@</span><input maxLength={20} pattern="[A-Za-z0-9_]{3,20}" value={username} onChange={e=>setUsername(e.target.value)}/></div></Field>
    <Button variant="secondary" loading={busy==='username'} disabled={!username||username===profile.username}>{t('settings.save')}</Button>
   </form>
   <div className="settings-form">
    <Field label={t('settings.timezone')} hint={timezoneAuto?fill(t('settings.timezoneAutoHint'),{zone:browserZone}):t('settings.timezoneManualHint')}>
     <select className="filter-control" value={timezoneAuto?'auto':timezone} onChange={e=>{const v=e.target.value;void run('zone',()=>api('/api/preferences',{method:'PATCH',body:JSON.stringify(v==='auto'?{timezoneAuto:true,timezone:browserZone}:{timezoneAuto:false,timezone:v})}),t('settings.saved'));}}>
      <option value="auto">{fill(t('settings.timezoneAuto'),{zone:browserZone})}</option>
      {[...new Set([...(timezoneAuto?[]:[timezone]),...zoneList])].map(z=><option key={z} value={z}>{z.replace(/_/g,' ')}</option>)}
     </select>
    </Field>
   </div>
  </Panel>
  <CommunitySettings/>
  <Panel title={t('ch.invite.title')}><div className="panel-body"><CommunityInvite/></div></Panel>
  <Panel title={t('settings.privacy')}><div className="panel-body"><ul className="metadata-list"><li><ShieldCheck size={16} style={{verticalAlign:'middle',marginRight:8}}/>{t('settings.privacy1')}</li><li>{t('settings.privacy2')}</li><li>{t('settings.privacy3')}</li><li>{t('settings.privacy4')}</li></ul></div></Panel>
 </>;
}

function AccountsTab(){
 const {t}=useLanguage(),{accounts,archivedAccounts,refresh,notify}=useWorkspace();
 const [open,setOpen]=useState(false),[editing,setEditing]=useState<TradingAccount|undefined>(),[deleting,setDeleting]=useState<TradingAccount|null>(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
 async function archive(item:TradingAccount,archived:boolean){setBusy(item.id);setError('');try{await api(`/api/accounts/${item.id}/archive`,{method:'POST',body:JSON.stringify({archived})});await refresh();notify(fill(t(archived?'settings.archived':'settings.restored'),{name:item.name}));}catch(e){setError(message(e));}finally{setBusy('');}}
 const detail=(item:TradingAccount)=>[t(accountTypeKey(item.accountType))+(item.accountType==='challenge'&&item.currentPhase?` · ${t('account.phase')} ${item.currentPhase}`:''),item.currency,fill(t('settings.initialBalance'),{value:money(Number(item.initialBalance),item.currency)}),fill(t('settings.defaultRisk'),{value:item.defaultRiskPercent?percent(Number(item.defaultRiskPercent)*100):t('settings.defaultRiskNone')})].join(' · ');
 return <>
  <ErrorMessage error={error}/>
  <Panel title={t('settings.accounts')} description={t('settings.accountsDescription')} actions={<Button variant="secondary" onClick={()=>{setEditing(undefined);setOpen(true);}}><Plus size={15}/>{t('settings.newAccount')}</Button>}>
   {accounts.map(item=><div className="account-list-item" key={item.id}><div><strong>{item.name}</strong><p>{detail(item)}</p></div>
    <div className="inline-actions">
     <button className="icon-button" aria-label={fill(t('settings.editAccountLabel'),{name:item.name})} title={t('settings.edit')} onClick={()=>{setEditing(item);setOpen(true);}}><Pencil size={16}/></button>
     <button className="icon-button" aria-label={fill(t('settings.archiveLabel'),{name:item.name})} title={t('settings.archive')} disabled={busy===item.id} onClick={()=>void archive(item,true)}><Archive size={16}/></button>
     <button className="icon-button account-delete" aria-label={`${t('app.deleteAccount')}: ${item.name}`} title={t('app.deleteAccount')} onClick={()=>setDeleting(item)}><Trash2 size={16}/></button>
    </div></div>)}
   {!accounts.length&&<div className="panel-body"><p>{t('settings.noAccounts')}</p></div>}
   {archivedAccounts.length>0&&<details className="archived-accounts"><summary>{fill(t('settings.archivedList'),{count:archivedAccounts.length})}</summary>
    <p className="muted">{t('settings.archivedNote')}</p>
    {archivedAccounts.map(item=><div className="account-list-item" key={item.id}><div><strong>{item.name}</strong><p>{detail(item)}</p></div>
     <Button variant="secondary" loading={busy===item.id} onClick={()=>void archive(item,false)}><ArchiveRestore size={15}/>{t('settings.restore')}</Button></div>)}
   </details>}
  </Panel>
  <AccountDialog key={`${editing?.id||'new'}-${open}`} open={open} onOpenChange={setOpen} account={editing}/>
  <DeleteAccountDialog account={deleting} open={!!deleting} onOpenChange={value=>{if(!value)setDeleting(null);}}/>
 </>;
}

function AppearanceTab(){
 const {t,language,setLanguage}=useLanguage(),{theme,setTheme}=useTheme(),{account,notify,profile}=useWorkspace(),g=useGuide(),[error,setError]=useState('');
 async function saveTheme(value:string){setTheme(value);try{await api('/api/preferences',{method:'PATCH',body:JSON.stringify({theme:value,accountId:account?.id||null})});notify(t('settings.saved'));}catch(cause){setError(message(cause));}}
 const describe=descriptionsOn(g?.guide.nav?.descriptions,profile.createdAt),overview=g?.guide.overviewHidden!==true;
 return <>
  <ErrorMessage error={error}/>
  <Panel title={t('settings.tab.appearance')}>
   <div className="setting-row"><div><h3>{t('settings.language')}</h3><p>{t('settings.languageHelp')}</p></div>
    <select aria-label={t('settings.language')} className="filter-control" value={language} onChange={e=>{setLanguage(e.target.value as Language);notify(t('settings.saved'));}}><option value="es">{t('settings.spanish')}</option><option value="en">{t('settings.english')}</option></select></div>
   <div className="setting-row"><div><h3>{t('settings.colorTheme')}</h3><p>{t('settings.themeHelp')}</p></div>
    <div className="segmented" role="radiogroup" aria-label={t('settings.colorTheme')}>{(['light','dark','system'] as const).map(v=><button key={v} type="button" role="radio" aria-checked={(theme||'system')===v} className={(theme||'system')===v?'active':''} onClick={()=>void saveTheme(v)}>{t(`settings.${v}` as MessageKey)}</button>)}</div></div>
   <label className="setting-row setting-switch"><div><h3>{t('menu.showDescriptions')}</h3><p>{t('settings.descriptionsHelp')}</p></div>
    <span className="switch-control"><input type="checkbox" role="switch" checked={describe} onChange={e=>g?.update({nav:{descriptions:e.target.checked}})}/><i aria-hidden="true"/></span></label>
   <label className="setting-row setting-switch"><div><h3>{t('settings.showOverviewCard')}</h3><p>{t('settings.showOverviewCardHelp')}</p></div>
    <span className="switch-control"><input type="checkbox" role="switch" checked={overview} onChange={e=>g?.update({overviewHidden:!e.target.checked})}/><i aria-hidden="true"/></span></label>
  </Panel>
 </>;
}

function DataTab(){
 const {t}=useLanguage(),[pdfOpen,setPdfOpen]=useState(false);
 return <Panel title={t('settings.tab.data')} description={t('report.settingsText')}>
  <div className="setting-row"><div><h3>{t('report.downloadPdf')}</h3><p>{t('report.subtitle')}</p></div><Button variant="secondary" onClick={()=>setPdfOpen(true)}><FileDown size={16}/>{t('report.downloadPdf')}</Button></div>
  <ImportHistory/>
  <ExportPdfDialog open={pdfOpen} onOpenChange={setPdfOpen}/>
 </Panel>;
}

const PAGE_TOURS:{module:HelpModule;label:MessageKey}[]=[{module:'overview',label:'settings.tourOverview'},{module:'journal',label:'settings.tourJournal'},{module:'statistics',label:'settings.tourStatistics'},{module:'calendar',label:'settings.tourCalendar'},{module:'funded',label:'settings.tourFunded'}];
function HelpTab(){
 const {t}=useLanguage(),g=useGuide();
 return <Panel title={t('settings.tab.help')}>
  <div className="setting-row"><div><h3>{t('tour.full')}</h3><p>{t('tour.settings.text')}</p></div><Button variant="secondary" disabled={!g} onClick={()=>g?.startFullTour()}><Compass size={15}/>{t('settings.fullTour')}</Button></div>
  <div className="setting-row page-tours"><div><h3>{t('settings.pageTours')}</h3><p>{t('settings.pageToursHelp')}</p></div>
   <ul>{PAGE_TOURS.map(p=><li key={p.module}><button type="button" className="text-link" disabled={!g} onClick={()=>g?.startTour(p.module)}>{t(p.label)}</button></li>)}</ul></div>
  <div className="setting-row"><div><h3>{t('help.r.title')}</h3><p>{t('settings.rHelp')}</p></div><Button variant="secondary" disabled={!g} onClick={()=>g?.openHelp('r')}><CircleHelp size={15}/>{t('help.r.link')}</Button></div>
  <div className="setting-row"><div><h3>{t('settings.contact')}</h3><p>{t('settings.contactHelp')}</p></div><a className="button secondary" href={`mailto:${CONTACT_EMAIL}`}><Mail size={15}/>{CONTACT_EMAIL}</a></div>
 </Panel>;
}
