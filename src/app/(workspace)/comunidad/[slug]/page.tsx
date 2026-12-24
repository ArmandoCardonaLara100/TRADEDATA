import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {detail} from '@/lib/server/community-hub';
import {CommunityView} from '@/features/community-hub/community-view';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Comunidad',robots:{index:false,follow:false}};
/** Without the beta, or for an unknown community, the database answers "not found" and this is a 404. */
export default async function Page({params}:{params:Promise<{slug:string}>}){
 const {slug}=await params;if(!/^[a-z0-9-]{2,40}$/.test(slug))notFound();
 const initial=await detail(slug).catch(()=>null);if(!initial)notFound();
 return <CommunityView initial={initial}/>;
}
