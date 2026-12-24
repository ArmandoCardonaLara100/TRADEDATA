import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {hasCommunityBeta} from '@/lib/server/community-hub';
import {HomeFeed} from '@/features/community-hub/directory';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Mi comunidad',robots:{index:false,follow:false}};
export default async function Page(){if(!await hasCommunityBeta())notFound();return <HomeFeed/>;}
