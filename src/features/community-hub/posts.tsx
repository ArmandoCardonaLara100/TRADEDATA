'use client';
/** Publicaciones (Step 11): composer, list with server pagination, post card with Útil and comments (one level of replies). */
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {MessageCircle,ThumbsUp} from 'lucide-react';
import {Button,ErrorMessage,Field} from '@/components/ui';
import {api,message,ApiError} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {formatDate} from '@/lib/format';
import {ReportBlock} from '@/features/community/report-block';
import {AuthorLine,CommunityIcon,GateNotice,ImagePicker,PostImages,TradeCardMini,communityName} from './parts';
import type {CommunityComment,CommunityDetail,CommunityPost,CommunityPostDetail,ShareableCard} from '@/types/community';

type Page={items:CommunityPost[];next:{before?:string;beforeId?:string;offset?:number}|null};
/** A server error shown in the reader's language: the database's gate codes have their own text. */
export function errorText(err:unknown,t:(k:MessageKey)=>string){const code=(err as ApiError).code;return code&&code.startsWith('COMMUNITY_')?t(`cm.gate.${code}` as MessageKey):message(err);}
const MAX_POST=2000;

export function useFeed(params:Record<string,string>){
 const [items,setItems]=useState<CommunityPost[]|null>(null),[next,setNext]=useState<Page['next']>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const key=JSON.stringify(params);
 const load=useCallback(async(more?:Page['next'])=>{setBusy(true);setError('');
  try{const q=new URLSearchParams({...JSON.parse(key),...Object.fromEntries(Object.entries(more??{}).map(([k,v])=>[k,String(v)]))});
   const page=await api<Page>(`/api/community/feed?${q}`);setItems(v=>more&&v?[...v,...page.items]:page.items);setNext(page.next);}
  catch(e){setError(message(e));}finally{setBusy(false);}},[key]);
 useEffect(()=>{setItems(null);void load();},[load]);
 return {items,next,error,busy,reload:()=>load(),more:()=>load(next),setItems};
}

export function PostComposer({detail,onPosted}:{detail:CommunityDetail;onPosted:(state:string)=>void}){
 const {t}=useLanguage(),[body,setBody]=useState(''),[images,setImages]=useState<File[]>([]),[shareId,setShareId]=useState(''),[cards,setCards]=useState<ShareableCard[]|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const open=detail.joined&&detail.canPost&&!detail.suspended;
 useEffect(()=>{if(open)api<{items:ShareableCard[]}>('/api/community/cards').then(r=>setCards(r.items)).catch(()=>setCards([]));},[open]);
 async function submit(e:FormEvent){e.preventDefault();if(!body.trim())return;setBusy(true);setError('');
  try{const f=new FormData();f.set('slug',detail.slug);f.set('kind','post');f.set('body',body);if(shareId)f.set('shareId',shareId);images.forEach(i=>f.append('images',i));
   const r=await api<{state:string}>('/api/community/posts',{method:'POST',body:f});setBody('');setImages([]);setShareId('');onPosted(r.state);}
  catch(err){setError(errorText(err,t));}finally{setBusy(false);}}
 return <section className="ch-composer" aria-label={t('ch.composer')}>
  <GateNotice detail={detail}/>
  {open&&<form onSubmit={submit} className="form-stack">
   <Field label={t('ch.composer')} hint={fill(t('ch.chars'),{n:body.length,max:'2,000'})}><textarea rows={3} maxLength={MAX_POST} value={body} placeholder={t('ch.composerPlaceholder')} onChange={e=>setBody(e.target.value)}/></Field>
   <div className="ch-composer-row">
    <ImagePicker files={images} onChange={setImages} max={4} label={t('ch.addImages')}/>
    <Field label={t('ch.attachCard')}>{cards&&cards.length===0?<p className="muted small">{t('ch.noCards')}</p>:<select value={shareId} onChange={e=>setShareId(e.target.value)}><option value="">{t('ch.noCard')}</option>
     {(cards??[]).map(c=><option key={c.shareId} value={c.shareId}>{c.symbol||'—'} · {c.date?formatDate(c.date):''} · {t(`cm.share.${c.visibility}` as MessageKey)}</option>)}</select>}</Field>
   </div>
   <ErrorMessage error={error}/>
   <div><Button loading={busy} disabled={!body.trim()}>{t('ch.publish')}</Button></div>
  </form>}
 </section>;
}

