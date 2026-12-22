import type {Metadata} from 'next';
import {CommunityRules} from '@/features/community/community-rules';
export const metadata:Metadata={title:{absolute:'Reglas de la comunidad | TradeData'},robots:{index:true,follow:true}};
export default function Page(){return <CommunityRules/>;}
