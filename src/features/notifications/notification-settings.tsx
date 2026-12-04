'use client';
import {useEffect,useState} from 'react';
import {Button,ErrorMessage,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import type {NotificationPreference} from '@/types/trading';

const TIMED=new Set(['weekly_recap','premarket']);
/** Settings → notifications: per kind on/off, time of day and channels. */
export function NotificationSettings(){
 const {t}=useLanguage(),{timezone,notify}=useWorkspace();
 const [prefs,setPrefs]=useState<NotificationPreference[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{api<{preferences:NotificationPreference[]}>('/api/notification-preferences').then(r=>setPrefs(r.preferences)).catch(e=>setError(message(e)));},[]);
 const update=(kind:string,patch:Partial<NotificationPreference>)=>setPrefs(c=>c?c.map(p=>p.kind===kind?{...p,...patch}:p):c);
 async function save(){if(!prefs)return;setBusy(true);setError('');try{setPrefs((await api<{preferences:NotificationPreference[]}>('/api/notification-preferences',{method:'PUT',body:JSON.stringify(prefs)})).preferences);notify(t('notify.saved'));}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <Panel title={t('notify.settings')} description={fill(t('notify.settingsText'),{tz:timezone})}>
  <ErrorMessage error={error}/>
  {prefs&&<div className="notify-settings">{prefs.map(p=><div className="setting-row" key={p.kind}>
   <div><h3>{t(`notify.kind.${p.kind}` as MessageKey)}</h3><p>{t(`notify.kind.${p.kind}Hint` as MessageKey)}{TIMED.has(p.kind)&&<> <input type="time" className="notify-time" value={p.time||''} aria-label={t(`notify.kind.${p.kind}` as MessageKey)} onChange={e=>update(p.kind,{time:e.target.value||null})}/></>}</p></div>
   <label className="toggle"><input type="checkbox" role="switch" checked={p.enabled} onChange={e=>update(p.kind,{enabled:e.target.checked})}/><span aria-hidden="true"/><span className="sr-only">{t(`notify.kind.${p.kind}` as MessageKey)}</span></label>
  </div>)}
   <div className="setting-row"><div><h3>{t('notify.channels')}</h3></div><div className="notify-channels">
    <span className="choice selected">{t('notify.channel.in_app')}</span>
    {(['email','browser_push'] as const).map(c=><span key={c} className="choice disabled" aria-disabled="true">{t(`notify.channel.${c}` as MessageKey)} · {t('notify.soon')}</span>)}
   </div></div>
   <div className="dialog-actions notify-save"><Button loading={busy} onClick={()=>void save()}>{t('common.save')}</Button></div>
  </div>}
 </Panel>;
}
