'use client';
/** /comunidad (Tus comunidades + Descubrir, with search) and /comunidad/inicio (Mi comunidad). */
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Search} from 'lucide-react';
import {Button,ErrorMessage,PageHeading} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage} from '@/lib/i18n';
import {fill} from '@/lib/message-format';
import {CommunityIcon,communityDescription,communityName,membersLabel} from './parts';
import {PostList,errorText} from './posts';
import type {CommunitySummary} from '@/types/community';

function useDirectory(query:string){
 const [items,setItems]=useState<CommunitySummary[]|null>(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;const timer=setTimeout(()=>{api<{items:CommunitySummary[]}>(`/api/community/communities?q=${encodeURIComponent(query)}`).then(r=>{if(live)setItems(r.items);}).catch(e=>{if(live)setError(message(e));});},query?250:0);
  return ()=>{live=false;clearTimeout(timer);};},[query]);
 return {items,setItems,error};
}

function CommunityTile({c,onChange}:{c:CommunitySummary;onChange:(next:CommunitySummary)=>void}){
 const {t,language}=useLanguage(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function toggle(){setBusy(true);setError('');try{const r=await api<{joined:boolean;members:number}>(`/api/community/c/${c.slug}/membership`,{method:'POST',body:JSON.stringify({join:!c.joined})});onChange({...c,...r});}
  catch(e){setError(errorText(e,t));}finally{setBusy(false);}}
 return <li className="ch-tile"><CommunityIcon icon={c.icon}/><div className="ch-tile-text"><Link className="ch-tile-name" href={`/comunidad/${c.slug}`}>{communityName(c,language)}</Link>
   <p>{communityDescription(c,language)}</p><span className="muted small">{membersLabel(c.members,t)}</span><ErrorMessage error={error}/></div>
  <Button variant={c.joined?'secondary':'primary'} loading={busy} onClick={()=>void toggle()} aria-label={`${t(c.joined?'ch.leave':'ch.join')}: ${communityName(c,language)}`}>{t(c.joined?'ch.leave':'ch.join')}</Button></li>;
}

export function CommunityDirectory(){
 const {t}=useLanguage(),[q,setQ]=useState(''),{items,setItems,error}=useDirectory(q.trim());
 const update=(next:CommunitySummary)=>setItems(v=>v?.map(x=>x.id===next.id?next:x)??v);
 const yours=items?.filter(c=>c.joined)??[],discover=items?.filter(c=>!c.joined)??[];
 return <>
  <PageHeading eyebrow={t('ch.eyebrow')} title={t('ch.title')} description={t('ch.description')} actions={<Link className="button secondary" href="/comunidad/inicio">{t('ch.home')}</Link>}/>
  <label className="ch-search"><Search size={16} aria-hidden="true"/><span className="sr-only">{t('ch.search')}</span><input type="search" value={q} placeholder={t('ch.searchPlaceholder')} aria-label={t('ch.search')} maxLength={60} onChange={e=>setQ(e.target.value)}/></label>
  <ErrorMessage error={error}/>
  {!items?<p className="table-status" role="status">{t('ch.loading')}</p>:q.trim()&&!items.length?<p className="ch-empty">{fill(t('ch.noResults'),{q:q.trim()})}</p>:<>
   <section className="ch-section" aria-labelledby="ch-yours"><h2 id="ch-yours">{t('ch.yours')}</h2>{yours.length?<ul className="ch-tiles">{yours.map(c=><CommunityTile key={c.id} c={c} onChange={update}/>)}</ul>:<p className="muted">{t('ch.noneJoined')}</p>}</section>
   {discover.length>0&&<section className="ch-section" aria-labelledby="ch-discover"><h2 id="ch-discover">{t('ch.discover')}</h2><ul className="ch-tiles">{discover.map(c=><CommunityTile key={c.id} c={c} onChange={update}/>)}</ul></section>}
  </>}
 </>;
}

export function HomeFeed(){
 const {t}=useLanguage(),{items,setItems}=useDirectory('');
 const suggestions=(items??[]).filter(c=>!c.joined).slice(0,3);
 const empty=<div className="ch-home-empty"><h2>{t('ch.homeEmpty')}</h2><p className="muted">{t('ch.homeEmptyText')}</p>
  <ul className="ch-tiles">{suggestions.map(c=><CommunityTile key={c.id} c={c} onChange={next=>setItems(v=>v?.map(x=>x.id===next.id?next:x)??v)}/>)}</ul></div>;
 const joined=(items??[]).filter(c=>c.joined).length;
 return <>
  <PageHeading eyebrow={t('ch.eyebrow')} title={t('ch.home')} description={t('ch.homeDescription')} actions={<Link className="button secondary" href="/comunidad">{t('ch.directory')}</Link>}/>
  <PostList key={joined} params={{scope:'home',kind:'post',sort:'recent'}} showCommunity empty={empty}/>
 </>;
}
