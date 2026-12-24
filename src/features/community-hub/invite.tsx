'use client';
/** Configuración → Perfil: redeem a community beta invite. The server validates and counts the code in one step. */
import {useEffect,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {Button,ErrorMessage,Field} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage} from '@/lib/i18n';

export function CommunityInvite(){
 const {t}=useLanguage(),[beta,setBeta]=useState<boolean|null>(null),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{api<{beta?:boolean}>('/api/community/status').then(s=>setBeta(Boolean(s.beta))).catch(()=>setBeta(false));},[]);
 async function redeem(e:FormEvent){e.preventDefault();setBusy(true);setError('');setNotice('');
  try{const r=await api<{status:'ok'|'already'|'invalid'|'limit'}>('/api/community/invite',{method:'POST',body:JSON.stringify({code})});
   if(r.status==='ok'||r.status==='already'){setNotice(t(r.status==='ok'?'ch.invite.ok':'ch.invite.already'));setBeta(true);setCode('');}
   else setError(t(r.status==='limit'?'ch.invite.limit':'ch.invite.invalid'));}
  catch(err){setError(message(err));}finally{setBusy(false);}}
 if(beta===null)return null;
 return <section className="ch-invite" aria-label={t('ch.invite.title')}>
  {beta?<><p className="muted">{notice||t('ch.invite.has')}</p><Link className="text-link" href="/comunidad">{t('ch.invite.open')}</Link></>
   :<form className="ch-invite-form" onSubmit={redeem}><p className="muted small">{t('ch.invite.text')}</p>
    <Field label={t('ch.invite.code')}><input value={code} maxLength={40} autoComplete="off" spellCheck={false} onChange={e=>setCode(e.target.value.toUpperCase())}/></Field>
    <ErrorMessage error={error}/><div><Button variant="secondary" loading={busy} disabled={!code.trim()}>{t('ch.invite.redeem')}</Button></div></form>}
 </section>;
}
