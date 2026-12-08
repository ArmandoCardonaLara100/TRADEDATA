import {PostMarket} from '@/features/session/post-market';
export default async function Page({params}:{params:Promise<{id:string}>}){const {id}=await params;return <PostMarket key={id} id={id}/>;}