/** One post: author, text, images, card, Útil, comments. `community` shows which community it is in (Mi comunidad). */
export function PostCard({post,showCommunity=false,onRemoved,startOpen=false}:{post:CommunityPost;showCommunity?:boolean;onRemoved?:()=>void;startOpen?:boolean}){
 const {t,language}=useLanguage(),[p,setP]=useState(post),[open,setOpen]=useState(startOpen),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function toggleUseful(){setBusy(true);setError('');try{const r=await api<{reacted:boolean;count:number}>(`/api/community/posts/${p.id}/reaction`,{method:'POST',body:JSON.stringify({on:!p.reacted})});setP(v=>({...v,reacted:r.reacted,useful:r.count}));}
  catch(e){setError(errorText(e,t));}finally{setBusy(false);}}
 return <article className={`ch-post${p.state!=='visible'?' muted-state':''}`} id={`post-${p.id}`}>
  <header className="ch-post-head"><AuthorLine author={p.author} mine={p.mine} createdAt={p.createdAt}>
    {showCommunity&&<Link className="ch-chip" href={`/comunidad/${p.community.slug}`}><CommunityIcon icon={p.community.icon} size={13}/>{communityName(p.community,language)}</Link>}</AuthorLine>
   {!p.mine&&<ReportBlock targetType="community_post" targetId={p.id} userId={p.author.id} name={p.author.name} onBlocked={onRemoved}/>}</header>
  {p.state!=='visible'&&<p className="state-note">{t(p.state==='pending'?'cm.state.pending':'cm.state.hidden')}</p>}
  <p className="ch-body">{p.body}</p>
  <PostImages kind="post" id={p.id} count={p.images}/>
  {p.card&&<TradeCardMini card={p.card}/>}
  <ErrorMessage error={error}/>
  <footer className="ch-post-actions">
   <button type="button" className={`ch-action${p.reacted?' active':''}`} aria-pressed={p.reacted} disabled={busy||p.mine||p.state!=='visible'} onClick={()=>void toggleUseful()}
    aria-label={t(p.reacted?'ch.usefulUnmark':'ch.usefulMark')}><ThumbsUp size={15}/>{t('ch.useful')} · {p.useful}</button>
   <button type="button" className="ch-action" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><MessageCircle size={15}/>{p.comments===1?t('ch.comment1'):fill(t('ch.commentsCount'),{n:p.comments})}</button>
  </footer>
  {open&&<Comments postId={p.id} kind="post" onCount={n=>setP(v=>({...v,comments:n}))}/>}
 </article>;
}

