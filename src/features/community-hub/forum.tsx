'use client';
/** Foro (Step 11): threads with a tag, filters (tag, Sin responder, Resueltos), replies and the one "Respuesta útil". */
import {useEffect,useState,type FormEvent} from 'react';
import {ArrowLeft,CircleCheck,MessageCircle} from 'lucide-react';
import {Button,ErrorMessage,Field} from '@/components/ui';
import {api} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {ReportBlock} from '@/features/community/report-block';
import {AuthorLine,GateNotice} from './parts';
import {Comments,errorText,useFeed} from './posts';
import {THREAD_TAGS,type CommunityDetail,type CommunityPost,type ThreadTag} from '@/types/community';

export function Forum({detail,focus}:{detail:CommunityDetail;focus?:string|null}){
 const {t}=useLanguage(),[tag,setTag]=useState<''|ThreadTag>(''),[filter,setFilter]=useState<'all'|'unanswered'|'resolved'>('all'),[openId,setOpenId]=useState<string|null>(focus??null),[writing,setWriting]=useState(false),[notice,setNotice]=useState('');
 const params:Record<string,string>={scope:'community',slug:detail.slug,kind:'thread',filter,...(tag?{tag}:{})};
 const f=useFeed(params);
 const open=f.items?.find(x=>x.id===openId)??null;
 if(openId)return <ThreadView id={openId} fallback={open} onBack={()=>{setOpenId(null);void f.reload();}}/>;
 const canWrite=detail.joined&&detail.canPost&&!detail.suspended;
 return <div className="ch-forum">
  <div className="ch-toolbar">
   <Field label={t('ch.forum.filterTag')}><select value={tag} onChange={e=>setTag(e.target.value as ThreadTag|'')}><option value="">{t('ch.forum.allTags')}</option>{THREAD_TAGS.map(x=><option key={x} value={x}>{t(`ch.tag.${x}` as MessageKey)}</option>)}</select></Field>
   <fieldset className="segmented-field"><legend>{t('ch.forum.filter')}</legend><div className="segmented" role="radiogroup" aria-label={t('ch.forum.filter')}>
    {(['all','unanswered','resolved'] as const).map(x=><button key={x} type="button" role="radio" aria-checked={filter===x} className={filter===x?'active':''} onClick={()=>setFilter(x)}>{t(`ch.forum.${x}` as MessageKey)}</button>)}</div></fieldset>
   {canWrite&&<Button type="button" onClick={()=>setWriting(v=>!v)}>{t('ch.forum.new')}</Button>}
  </div>
  <GateNotice detail={detail}/>
  {writing&&<NewThread slug={detail.slug} onDone={state=>{setWriting(false);setNotice(t(state==='pending'?'ch.pendingNotice':'ch.published'));void f.reload();}}/>}
  {notice&&<p className="info-note" role="status">{notice}</p>}
  <ErrorMessage error={f.error}/>
  {!f.items?<p className="table-status" role="status">{t('ch.loading')}</p>:!f.items.length?<p className="ch-empty">{t('ch.forum.empty')}</p>:
   <ul className="ch-threads">{f.items.map(th=><li key={th.id}><button type="button" className="ch-thread" onClick={()=>setOpenId(th.id)}>
    <span className="ch-thread-title"><strong>{th.title}</strong>{th.resolved&&<span className="tag profit"><CircleCheck size={12}/>{t('ch.forum.resolvedBadge')}</span>}{th.tag&&<span className="tag">{t(`ch.tag.${th.tag}` as MessageKey)}</span>}
     {th.state!=='visible'&&<span className="tag warning">{t(th.state==='pending'?'cm.state.pending':'cm.state.hidden').split(':')[0]}</span>}</span>
    <span className="ch-thread-meta"><span>@{th.author.username??th.author.name}</span><span><MessageCircle size={13}/>{th.comments===0?t('ch.forum.noReplies'):th.comments===1?t('ch.forum.reply1'):fill(t('ch.forum.replies'),{n:th.comments})}</span></span>
   </button></li>)}</ul>}
  {f.next&&<div className="ch-more"><Button variant="secondary" loading={f.busy} onClick={()=>void f.more()}>{t('ch.loadMore')}</Button></div>}
 </div>;
}

