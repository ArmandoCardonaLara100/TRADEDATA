import 'server-only';
import {supabaseAdmin} from './supabase-admin';
import {supabaseServer} from '../supabase/server';
import {fetchFmpCalendar} from '../economic-provider';
import type {EconomicEvent} from '../analytics/economic';

/**
 * Cached economic calendar. Reads go through the signed-in user's client
 * (RLS: read-only). Refreshes use the server key, only from this module,
 * and at most once per range per `maxAgeMinutes`.
 */
const PROVIDER='fmp';
const inflight=new Map<string,Promise<void>>();
export type CalendarStatus='ok'|'stale'|'unavailable';

async function refresh(from:string,to:string){
 const events=await fetchFmpCalendar(from,to),db=supabaseAdmin();
 for(let i=0;i<events.length;i+=500){
  const chunk=events.slice(i,i+500).map(e=>({id:e.id,provider:e.provider,starts_at:e.startsAt,country:e.country,currency:e.currency,event:e.event,impact:e.impact,
   actual:e.actual,forecast:e.forecast,previous:e.previous,unit:e.unit,direction:e.direction,updated_at:new Date().toISOString()}));
  const {error}=await db.from('economic_events').upsert(chunk);if(error)throw new Error(`Calendar cache write failed: ${error.code}`);
 }
 const {error}=await db.from('economic_calendar_fetches').upsert({provider:PROVIDER,range_start:from,range_end:to,fetched_at:new Date().toISOString()});
 if(error)throw new Error(`Calendar fetch log failed: ${error.code}`);
}

/** Make sure [from, to] (UTC dates) was fetched within maxAgeMinutes. Never throws. */
export async function ensureCalendar(from:string,to:string,maxAgeMinutes:number):Promise<{status:CalendarStatus;fetchedAt:string|null}>{
 let fetchedAt:string|null=null;
 try{
  const db=supabaseAdmin(),{data}=await db.from('economic_calendar_fetches').select('fetched_at').eq('provider',PROVIDER).eq('range_start',from).eq('range_end',to).maybeSingle();
  fetchedAt=data?.fetched_at??null;
  if(fetchedAt&&Date.now()-new Date(fetchedAt).getTime()<maxAgeMinutes*60_000)return {status:'ok',fetchedAt};
  const key=`${from}|${to}`;
  if(!inflight.has(key))inflight.set(key,refresh(from,to).finally(()=>inflight.delete(key)));
  await inflight.get(key);
  return {status:'ok',fetchedAt:new Date().toISOString()};
 }catch(error){
  console.error('Economic calendar refresh failed:',error instanceof Error?error.message:'unknown');
  return {status:fetchedAt?'stale':'unavailable',fetchedAt};
 }
}

/** Events between two UTC instants, read with the user's own session. */
export async function readEvents(fromIso:string,toIso:string,currencies?:string[]):Promise<EconomicEvent[]>{
 const db=await supabaseServer();
 let query=db.from('economic_events').select('*').gte('starts_at',fromIso).lt('starts_at',toIso).order('starts_at').limit(5000);
 if(currencies?.length)query=query.in('currency',currencies);
 const {data,error}=await query;
 if(error)throw new Error(`Calendar read failed: ${error.code}`);
 return (data||[]).map(r=>({id:r.id,startsAt:new Date(r.starts_at).toISOString(),country:r.country,currency:r.currency,event:r.event,impact:r.impact as EconomicEvent['impact'],
  actual:r.actual,forecast:r.forecast,previous:r.previous,unit:r.unit,direction:(r.direction as EconomicEvent['direction'])??null}));
}
