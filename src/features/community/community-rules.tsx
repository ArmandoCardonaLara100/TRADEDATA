'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {ArrowLeft,Check,ShieldCheck} from 'lucide-react';
import {Brand} from '@/components/app-shell';
import {LanguageSelect,ThemeSelect} from '@/components/preference-controls';
import {Button,ErrorMessage} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {formatDate} from '@/lib/format';
import {RULES,RULES_VERSION} from '@/lib/community/rules';

export type CommunityStatus={version:string;rulesAcceptedAt:string|null;ageConfirmedAt:string|null;suspended:boolean;warnings:number;canPost:boolean};

/** Rules acceptance and 18+ for the signed-in user; both recorded by the server (spec 4.1.2, 4.1.3). */
export function CommunityGate({status,onChange,compact=false}:{status:CommunityStatus|null;onChange:(s:CommunityStatus)=>void;compact?:boolean}){
 const {t,language}=useLanguage(),[busy,setBusy]=useState(''),[error,setError]=useState('');
 async function run(key:string,url:string,body?:unknown){setBusy(key);setError('');
  try{await api(url,{method:'POST',body:JSON.stringify(body??{})});onChange(await api<CommunityStatus>('/api/community/status'));}catch(e){setError(message(e));}finally{setBusy('');}}
 if(!status)return null;
 return <div className={`community-gate${compact?' compact':''}`}>
  <ErrorMessage error={error}/>
  {status.suspended&&<p className="state-note">{t('cm.suspended')}</p>}
  {status.ageConfirmedAt?<p className="gate-ok"><Check size={15}/>{t('cm.ageOk')}</p>:<div className="gate-row"><p>{t('cm.ageNeeded')}</p><Button variant="secondary" loading={busy==='age'} onClick={()=>void run('age','/api/community/age')}>{t('cm.confirmAge')}</Button></div>}
  {status.rulesAcceptedAt?<p className="gate-ok"><Check size={15}/>{fill(t('cm.accepted'),{date:formatDate(status.rulesAcceptedAt)})}</p>
   :<div className="gate-row">{compact&&<p><Link className="text-link" href="/comunidad/reglas">{t('cm.rulesTitle')}</Link></p>}<Button loading={busy==='rules'} onClick={()=>void run('rules','/api/community/rules',{version:RULES_VERSION,language})}>{t('cm.accept')}</Button></div>}
 </div>;
}

export function CommunityRules(){
 const {t,language}=useLanguage(),[status,setStatus]=useState<CommunityStatus|null>(null),[signedOut,setSignedOut]=useState(false),[error,setError]=useState('');
 useEffect(()=>{api<CommunityStatus>('/api/community/status').then(setStatus).catch(e=>{if((e as {status?:number}).status===401)setSignedOut(true);else setError(message(e));});},[]);
 const rules=RULES[language==='en'?'en':'es'];
 return <main className="share-page community-rules-page">
  <header className="share-public-header"><Link className="share-home" href="/" aria-label={t('share.back')}><ArrowLeft size={17}/><Brand themeAware/></Link><div><LanguageSelect compact/><ThemeSelect compact/></div></header>
  <article className="shared-trade-card">
   <header className="shared-trade-heading"><div><span className="eyebrow">{fill(t('cm.rulesVersion'),{version:RULES_VERSION})}</span><h1>{t('cm.rulesTitle')}</h1><p>{t('cm.rulesIntro')}</p></div><ShieldCheck size={22} aria-hidden="true"/></header>
   <ol className="rules-list">{rules.map((r,i)=><li key={i}>{r}</li>)}</ol>
   <p className="muted small">{t('cm.filterNote')}</p>
   <ErrorMessage error={error}/>
   {signedOut?<p><Link className="button secondary" href="/login">{t('cm.signInToAccept')}</Link></p>:<CommunityGate status={status} onChange={setStatus}/>}
  </article>
 </main>;
}