/** Comments with one level of replies (posts) or flat replies (threads), loaded with the post. */
export function Comments({postId,kind,onCount,thread}:{postId:string;kind:'post'|'thread';onCount?:(n:number)=>void;thread?:{mine:boolean;onUseful:(id:string|null)=>void;usefulId:string|null}}){
 const {t}=useLanguage(),[detail,setDetail]=useState<CommunityPostDetail|null>(null),[error,setError]=useState('');
 const load=useCallback(()=>api<CommunityPostDetail>(`/api/community/posts/${postId}`).then(d=>{setDetail(d);onCount?.(d.commentList.length);}).catch(e=>setError(message(e))),[postId,onCount]);
 useEffect(()=>{void load();},[load]);
 if(error)return <ErrorMessage error={error}/>;
 if(!detail)return <p className="table-status" role="status">{t('ch.loading')}</p>;
 const top=detail.commentList.filter(c=>!c.parentId),replies=(id:string)=>detail.commentList.filter(c=>c.parentId===id);
 return <div className="ch-comments">
  <ul>{top.map(c=><li key={c.id}><CommentItem c={c} postId={postId} canReply={kind==='post'} replies={replies(c.id)} onSent={load} thread={thread}/></li>)}</ul>
  <CommentForm postId={postId} placeholder={t(kind==='thread'?'ch.forum.replyPlaceholder':'ch.commentPlaceholder')} onSent={load}/>
 </div>;
}
function CommentItem({c,postId,canReply,replies,onSent,thread}:{c:CommunityComment;postId:string;canReply:boolean;replies:CommunityComment[];onSent:()=>void;thread?:{mine:boolean;onUseful:(id:string|null)=>void;usefulId:string|null}}){
 const {t}=useLanguage(),[replying,setReplying]=useState(false);
 const useful=thread?.usefulId===c.id;
 return <div className={`ch-comment${useful?' useful':''}`}>
  <div className="ch-comment-head"><AuthorLine author={c.author} mine={c.mine} createdAt={c.createdAt}>{useful&&<span className="tag profit">{t('ch.forum.usefulAnswer')}</span>}</AuthorLine>
   {!c.mine&&<ReportBlock targetType="community_comment" targetId={c.id} userId={c.author.id} name={c.author.name} onBlocked={onSent}/>}</div>
  {c.state!=='visible'&&<p className="state-note">{t(c.state==='pending'?'cm.state.pending':'cm.state.hidden')}</p>}
  <p className="ch-body">{c.body}</p>
  <PostImages kind="comment" id={c.id} count={c.image?1:0}/>
  <div className="ch-comment-actions">
   {canReply&&<button type="button" className="text-link" onClick={()=>setReplying(v=>!v)}>{t('ch.reply')}</button>}
   {thread?.mine&&!c.mine&&c.state==='visible'&&<button type="button" className="text-link" onClick={()=>thread.onUseful(useful?null:c.id)}>{t(useful?'ch.forum.unmarkUseful':'ch.forum.markUseful')}</button>}
  </div>
  {replies.length>0&&<ul className="ch-replies">{replies.map(r=><li key={r.id}><CommentItem c={r} postId={postId} canReply={false} replies={[]} onSent={onSent}/></li>)}</ul>}
  {replying&&<CommentForm postId={postId} parentId={c.id} placeholder={fill(t('ch.replyTo'),{name:c.author.name})} onSent={()=>{setReplying(false);onSent();}} onCancel={()=>setReplying(false)}/>}
 </div>;
}
function CommentForm({postId,parentId,placeholder,onSent,onCancel}:{postId:string;parentId?:string;placeholder:string;onSent:()=>void;onCancel?:()=>void}){
 const {t}=useLanguage(),[body,setBody]=useState(''),[image,setImage]=useState<File[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const ref=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{if(parentId)ref.current?.focus();},[parentId]);
 async function submit(e:FormEvent){e.preventDefault();if(!body.trim())return;setBusy(true);setError('');setNotice('');
  try{const f=new FormData();f.set('body',body);if(parentId)f.set('parentId',parentId);image.forEach(i=>f.append('image',i));
   const r=await api<{state:string}>(`/api/community/posts/${postId}/comments`,{method:'POST',body:f});setBody('');setImage([]);if(r.state==='pending')setNotice(t('ch.pendingNotice'));onSent();}
  catch(err){setError(errorText(err,t));}finally{setBusy(false);}}
 return <form className="ch-comment-form" onSubmit={submit}>
  <textarea ref={ref} rows={2} maxLength={2000} value={body} placeholder={placeholder} aria-label={placeholder} onChange={e=>setBody(e.target.value)}/>
  <div className="ch-comment-form-row"><ImagePicker files={image} onChange={setImage} max={1} label={t('ch.addImage')}/>
   <span className="ch-comment-buttons">{onCancel&&<Button type="button" variant="ghost" onClick={onCancel}>{t('ch.cancel')}</Button>}<Button variant="secondary" loading={busy} disabled={!body.trim()}>{t('ch.send')}</Button></span></div>
  <ErrorMessage error={error}/>{notice&&<p className="info-note" role="status">{notice}</p>}
 </form>;
}

/** A page of posts with "Cargar más". */
export function PostList({params,composer,showCommunity=false,empty,focus}:{params:Record<string,string>;composer?:(onPosted:(state:string)=>void)=>React.ReactNode;showCommunity?:boolean;empty?:React.ReactNode;focus?:string|null}){
 const {t}=useLanguage(),f=useFeed(params),[notice,setNotice]=useState('');
 return <div className="ch-list">
  {composer?.(state=>{setNotice(t(state==='pending'?'ch.pendingNotice':'ch.published'));void f.reload();})}
  {notice&&<p className="info-note" role="status">{notice}</p>}
  <ErrorMessage error={f.error}/>
  {!f.items?<p className="table-status" role="status">{t('ch.loading')}</p>:!f.items.length?(empty??<p className="ch-empty">{t('ch.emptyPosts')}</p>)
   :f.items.map(p=><PostCard key={p.id} post={p} showCommunity={showCommunity} startOpen={p.id===focus} onRemoved={()=>{setNotice('');void f.reload();}}/>)}
  {f.next&&<div className="ch-more"><Button variant="secondary" loading={f.busy} onClick={()=>void f.more()}>{t('ch.loadMore')}</Button></div>}
 </div>;
}
