'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Panel,Button} from '@/components/ui';
import {api,message} from '@/lib/client';
import {useLanguage} from '@/lib/i18n';

type Person={id:string;name:string;username:string|null;mutual:boolean};
/**
 * Seguir / Amigos (spec 4.2.4). Following is one-way; "Amigos" means both follow each other. Accepted friendships
 * were turned into mutual follows (the friendship and its permissions stay as they are).
 */
export function Connections(){
 const {t}=useLanguage(),[data,setData]=useState<{following:Person[];followers:Person[]}|null>(null),[tab,setTab]=useState<'following'|'followers'>('following'),[error,setError]=useState('');
 const load=()=>api<{following:Person[];followers:Person[]}>('/api/community/connections').then(setData).catch(e=>setError(message(e)));
 useEffect(()=>{void load();},[]);
 async function unfollow(p:Person){try{await api('/api/community/follow',{method:'POST',body:JSON.stringify({userId:p.id,follow:false})});await load();}catch(e){setError(message(e));}}
 const list=data?data[tab]:[];
 return <Panel title={t('cm.connections')}>
  <div className="panel-body connections">
   <div className="segmented" role="tablist" aria-label={t('cm.connections')}>{(['following','followers'] as const).map(k=><button key={k} type="button" role="tab" aria-selected={tab===k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{t(k==='following'?'cm.followingList':'cm.followersList')} · {data?data[k].length:'…'}</button>)}</div>
   {error&&<p className="error-text">{error}</p>}
   {data&&(list.length?<ul className="people-list">{list.map(p=><li key={p.id}>
    <span>{p.username?<Link className="text-link" href={`/@${p.username}`}>{p.name}</Link>:p.name}{p.mutual&&<span className="tag strong friend-tag">{t('cm.friends')}</span>}</span>
    {tab==='following'&&<Button variant="secondary" onClick={()=>void unfollow(p)}>{t('cm.unfollow')}</Button>}</li>)}</ul>:<p className="muted">{t('cm.none')}</p>)}
  </div>
 </Panel>;
}
