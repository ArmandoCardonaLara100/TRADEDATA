'use client';
import {ReportBlock} from '@/features/community/report-block';
import {usernameError} from '@/lib/community/username';
import {Connections} from '@/features/community/connections';
import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {Bookmark,Check,Copy,Heart,MessageCircle,Trash2,X} from 'lucide-react';
import {Button,Empty,ErrorMessage,Field,Modal,PageHeading,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {money,number,percent,formatR} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {localTradeDate} from '@/lib/trade-date';
import {weekStart} from '@/lib/analytics/economic';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';
import {timeAgo} from '@/features/notifications/bell';
import Link from 'next/link';
import {FRIEND_MODULES,type FriendModule} from './friend-profile';

type Person={id:string;name:string;username:string|null};
type Perms={overview:boolean;journal:boolean;statistics:boolean;calendar:boolean;monte_carlo:boolean;sessions:boolean;accounts:boolean;premarkets:boolean;show_amounts:boolean};
type AccessRequest={id:string;user:Person;modules:FriendModule[];message:string;createdAt:string};
type Overview={me:Person&{inviteCode:string};incoming:{id:string;user:Person}[];outgoing:{id:string;user:Person}[];friends:{id:string;user:Person;mine:Perms;theirs:Perms}[];blocked:{id:string;user:Person}[];accessRequests?:AccessRequest[]};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Post={id:string;kind:'premarket'|'trade'|'recap';createdAt:string;author:Person;authorId?:string;state?:'visible'|'pending'|'hidden';mine:boolean;amounts:boolean;content:Record<string,any>;likes:number;liked:boolean;saved:boolean;commentCount:number;comments:{id:string;author:Person;authorId?:string;state?:'visible'|'pending'|'hidden';body:string;createdAt:string;mine:boolean}[]};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Profile=Record<string,any>;
type Translate=(key:MessageKey)=>string;
const PERMS:(keyof Perms)[]=['overview','journal','statistics','calendar','monte_carlo','sessions','accounts','premarkets','show_amounts'];
const permKey=(k:keyof Perms)=>k==='show_amounts'?'showAmounts':k==='monte_carlo'?'monteCarlo':k;
const initials=(p:Person)=>(p.name||p.username||'?').split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
export const FRIENDS_CHANGED='tradedata:friends-changed';

export function Friends(){
 const {t}=useLanguage(),{notify,refresh}=useWorkspace();
 const [overview,setOverview]=useState<Overview|null>(null),[selected,setSelected]=useState<string|null>(null),[error,setError]=useState(''),[handle,setHandle]=useState(''),[busy,setBusy]=useState('');
 const [confirm,setConfirm]=useState<{action:'remove'|'block';id:string;name:string}|null>(null),[approving,setApproving]=useState<AccessRequest|null>(null);
 const load=useCallback(async()=>{try{const o=await api<Overview>('/api/friends');setOverview(o);setSelected(s=>s&&o.friends.some(f=>f.user.id===s)?s:o.friends[0]?.user.id??null);}catch(e){setError(message(e));}},[]);
 useEffect(()=>{void load();const changed=()=>void load();window.addEventListener(FRIENDS_CHANGED,changed);return ()=>window.removeEventListener(FRIENDS_CHANGED,changed);},[load]);
 useEffect(()=>{const params=new URLSearchParams(window.location.search),invite=params.get('invite'),friend=params.get('friend');if(invite){setHandle(invite);notify(t('friends.inviteFrom'));}if(friend)setSelected(friend);},[notify,t]);
 const act=async(key:string,work:()=>Promise<unknown>,done?:string)=>{setBusy(key);setError('');try{await work();if(done)notify(done);await load();await refresh().catch(()=>{});}catch(e){setError(message(e));}finally{setBusy('');}};
 const send=(e:FormEvent)=>{e.preventDefault();if(!handle.trim())return;void act('send',()=>api('/api/friends',{method:'POST',body:JSON.stringify({handle})}),t('friends.sent')).then(()=>setHandle(''));};
 const respond=(id:string,action:string,done?:string)=>act(id+action,()=>api(`/api/friends/${id}`,{method:'PATCH',body:JSON.stringify({action})}),done);
 const friend=overview?.friends.find(f=>f.user.id===selected)||null;
 return <>
  <PageHeading eyebrow={t('friends.eyebrow')} title={t('friends.title')} description={t('friends.description')} actions={<form className="add-friend" onSubmit={send}><input aria-label={t('friends.addPlaceholder')} placeholder={t('friends.addPlaceholder')} value={handle} maxLength={300} onChange={e=>setHandle(e.target.value)}/><Button loading={busy==='send'}>{t('friends.add')}</Button></form>}/>
  <ErrorMessage error={error}/>
  {overview&&<div className="friends-layout">
   <aside className="friends-left">
    <MeCard overview={overview} onSaved={load}/>
    {(overview.incoming.length>0||overview.outgoing.length>0)&&<Panel title={`${t('friends.requests')} · ${overview.incoming.length}`}><ul className="people">
     {overview.incoming.map(r=><li key={r.id}><span className="avatar">{initials(r.user)}</span><span className="person"><strong>{r.user.name}</strong>{r.user.username&&<small>@{r.user.username}</small>}</span>
      <button type="button" className="icon-button accept" aria-label={t('friends.accept')} disabled={Boolean(busy)} onClick={()=>void respond(r.id,'accept')}><Check size={15}/></button>
      <button type="button" className="icon-button" aria-label={t('friends.decline')} disabled={Boolean(busy)} onClick={()=>void respond(r.id,'decline')}><X size={15}/></button></li>)}
     {overview.outgoing.map(r=><li key={r.id} className="outgoing"><span className="avatar">{initials(r.user)}</span><span className="person"><strong>{r.user.name}</strong><small>{t('friends.outgoing')}</small></span>
      <button type="button" className="icon-button" aria-label={t('friends.cancel')} disabled={Boolean(busy)} onClick={()=>void respond(r.id,'cancel')}><X size={15}/></button></li>)}
    </ul></Panel>}
    {(overview.accessRequests?.length??0)>0&&<Panel title={`${t('access.title')} · ${overview.accessRequests!.length}`}><ul className="people access-requests">{overview.accessRequests!.map(r=><li key={r.id}>
     <span className="avatar">{initials(r.user)}</span><span className="person"><strong>{r.user.name}</strong><small>{t('access.wants')}: {r.modules.map(m=>t(`friendView.module.${m}` as MessageKey)).join(', ')}</small>{r.message&&<small className="access-message">“{r.message}”</small>}</span>
     <button type="button" className="icon-button accept" aria-label={t('access.approve')} disabled={Boolean(busy)} onClick={()=>setApproving(r)}><Check size={15}/></button>
     <button type="button" className="icon-button" aria-label={t('access.decline')} disabled={Boolean(busy)} onClick={()=>void act(r.id+'decline',()=>api(`/api/friends/access/${r.id}`,{method:'PATCH',body:JSON.stringify({action:'decline'})}),t('access.declined'))}><X size={15}/></button></li>)}</ul></Panel>}
    <Panel tour="friends-list" title={`${t('friends.list')} · ${overview.friends.length}`}>{!overview.friends.length?<p className="panel-body muted">{t('friends.none')}</p>:<ul className="people selectable">{overview.friends.map(f=>{const shared=PERMS.filter(p=>p!=='show_amounts'&&f.theirs[p]);return <li key={f.id}>
     <button type="button" className={selected===f.user.id?'selected':''} onClick={()=>setSelected(f.user.id)}><span className="avatar">{initials(f.user)}</span><span className="person"><strong>{f.user.name}</strong><small>{shared.length?fill(t('friends.shares'),{what:shared.map(p=>t(`friends.what.${p}` as MessageKey)).join(', ')}):t('friends.sharesNothing')}</small></span></button></li>;})}</ul>}</Panel>
    <Connections/>
    {overview.friends.length>0&&<Panel title={t('access.manage')} description={t('access.manageText')}><ul className="people grants">{overview.friends.map(f=>{const on=FRIEND_MODULES.filter(m=>f.mine[m]);return <li key={f.id}>
     <span className="avatar">{initials(f.user)}</span><span className="person"><strong>{f.user.name}</strong><small>{on.length?on.map(m=>t(`friendView.module.${m}` as MessageKey)).join(', '):t('access.nothing')}</small></span>
     <Button variant="ghost" onClick={()=>setSelected(f.user.id)}>{t('journal.edit')}</Button>
     {on.length>0&&<Button variant="ghost" className="danger-text" disabled={Boolean(busy)} onClick={()=>void act(f.id+'revoke',()=>api(`/api/friends/permissions/${f.user.id}`,{method:'PUT',body:JSON.stringify(Object.fromEntries(PERMS.map(p=>[permKey(p),false])))}),t('access.revoked'))}>{t('access.revokeAll')}</Button>}</li>;})}</ul></Panel>}
   </aside>
   <Feed t={t} onError={setError}/>
   <aside className="friends-right">{friend?<>
    <Link className="button primary full-width" href={`/friends/${friend.user.id}`}>{t('friendView.open')}</Link>
    <PermissionsPanel key={`${friend.user.id}:${PERMS.map(p=>friend.mine[p]?1:0).join('')}`} friend={friend} t={t} onSaved={()=>{notify(t('friends.permissionsSaved'));void load();}} onError={setError}/>
    <FriendProfile friendId={friend.user.id} name={friend.user.name} t={t}/>
    <div className="friend-actions"><Button variant="ghost" onClick={()=>setConfirm({action:'remove',id:friend.id,name:friend.user.name})}>{t('friends.remove')}</Button><Button variant="ghost" className="danger-text" onClick={()=>setConfirm({action:'block',id:friend.id,name:friend.user.name})}>{t('friends.block')}</Button></div>
   </>:<Panel><p className="panel-body muted">{t('friends.selectFriend')}</p></Panel>}</aside>
  </div>}
  {approving&&<ApproveAccess request={approving} onClose={()=>setApproving(null)} onDone={async(modules)=>{await act(approving.id+'approve',()=>api(`/api/friends/access/${approving.id}`,{method:'PATCH',body:JSON.stringify({action:'approve',modules})}),t('access.approved'));setApproving(null);}}/>}
  <Modal open={Boolean(confirm)} onOpenChange={v=>{if(!v)setConfirm(null);}} title={confirm?t(confirm.action==='block'?'friends.block':'friends.remove'):''} description={confirm?fill(t(confirm.action==='block'?'friends.blockConfirm':'friends.removeConfirm'),{name:confirm.name}):undefined}>
   <div className="dialog-actions"><Button variant="secondary" onClick={()=>setConfirm(null)}>{t('app.cancel')}</Button><Button variant="danger" loading={Boolean(busy)} onClick={()=>confirm&&void respond(confirm.id,confirm.action).then(()=>setConfirm(null))}>{confirm?t(confirm.action==='block'?'friends.block':'friends.remove'):''}</Button></div>
  </Modal>
 </>;
}

function MeCard({overview,onSaved}:{overview:Overview;onSaved:()=>void}){
 const {t}=useLanguage(),{notify}=useWorkspace(),[username,setUsername]=useState(overview.me.username||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const link=typeof window==='undefined'?'':`${window.location.origin}/friends?invite=${overview.me.inviteCode}`;
 async function save(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('/api/profile/username',{method:'PUT',body:JSON.stringify({username})});notify(t('friends.usernameSaved'));onSaved();}catch(err){setError(usernameError(err,t));}finally{setBusy(false);}}
 return <Panel><form className="panel-body form-stack me-card" onSubmit={save}><ErrorMessage error={error}/>
  <Field label={t('friends.username')} hint={t('friends.usernameHint')}><div className="inline-field"><span>@</span><input value={username} maxLength={20} onChange={e=>setUsername(e.target.value.toLowerCase())}/><Button variant="secondary" loading={busy}>{t('friends.usernameSave')}</Button></div></Field>
  <div className="field"><span>{t('friends.invite')}</span><div className="inline-field"><input readOnly value={link} onFocus={e=>e.target.select()}/><Button type="button" variant="secondary" onClick={()=>void navigator.clipboard?.writeText(link).then(()=>notify(t('friends.copied')))}><Copy size={14}/>{t('friends.copy')}</Button></div></div>
 </form></Panel>;
}

function Feed({t,onError}:{t:Translate;onError:(e:string)=>void}){
 const {notify}=useWorkspace(),[kind,setKind]=useState<''|Post['kind']>(''),[posts,setPosts]=useState<Post[]|null>(null),[more,setMore]=useState(false),[sharing,setSharing]=useState(false),[note,setNote]=useState('');
 const load=useCallback(async(before?:string)=>{try{const r=await api<{posts:Post[]}>(`/api/feed?${new URLSearchParams({...(kind?{kind}:{}),...(before?{before}:{})})}`);setPosts(c=>before&&c?[...c,...r.posts]:r.posts);setMore(r.posts.length===20);}catch(e){onError(message(e));}},[kind,onError]);
 useEffect(()=>{setPosts(null);void load();},[load]);
 const react=async(post:Post,action:string,body?:string)=>{try{await api(`/api/feed/${post.id}`,{method:'POST',body:JSON.stringify({action,body})});await load();}catch(e){onError(message(e));}};
 const shareRecap=async()=>{try{await api('/api/feed/share',{method:'POST',body:JSON.stringify({type:'recap',weekStart:weekStart(localTradeDate()),note})});setSharing(false);setNote('');notify(t('friends.recapShared'));await load();}catch(e){onError(message(e));}};
 return <section className="feed">
  <div className="feed-bar"><div className="chip-group">{(['','premarket','trade','recap'] as const).map(k=><button type="button" key={k||'all'} aria-pressed={kind===k} className={`choice ${kind===k?'selected':''}`} onClick={()=>setKind(k)}>{t(`friends.filter.${k||'all'}` as MessageKey)}</button>)}</div>
   <Button variant="secondary" onClick={()=>setSharing(s=>!s)}>{t('friends.shareRecap')}</Button></div>
  {sharing&&<Panel><div className="panel-body form-stack"><Field label={t('friends.shareRecapNote')}><textarea rows={2} maxLength={600} value={note} onChange={e=>setNote(e.target.value)}/></Field><div className="dialog-actions"><Button onClick={()=>void shareRecap()}>{t('friends.shareRecap')}</Button></div></div></Panel>}
  {posts===null?<p className="table-status">{t('common.loading')}</p>:!posts.length?<Panel><Empty title={t('friends.title')} description={t('friends.feedEmpty')}/></Panel>:posts.map(post=><PostCard key={post.id} post={post} t={t} onReact={react} onHide={()=>void load()} onDelete={async()=>{try{await api(`/api/feed/${post.id}`,{method:'DELETE'});await load();}catch(e){onError(message(e));}}} onDeleteComment={async id=>{try{await api(`/api/feed/comments/${id}`,{method:'DELETE'});await load();}catch(e){onError(message(e));}}}/>)}
  {more&&posts&&<Button variant="secondary" onClick={()=>void load(posts.at(-1)!.createdAt)}>{t('friends.more')}</Button>}
 </section>;
}

function PostCard({post,t,onReact,onDelete,onDeleteComment,onHide}:{post:Post;t:Translate;onReact:(p:Post,a:string,b?:string)=>Promise<void>;onDelete:()=>void;onDeleteComment:(id:string)=>void;onHide:()=>void}){
 const [open,setOpen]=useState(false),[body,setBody]=useState(''),c=post.content;
 const verb=t(post.kind==='premarket'?'friends.sharedPremarket':post.kind==='trade'?'friends.sharedTrade':'friends.sharedRecap');
 const r=(v:unknown)=>v===null||v===undefined?'—':`${formatR(Number(v))}`;
 const tag=post.kind==='trade'?`${c.symbol||''} · ${r(c.r)}`:post.kind==='premarket'?(c.instruments?.[0]?`${c.instruments[0].symbol} · ${t(`session.bias.${c.instruments[0].bias}` as MessageKey)}`:''):`${t('friends.filter.recap')}`;
 return <article className="post panel">
  <header><span className="avatar">{initials(post.author)}</span><div><strong>{post.author.name}</strong> <span className="muted">{verb}</span><small>{timeAgo(post.createdAt,t)}</small></div>{tag&&<span className={`post-tag ${post.kind==='trade'&&Number(c.r)<0?'down':''}`}>{tag}</span>}
   {post.mine&&<button type="button" className="icon-button" aria-label={t('friends.deletePost')} onClick={onDelete}><Trash2 size={14}/></button>}
   {!post.mine&&post.authorId&&<ReportBlock targetType="post" targetId={post.id} userId={post.authorId} name={post.author.name} onBlocked={onHide}/>}</header>
  {post.mine&&post.state&&post.state!=='visible'&&<p className="state-note">{t(post.state==='pending'?'cm.state.pending':'cm.state.hidden')}</p>}
  <div className="post-body">
   {post.kind==='premarket'&&<>{c.notes&&<p>{c.notes}</p>}{c.intention&&<p className="muted">“{c.intention}”</p>}<div className="bias-chips">{(c.instruments||[]).map((i:{symbol:string;bias:string;levels:string})=><span key={i.symbol} className={`bias-chip ${i.bias}`} title={i.levels}>{i.symbol} · {t(`session.bias.${i.bias}` as MessageKey)}{i.levels?` · ${i.levels}`:''}</span>)}</div></>}
   {post.kind==='trade'&&<><p><strong>{c.symbol} · {c.direction==='long'?t('session.buy'):c.direction==='short'?t('session.sell'):''} {c.time?`· ${c.time}`:''} {c.strategy?`· ${c.strategy}`:''}</strong></p>{c.notes&&<p>{c.notes}</p>}
    <p className="muted">{r(c.r)}{'usd' in c?` · ${c.usd>0?'+':''}${money(Number(c.usd))}`:post.mine?'':` · ${t('friends.amountsHidden')}`}</p></>}
   {post.kind==='recap'&&<><p><strong>{fill(t('friends.recapLine'),{ideas:c.ideas??0,wins:c.wins??0,result:`${r(c.netR)}${'usd' in c?` · ${money(Number(c.usd))}`:''}`})}</strong></p>{c.note&&<p>{c.note}</p>}</>}
  </div>
  <footer><button type="button" className={post.liked?'active':''} onClick={()=>void onReact(post,post.liked?'unlike':'like')}><Heart size={13}/>{t('friends.like')} · {post.likes}</button>
   <button type="button" onClick={()=>setOpen(o=>!o)}><MessageCircle size={13}/>{t('friends.comment')} · {post.commentCount}</button>
   {!post.mine&&<button type="button" className={post.saved?'active':''} onClick={()=>void onReact(post,post.saved?'unsave':'save')}><Bookmark size={13}/>{t(post.saved?'friends.saved':'friends.save')}</button>}</footer>
  {(open||post.comments.length>0)&&<div className="comments">{post.comments.map(cm=><p key={cm.id}><strong>{cm.author.name}</strong> {cm.body}{cm.mine&&cm.state&&cm.state!=='visible'&&<small className="state-inline"> · {t(cm.state==='pending'?'cm.state.pending':'cm.state.hidden')}</small>}{cm.mine||post.mine?<button type="button" className="icon-button" aria-label={t('friends.deleteComment')} onClick={()=>onDeleteComment(cm.id)}><X size={11}/></button>:null}{!cm.mine&&cm.authorId&&<ReportBlock targetType="comment" targetId={cm.id} userId={cm.authorId} name={cm.author.name} onBlocked={onHide}/>}</p>)}
   {open&&<form onSubmit={e=>{e.preventDefault();if(body.trim())void onReact(post,'comment',body).then(()=>setBody(''));}}><input aria-label={t('friends.commentPlaceholder')} placeholder={t('friends.commentPlaceholder')} maxLength={1000} value={body} onChange={e=>setBody(e.target.value)}/><Button variant="secondary">{t('friends.send')}</Button></form>}</div>}
 </article>;
}

function ApproveAccess({request,onClose,onDone}:{request:AccessRequest;onClose:()=>void;onDone:(modules:FriendModule[])=>Promise<void>}){
 const {t}=useLanguage(),[chosen,setChosen]=useState<FriendModule[]>(request.modules),[busy,setBusy]=useState(false);
 return <Modal open onOpenChange={v=>{if(!v)onClose();}} title={fill(t('access.approveTitle'),{name:request.user.name})} description={fill(t('access.approveText'),{name:request.user.name})}>
  <div className="form-stack"><div className="module-checks">{request.modules.map(m=><label key={m} className={`module-check ${chosen.includes(m)?'on':''}`}><input type="checkbox" checked={chosen.includes(m)} onChange={()=>setChosen(c=>c.includes(m)?c.filter(x=>x!==m):[...c,m])}/>{t(`friendView.module.${m}` as MessageKey)}</label>)}</div>
   <div className="dialog-actions"><Button variant="secondary" onClick={onClose}>{t('app.cancel')}</Button><Button loading={busy} disabled={!chosen.length} onClick={()=>{setBusy(true);void onDone(chosen).finally(()=>setBusy(false));}}>{t('access.approve')}</Button></div></div>
 </Modal>;
}

function PermissionsPanel({friend,t,onSaved,onError}:{friend:Overview['friends'][number];t:Translate;onSaved:()=>void;onError:(e:string)=>void}){
 const [perms,setPerms]=useState(friend.mine),[busy,setBusy]=useState(false);
 const toggle=async(k:keyof Perms,value:boolean)=>{const next={...perms,[k]:value};setPerms(next);setBusy(true);
  try{await api(`/api/friends/permissions/${friend.user.id}`,{method:'PUT',body:JSON.stringify(Object.fromEntries(PERMS.map(p=>[permKey(p),next[p]])))});onSaved();}catch(e){setPerms(perms);onError(message(e));}finally{setBusy(false);}};
 return <Panel tour="friends-permissions" title={fill(t('friends.permissionsTitle'),{name:friend.user.name})} description={t('friends.permissionsText')}><div className="perm-list">{PERMS.map(k=><div className="setting-row" key={k}><div><h3>{t(`friends.perm.${permKey(k)}` as MessageKey)}</h3><p>{t(`friends.perm.${permKey(k)}Hint` as MessageKey)}</p></div>
  <label className="toggle"><input type="checkbox" role="switch" disabled={busy} checked={perms[k]} onChange={e=>void toggle(k,e.target.checked)}/><span aria-hidden="true"/><span className="sr-only">{t(`friends.perm.${permKey(k)}` as MessageKey)}</span></label></div>)}</div></Panel>;
}

function FriendProfile({friendId,name,t}:{friendId:string;name:string;t:Translate}){
 const [profile,setProfile]=useState<Profile|null>(null);
 useEffect(()=>{setProfile(null);api<Profile>(`/api/friends/profile/${friendId}`).then(setProfile).catch(()=>setProfile({}));},[friendId]);
 const rows=useMemo(()=>profile?.compare?[[t('friends.winRate'),'winRate',(v:number|null)=>v===null?'—':percent(v*100,0)],[t('friends.expectancy'),'expectancy',(v:number|null)=>v===null?'—':`${formatR(v)}`],[t('friends.adherence'),'planAdherence',(v:number|null)=>v===null?'—':percent(v*100,0)]] as const:[],[profile,t]);
 if(!profile)return null;
 return <>
  <Panel title={fill(t('friends.compare'),{name})}>{profile.compare?<table className="compare-table"><thead><tr><th/><th>{t('friends.compareMine')}</th><th>{name}</th></tr></thead><tbody>{rows.map(([label,key,fmt])=><tr key={key}><td>{label}</td><td>{fmt(profile.compare.mine[key])}</td><td>{fmt(profile.compare.theirs[key])}</td></tr>)}</tbody></table>
   :<p className="panel-body muted">{fill(t('friends.compareLocked'),{name})}</p>}</Panel>
  {profile.journal?.length>0&&<Panel title={fill(t('friends.theirJournal'),{name})}><ul className="session-trade-list">{profile.journal.slice(0,8).map((s:Record<string,unknown>,i:number)=><li key={i}><div><strong>{String(s.symbol)} · {String(s.date??'')}{s.strategy?` · ${String(s.strategy)}`:''}</strong></div><div className="idea-result"><strong className={Number(s.r)>=0?'positive':'negative'}>{s.r===null?'—':`${formatR(Number(s.r))}`}</strong>{'usd' in s&&<small>{money(Number(s.usd))}</small>}</div></li>)}</ul></Panel>}
  {profile.accounts?.length>0&&<Panel title={fill(t('friends.theirAccounts'),{name})}><ul className="session-trade-list">{profile.accounts.map((a:Record<string,unknown>,i:number)=><li key={i}><div><strong>{String(a.name)}</strong><small>{String(a.stage??a.type??'')}</small></div>{a.size!==null&&<span className="muted">{money(Number(a.size))}</span>}</li>)}</ul></Panel>}
  {profile.calendar?.length>0&&<Panel title={fill(t('friends.theirCalendar'),{name})}><div className="mini-calendar">{profile.calendar.map((d:Record<string,unknown>)=><span key={String(d.date)} className={Number(d.netR??d.usd)>=0?'up':'down'} title={String(d.date)}>{String(d.date).slice(8)}<small>{d.netR===null?'—':`${formatR(Number(d.netR))}`}</small></span>)}</div></Panel>}
 </>;
}
