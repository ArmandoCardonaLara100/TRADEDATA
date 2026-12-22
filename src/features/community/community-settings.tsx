'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {ExternalLink} from 'lucide-react';
import {Panel,Button,ErrorMessage,Field} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/lib/message-format';
import {MARKETS,METHODOLOGIES,PERIODS,PROFILE_METRICS} from '@/lib/community/rules';
import {CommunityGate,type CommunityStatus} from './community-rules';

type Settings={visibility:'private'|'public';country:string|null;markets:string[];instruments:string[];methodology:string[];statsAccountId:string|null;statsPeriod:string;statsMetrics:string[];showMoney:boolean};
type Person={id:string;name:string;username:string|null;mutual?:boolean};
const COUNTRIES=['MX','AR','CL','CO','PE','ES','US','VE','EC','UY','GT','CR','DO','BO','PY','PA','SV','HN','NI','CA','GB','DE','FR','IT','BR','PT'];
const toggle=(list:string[],v:string)=>list.includes(v)?list.filter(x=>x!==v):[...list,v];

/** Configuración › Perfil: community status, the public profile (private by default) and blocked users (spec 4.1.7, 4.2.1). */
export function CommunitySettings(){
 const {t}=useLanguage(),{accounts,profile,notify}=useWorkspace();
 const [status,setStatus]=useState<CommunityStatus|null>(null),[s,setS]=useState<Settings|null>(null),[instruments,setInstruments]=useState(''),[blocked,setBlocked]=useState<Person[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  api<CommunityStatus>('/api/community/status').then(setStatus).catch(e=>setError(message(e)));
  api<Settings>('/api/community/profile').then(v=>{setS(v);setInstruments(v.instruments.join(', '));}).catch(e=>setError(message(e)));
  api<{blocked:Person[]}>('/api/community/connections').then(v=>setBlocked(v.blocked)).catch(()=>{});
 },[]);
 async function save(){if(!s)return;setBusy(true);setError('');
  try{const next=await api<Settings>('/api/community/profile',{method:'PUT',body:JSON.stringify({...s,instruments:instruments.split(',').map(x=>x.trim().toUpperCase()).filter(Boolean).slice(0,12)})});setS(next);notify(t('settings.saved'));}
  catch(e){const code=(e as {code?:string}).code;setError(code?.startsWith('COMMUNITY_')?t(`cm.gate.${code}` as MessageKey):message(e));}finally{setBusy(false);}}
 async function unblock(p:Person){try{await api('/api/community/block',{method:'POST',body:JSON.stringify({userId:p.id,block:false})});setBlocked(b=>b.filter(x=>x.id!==p.id));notify(fill(t('cm.unblocked'),{name:p.name}));}catch(e){setError(message(e));}}
 const set=<K extends keyof Settings>(k:K,v:Settings[K])=>setS(o=>o?{...o,[k]:v}:o);
 return <>
  <Panel title={t('cm.community')} description={t('cm.rulesIntro')}><div className="panel-body"><CommunityGate status={status} onChange={setStatus} compact/></div></Panel>
  <Panel title={t('cm.publicProfile')} description={t('cm.publicProfileText')} actions={profile.username?<Link className="text-link" href={`/@${profile.username}`} target="_blank"><ExternalLink size={13}/>{t('cm.viewProfile')}</Link>:undefined}>
   <div className="panel-body community-form">
    <ErrorMessage error={error}/>
    {!profile.username&&<p className="info-note">{t('cm.needUsername')}</p>}
    {s&&<>
     <fieldset className="segmented-field"><legend>{t('cm.visibility')}</legend><div className="segmented" role="radiogroup" aria-label={t('cm.visibility')}>{(['private','public'] as const).map(v=><button key={v} type="button" role="radio" aria-checked={s.visibility===v} className={s.visibility===v?'active':''} onClick={()=>set('visibility',v)}>{t(`cm.vis.${v}` as MessageKey)}</button>)}</div></fieldset>
     <div className="form-grid">
      <Field label={t('cm.country')}><select value={s.country??''} onChange={e=>set('country',e.target.value||null)}><option value="">{t('cm.noCountry')}</option>{COUNTRIES.map(c=><option key={c} value={c}>{c}</option>)}</select></Field>
      <Field label={t('cm.instruments')} hint={t('cm.instrumentsHint')}><input value={instruments} maxLength={260} onChange={e=>setInstruments(e.target.value)}/></Field>
     </div>
     <fieldset className="chip-field"><legend>{t('cm.methodology')}</legend>{METHODOLOGIES.map(m=><label key={m} className="chip"><input type="checkbox" checked={s.methodology.includes(m)} onChange={()=>set('methodology',toggle(s.methodology,m))}/>{t(`cm.method.${m}` as MessageKey)}</label>)}</fieldset>
     <fieldset className="chip-field"><legend>{t('cm.markets')}</legend>{MARKETS.map(m=><label key={m} className="chip"><input type="checkbox" checked={s.markets.includes(m)} onChange={()=>set('markets',toggle(s.markets,m))}/>{t(`cm.market.${m}` as MessageKey)}</label>)}</fieldset>
     <h3 className="community-subhead">{t('cm.statsBlock')}</h3>
     <div className="form-grid">
      <Field label={t('cm.statsAccount')}><select value={s.statsAccountId??''} onChange={e=>set('statsAccountId',e.target.value||null)}><option value="">{t('cm.noStats')}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
      <Field label={t('cm.statsPeriod')}><select value={s.statsPeriod} onChange={e=>set('statsPeriod',e.target.value)}>{PERIODS.map(p=><option key={p} value={p}>{t(`cm.period.${p}` as MessageKey)}</option>)}</select></Field>
     </div>
     <fieldset className="chip-field"><legend>{t('cm.statsMetrics')}</legend>{PROFILE_METRICS.map(m=><label key={m} className="chip"><input type="checkbox" checked={s.statsMetrics.includes(m)} onChange={()=>set('statsMetrics',toggle(s.statsMetrics,m))}/>{t(`cm.stat.${m}` as MessageKey)}</label>)}</fieldset>
     <label className="check-row"><input type="checkbox" checked={s.showMoney} onChange={e=>set('showMoney',e.target.checked)}/><span>{t('cm.showMoney')} <small className="muted">{t('cm.showMoneyHint')}</small></span></label>
     <div><Button loading={busy} onClick={()=>void save()}>{t('settings.save')}</Button></div>
    </>}
   </div>
  </Panel>
  <Panel title={t('cm.blockedUsers')}><div className="panel-body">{blocked.length?<ul className="people-list">{blocked.map(p=><li key={p.id}><span>{p.name}{p.username&&<small className="muted"> @{p.username}</small>}</span><Button variant="secondary" onClick={()=>void unblock(p)}>{t('cm.unblock')}</Button></li>)}</ul>:<p className="muted">{t('cm.noBlocked')}</p>}</div></Panel>
 </>;
}
