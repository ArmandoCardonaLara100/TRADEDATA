'use client';
import {useCallback,useEffect,useState} from 'react';
import {api,message} from '@/lib/client';
import {localTradeDate} from '@/lib/trade-date';
import type {getCurrentSession} from '@/lib/server/repository';

export type SessionData=Awaited<ReturnType<typeof getCurrentSession>>;
export const OPEN_SESSION_MODAL='tradedata:open-session-modal';

/** Load the plan, open session and account limits; reload after every change. */
export function useSessionData(enabled=true){
 const [data,setData]=useState<SessionData|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{const next=await api<SessionData>(`/api/sessions/current?today=${localTradeDate()}`);setData(next);return next;}
  catch(e){setError(message(e));return null;}finally{setLoading(false);}
 },[]);
 useEffect(()=>{if(enabled)void load();},[enabled,load]);
 return {data,error,loading,reload:load};
}

export const localTime=()=>new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
export const marketLabel:Record<string,string>={asia:'Asia',london:'London',new_york:'New York'};
