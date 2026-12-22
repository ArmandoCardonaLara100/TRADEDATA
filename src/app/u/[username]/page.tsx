import type {Metadata} from 'next';
import {supabaseServer} from '@/lib/supabase/server';
import {currentUser} from '@/lib/server/http';
import {verifiedProfileStats} from '@/lib/server/repository';
import {TraderProfile,type PublicProfile} from '@/features/community/trader-profile';

export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Perfil de trader | TradeData',robots:{index:false,follow:false}};

/**
 * /@usuario (rewritten to /u/usuario). public.public_profile decides with the viewer's own session: a private,
 * suspended, blocked or unknown profile is "unavailable" to everyone but its owner, and only allowed fields come back.
 */
export default async function Page({params}:{params:Promise<{username:string}>}){
 const {username}=await params,handle=decodeURIComponent(username).replace(/^@/,'').toLowerCase();
 if(!/^[a-z0-9_.]{3,30}$/.test(handle))return <TraderProfile profile={null} stats={null} signedIn={false}/>;
 const viewer=await currentUser().catch(()=>null),db=await supabaseServer();
 const {data,error}=await (db.rpc as unknown as (n:string,a:Record<string,unknown>)=>Promise<{data:PublicProfile|{status:'unavailable'}|null;error:unknown}>)('public_profile',{p_username:handle});
 const profile=!error&&data&&data.status==='ok'?data as PublicProfile:null;
 const stats=profile?await verifiedProfileStats(profile.id,new Date().toISOString().slice(0,10)).catch(()=>null):null;
 return <TraderProfile profile={profile} stats={stats as never} signedIn={Boolean(viewer)}/>;
}
