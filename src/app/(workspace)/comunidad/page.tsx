import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {hasCommunityBeta} from '@/lib/server/community-hub';
import {CommunityDirectory} from '@/features/community-hub/directory';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Comunidades',robots:{index:false,follow:false}};
/** Closed beta: without community_beta this route does not exist (404, decided on the server). */
export default async function Page(){if(!await hasCommunityBeta())notFound();return <CommunityDirectory/>;}
