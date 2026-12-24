'use client';
/** Admin → Comunidad: beta invite codes (create, see redemptions, revoke) and the official communities. */
import {useCallback,useEffect,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {Button,ErrorMessage,Field,PageHeading,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {formatDate,number} from '@/lib/format';
import {CommunityIcon} from './parts';
import type {CommunityInvite,CommunitySummary} from '@/types/community';

export function AdminCommunity(){
 const {t}=useLanguage();
 return <>
  <PageHeading eyebrow="ADMIN" title={t('ch.admin.title')} actions={<Link className="button secondary" href="/admin/moderation">{t('cm.mod.title')}</Link>}/>
  <Invites/>
  <Communities/>
 </>;
}

function Invites(){
 const {t}=useLanguage(),[items,setItems]=useState<CommunityInvite[]|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState('');
 const [code,setCode]=useState(''),[note,setNote]=useState(''),[expires,setExpires]=useState(''),[max,setMax]=useState('');
 const load=useCallback(()=>api<{items:CommunityInvite[]}>('/api/admin/community/invites').then(r=>setItems(r.items)).catch(e=>setError(message(e))),[]);
 useEffect(()=>{void load();},[load]);
 async function create(e:FormEvent){e.preventDefault();setBusy('create');setError('');setNotice('');
  try{const r=await api<{code:string}>('/api/admin/community/invites',{method:'POST',body:JSON.stringify({code:code.trim()||undefined,note:note.trim()||undefined,
    expiresAt:expires?new Date(`${expires}T23:59:59`).toISOString():null,maxUses:max?Number(max):null})});
   setNotice(fill(t('ch.admin.created'),{code:r.code}));setCode('');setNote('');setExpires('');setMax('');await load();}catch(err){setError(message(err));}finally{setBusy('');}}
 async function revoke(id:string){setBusy(id);setError('');try{await api('/api/admin/community/invites',{method:'POST',body:JSON.stringify({action:'revoke',id})});setNotice(t('ch.admin.revoked'));await load();}catch(err){setError(message(err));}finally{setBusy('');}}
 return <Panel title={t('ch.admin.invites')}>
  <form className="ch-admin-form" onSubmit={create}>
   <Field label={t('ch.admin.code')}><input value={code} maxLength={32} pattern="[A-Za-z0-9-]{6,32}" onChange={e=>setCode(e.target.value.toUpperCase())}/></Field>
   <Field label={t('ch.admin.note')}><input value={note} maxLength={200} onChange={e=>setNote(e.target.value)}/></Field>
   <Field label={t('ch.admin.expires')}><input type="date" value={expires} onChange={e=>setExpires(e.target.value)}/></Field>
   <Field label={t('ch.admin.maxUses')}><input type="number" min={1} max={10000} step={1} value={max} onChange={e=>setMax(e.target.value)}/></Field>
   <div><Button loading={busy==='create'}>{t('ch.admin.create')}</Button></div>
  </form>
  <ErrorMessage error={error}/>{notice&&<p className="info-note" role="status">{notice}</p>}
  {!items?<p className="table-status">{t('ch.loading')}</p>:!items.length?<p className="muted">{t('ch.admin.empty')}</p>:<ul className="ch-invites">{items.map(i=><li key={i.id}>
   <div className="ch-invite-head"><code>{i.code}</code><span className={`tag ${i.state==='active'?'profit':''}`}>{t(`ch.admin.state.${i.state}` as MessageKey)}</span>
    <span className="muted small">{i.maxUses?fill(t('ch.admin.uses'),{uses:number(i.uses,0),max:number(i.maxUses,0)}):fill(t('ch.admin.usesUnlimited'),{uses:number(i.uses,0)})}{i.expiresAt?` · ${formatDate(i.expiresAt)}`:''}</span>
    {i.state==='active'&&<Button variant="ghost" loading={busy===i.id} onClick={()=>void revoke(i.id)}>{t('ch.admin.revoke')}</Button>}</div>
   {i.note&&<p className="muted small">{i.note}</p>}
   <p className="small">{t('ch.admin.redeemedBy')}: {i.redemptions.length?i.redemptions.map(r=>`@${r.username??r.name} (${formatDate(r.at)})`).join(', '):t('ch.admin.noRedemptions')}</p>
  </li>)}</ul>}
 </Panel>;
}

type Editable={slug:string;icon:string;nameEs:string;nameEn:string;descriptionEs:string;descriptionEn:string;rulesEs:string;rulesEn:string;sortOrder:number};
function Communities(){
 const {t}=useLanguage(),[items,setItems]=useState<(CommunitySummary&{rulesEs?:string|null;rulesEn?:string|null})[]|null>(null),[edit,setEdit]=useState<Editable|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(()=>api<{items:CommunitySummary[]}>('/api/community/communities').then(r=>setItems(r.items)).catch(e=>setError(message(e))),[]);
 useEffect(()=>{void load();},[load]);
 async function open(c:CommunitySummary,i:number){setError('');try{const d=await api<{rulesEs:string|null;rulesEn:string|null}>(`/api/community/c/${c.slug}`);
  setEdit({slug:c.slug,icon:c.icon,nameEs:c.nameEs,nameEn:c.nameEn,descriptionEs:c.descriptionEs,descriptionEn:c.descriptionEn,rulesEs:d.rulesEs??'',rulesEn:d.rulesEn??'',sortOrder:(i+1)*10});}catch(e){setError(message(e));}}
 async function save(e:FormEvent){e.preventDefault();if(!edit)return;setBusy(true);setError('');
  try{await api('/api/admin/community/communities',{method:'POST',body:JSON.stringify({...edit,rulesEs:edit.rulesEs||null,rulesEn:edit.rulesEn||null})});setNotice(t('ch.admin.saved'));setEdit(null);await load();}catch(err){setError(message(err));}finally{setBusy(false);}}
 const set=<K extends keyof Editable>(k:K,v:Editable[K])=>setEdit(x=>x?{...x,[k]:v}:x);
 return <Panel title={t('ch.admin.communities')} actions={<Button variant="secondary" onClick={()=>setEdit({slug:'',icon:'messages-square',nameEs:'',nameEn:'',descriptionEs:'',descriptionEn:'',rulesEs:'',rulesEn:'',sortOrder:100})}>{t('ch.admin.newCommunity')}</Button>}>
  <ErrorMessage error={error}/>{notice&&<p className="info-note" role="status">{notice}</p>}
  {edit&&<form className="ch-admin-form wide" onSubmit={save}>
   <Field label={t('ch.admin.slug')}><input value={edit.slug} required pattern="[a-z0-9-]{2,40}" onChange={e=>set('slug',e.target.value.toLowerCase())}/></Field>
   <Field label={t('ch.admin.icon')}><input value={edit.icon} required pattern="[a-z0-9-]{2,40}" onChange={e=>set('icon',e.target.value)}/></Field>
   <Field label={t('ch.admin.order')}><input type="number" min={0} max={1000} value={edit.sortOrder} onChange={e=>set('sortOrder',Number(e.target.value)||0)}/></Field>
   <Field label={t('ch.admin.nameEs')}><input value={edit.nameEs} required maxLength={60} onChange={e=>set('nameEs',e.target.value)}/></Field>
   <Field label={t('ch.admin.nameEn')}><input value={edit.nameEn} required maxLength={60} onChange={e=>set('nameEn',e.target.value)}/></Field>
   <Field label={t('ch.admin.descEs')}><input value={edit.descriptionEs} maxLength={160} onChange={e=>set('descriptionEs',e.target.value)}/></Field>
   <Field label={t('ch.admin.descEn')}><input value={edit.descriptionEn} maxLength={160} onChange={e=>set('descriptionEn',e.target.value)}/></Field>
   <Field label={t('ch.admin.rulesEs')}><textarea rows={3} maxLength={2000} value={edit.rulesEs} onChange={e=>set('rulesEs',e.target.value)}/></Field>
   <Field label={t('ch.admin.rulesEn')}><textarea rows={3} maxLength={2000} value={edit.rulesEn} onChange={e=>set('rulesEn',e.target.value)}/></Field>
   <div className="inline-actions"><Button loading={busy}>{t('ch.admin.save')}</Button><Button type="button" variant="ghost" onClick={()=>setEdit(null)}>{t('ch.cancel')}</Button></div>
  </form>}
  {items&&<ul className="ch-admin-list">{items.map((c,i)=><li key={c.id}><CommunityIcon icon={c.icon} size={16}/><strong>{c.nameEs}</strong><span className="muted small">/{c.slug} · {number(c.members,0)}</span>
   <Button variant="ghost" onClick={()=>void open(c,i)}>{t('ch.admin.edit')}</Button></li>)}</ul>}
 </Panel>;
}