function NewThread({slug,onDone}:{slug:string;onDone:(state:string)=>void}){
 const {t}=useLanguage(),[title,setTitle]=useState(''),[tag,setTag]=useState<ThreadTag>('question'),[body,setBody]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError('');
  try{const f=new FormData();f.set('slug',slug);f.set('kind','thread');f.set('title',title);f.set('tag',tag);f.set('body',body);
   onDone((await api<{state:string}>('/api/community/posts',{method:'POST',body:f})).state);}catch(err){setError(errorText(err,t));}finally{setBusy(false);}}
 return <form className="ch-card-form form-stack" onSubmit={submit}>
  <Field label={t('ch.forum.title')}><input value={title} maxLength={140} minLength={3} required onChange={e=>setTitle(e.target.value)}/></Field>
  <Field label={t('ch.forum.tag')}><select value={tag} onChange={e=>setTag(e.target.value as ThreadTag)}>{THREAD_TAGS.map(x=><option key={x} value={x}>{t(`ch.tag.${x}` as MessageKey)}</option>)}</select></Field>
  <Field label={t('ch.forum.body')} hint={fill(t('ch.chars'),{n:body.length,max:'5,000'})}><textarea rows={5} maxLength={5000} required value={body} onChange={e=>setBody(e.target.value)}/></Field>
  <ErrorMessage error={error}/><div><Button loading={busy} disabled={title.trim().length<3||!body.trim()}>{t('ch.forum.create')}</Button></div>
 </form>;
}

function ThreadView({id,fallback,onBack}:{id:string;fallback:CommunityPost|null;onBack:()=>void}){
 const {t}=useLanguage(),[usefulId,setUsefulId]=useState<string|null>(fallback?.usefulCommentId??null),[error,setError]=useState(''),[key,setKey]=useState(0),[post,setPost]=useState<CommunityPost|null>(fallback);
 async function mark(commentId:string|null){setError('');try{const r=await api<{usefulCommentId:string|null}>(`/api/community/posts/${id}/useful`,{method:'POST',body:JSON.stringify({commentId})});setUsefulId(r.usefulCommentId);setKey(k=>k+1);}
  catch(e){setError(errorText(e,t));}}
 return <div className="ch-thread-view">
  <button type="button" className="text-link ch-back" onClick={onBack}><ArrowLeft size={14}/>{t('ch.forum.back')}</button>
  {post&&<article className="ch-post">
   <header className="ch-post-head"><AuthorLine author={post.author} mine={post.mine} createdAt={post.createdAt}>{post.tag&&<span className="tag">{t(`ch.tag.${post.tag}` as MessageKey)}</span>}
     {usefulId&&<span className="tag profit"><CircleCheck size={12}/>{t('ch.forum.resolvedBadge')}</span>}</AuthorLine>
    {!post.mine&&<ReportBlock targetType="community_post" targetId={post.id} userId={post.author.id} name={post.author.name} onBlocked={onBack}/>}</header>
   <h2 className="ch-thread-h">{post.title}</h2>
   {post.state!=='visible'&&<p className="state-note">{t(post.state==='pending'?'cm.state.pending':'cm.state.hidden')}</p>}
   <p className="ch-body">{post.body}</p>
  </article>}
  <ErrorMessage error={error}/>
  <Comments key={key} postId={id} kind="thread" onCount={undefined} thread={{mine:Boolean(post?.mine),usefulId,onUseful:id=>void mark(id)}}/>
  <ThreadLoader id={id} have={Boolean(post)} onLoaded={p=>{setPost(p);setUsefulId(p.usefulCommentId);}}/>
 </div>;
}
/** A thread opened from a link (?post=) that is not in the current page. */
function ThreadLoader({id,have,onLoaded}:{id:string;have:boolean;onLoaded:(p:CommunityPost)=>void}){
 useEffect(()=>{if(!have)void api<CommunityPost>(`/api/community/posts/${id}`).then(onLoaded).catch(()=>null);},[id,have,onLoaded]);
 return null;
}
