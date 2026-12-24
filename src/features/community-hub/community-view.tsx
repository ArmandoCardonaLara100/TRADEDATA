'use client';
/** /comunidad/{slug}: header with Unirme/Salir, and the four tabs (Publicaciones, Foro, Miembros, Reglas). */
import {useCallback,useEffect,useRef,useState,type KeyboardEvent} from 'react';
import Link from 'next/link';
import {BadgeCheck} from 'lucide-react';
import {Button,ErrorMessage,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {RULES} from '@/lib/community/rules';
import {Avatar,CommunityIcon,communityName,membersLabel} from './parts';
import {PostComposer,PostList,errorText} from './posts';
import {Forum} from './forum';
import type {CommunityDetail,CommunityMember} from '@/types/community';

const TABS=['posts','forum','members','rules'] as const;type Tab=typeof TABS[number];

export function CommunityView({initial}:{initial:CommunityDetail}){
 const {t,language}=useLanguage(),[d,setD]=useState(initial),[tab,setTab]=useState<Tab>('posts'),[focus,setFocus]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const refs=useRef<(HTMLButtonElement|null)[]>([]);
 useEffect(()=>{const q=new URLSearchParams(window.location.search),post=q.get('post'),view=q.get('tab');if(post)setFocus(post);if(view&&TABS.includes(view as Tab))setTab(view as Tab);
  if(post&&!view)api<{kind:string}>(`/api/community/posts/${post}`).then(p=>{if(p.kind==='thread')setTab('forum');}).catch(()=>null);},[]);
 const choose=(next:Tab)=>{setTab(next);const url=new URL(window.location.href);url.searchParams.set('tab',next);url.searchParams.delete('post');window.history.replaceState(window.history.state,'',url);};
 const onKey=(e:KeyboardEvent,i:number)=>{const dir=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(!dir)return;e.preventDefault();const n=(i+dir+TABS.length)%TABS.length;choose(TABS[n]);refs.current[n]?.focus();};
 async function membership(join:boolean){setBusy(true);setError('');try{const r=await api<{joined:boolean;members:number}>(`/api/community/c/${d.slug}/membership`,{method:'POST',body:JSON.stringify({join})});setD(v=>({...v,...r}));}
  catch(e){setError(errorText(e,t));}finally{setBusy(false);}}
 return <div className="ch-page">
  <header className="ch-hero"><CommunityIcon icon={d.icon} size={26}/>
   <div className="ch-hero-text"><span className="eyebrow">{t('ch.eyebrow')}</span><h1>{communityName(d,language)}</h1><p>{language==='en'?d.descriptionEn:d.descriptionEs}</p><span className="muted small">{membersLabel(d.members,t)}</span></div>
   <div className="ch-hero-actions"><Link className="text-link" href="/comunidad">{t('ch.directory')}</Link>
    {d.joined?<Button variant="secondary" loading={busy} onClick={()=>void membership(false)}>{t('ch.leave')}</Button>:<Button loading={busy} disabled={d.suspended} onClick={()=>void membership(true)}>{t('ch.join')}</Button>}</div>
  </header>
  <ErrorMessage error={error}/>
  <div className="settings-tabs ch-tabs" role="tablist" aria-label={t('ch.tabs')}>
   {TABS.map((id,i)=><button key={id} ref={el=>{refs.current[i]=el;}} type="button" role="tab" id={`ch-tab-${id}`} aria-controls={`ch-panel-${id}`} aria-selected={tab===id} tabIndex={tab===id?0:-1} className={tab===id?'active':''} onKeyDown={e=>onKey(e,i)} onClick={()=>choose(id)}>{t(`ch.tab.${id}` as MessageKey)}</button>)}
  </div>
  <div role="tabpanel" id={`ch-panel-${tab}`} aria-labelledby={`ch-tab-${tab}`} className="ch-panel">
   {tab==='posts'&&<Posts d={d} focus={focus}/>}
   {tab==='forum'&&<Forum key={d.joined?'j':'n'} detail={d} focus={focus}/>}
   {tab==='members'&&<Members slug={d.slug}/>}
   {tab==='rules'&&<Rules d={d}/>}
  </div>
 </div>;
}

function Posts({d,focus}:{d:CommunityDetail;focus:string|null}){
 const {t}=useLanguage(),[sort,setSort]=useState<'recent'|'top'>('recent');
 return <>
  <div className="ch-toolbar"><fieldset className="segmented-field"><legend>{t('ch.sort')}</legend><div className="segmented" role="radiogroup" aria-label={t('ch.sort')}>
   {(['recent','top'] as const).map(x=><button key={x} type="button" role="radio" aria-checked={sort===x} className={sort===x?'active':''} onClick={()=>setSort(x)}>{t(`ch.sort.${x}` as MessageKey)}</button>)}</div></fieldset>
   {sort==='top'&&<span className="muted small">{t('ch.topHint')}</span>}</div>
  <PostList key={`${d.joined}-${sort}`} params={{scope:'community',slug:d.slug,kind:'post',sort}} focus={focus} composer={onPosted=><PostComposer detail={d} onPosted={onPosted}/>}/>
 </>;
}

function Members({slug}:{slug:string}){
 const {t}=useLanguage(),[items,setItems]=useState<CommunityMember[]|null>(null),[total,setTotal]=useState(0),[error,setError]=useState(''),[more,setMore]=useState(false);
 const load=useCallback(async(offset=0)=>{try{const r=await api<{total:number;items:CommunityMember[]}>(`/api/community/c/${slug}/members?offset=${offset}`);setTotal(r.total);setItems(v=>offset&&v?[...v,...r.items]:r.items);setMore(r.items.length===30);}catch(e){setError(message(e));}},[slug]);
 useEffect(()=>{void load();},[load]);
 return <Panel title={t('ch.membersTitle')}><p className="muted small">{fill(t('ch.membersNote'),{total})}</p><ErrorMessage error={error}/>
  {!items?<p className="table-status">{t('ch.loading')}</p>:!items.length?<p className="ch-empty">{t('ch.membersEmpty')}</p>:<ul className="ch-members">{items.map(m=><li key={m.id}>
   <Avatar author={m}/><span className="ch-member-name">{m.username?<Link className="text-link" href={`/@${m.username}`}>@{m.username}</Link>:<strong>{m.name}</strong>}{m.me&&<span className="tag">{t('ch.you')}</span>}
   {m.verified&&<span className="ch-badge"><BadgeCheck size={14}/>{t('ch.verified')}</span>}</span></li>)}</ul>}
  {more&&<div className="ch-more"><Button variant="secondary" onClick={()=>void load(items?.length??0)}>{t('ch.loadMore')}</Button></div>}
 </Panel>;
}

/** The global rules come from the same source as /comunidad/reglas; a community only adds its own. */
function Rules({d}:{d:CommunityDetail}){
 const {t,language}=useLanguage(),own=language==='en'?d.rulesEn:d.rulesEs;
 return <div className="ch-rules">
  <Panel title={t('ch.rulesGlobal')}><p className="muted small">{t('ch.rulesGlobalText')}</p><ol className="rules-list">{RULES[language==='en'?'en':'es'].map((r,i)=><li key={i}>{r}</li>)}</ol>
   <Link className="text-link" href="/comunidad/reglas">{t('ch.rulesOpen')}</Link></Panel>
  <Panel title={t('ch.rulesSpecific')}>{own?<p className="ch-body">{own}</p>:<p className="muted">{t('ch.rulesNone')}</p>}</Panel>
 </div>;
}
