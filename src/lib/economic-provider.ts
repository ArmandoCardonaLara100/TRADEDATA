import {createHash} from 'node:crypto';
import type {EconomicEvent,Impact} from './analytics/economic';

/**
 * Provider adapters for the economic calendar. Only licensed APIs; never
 * scraping. FMP is the default because the app already holds an FMP key.
 * A provider returns UTC instants and normalized fields; it does not report
 * whether an actual is better or worse, so `direction` stays null.
 */
export interface StoredEvent extends EconomicEvent {provider:string}
const text=(value:unknown)=>value===null||value===undefined||value===''?null:String(value).slice(0,40);
const impactOf=(value:unknown):Impact=>{const v=String(value||'').toLowerCase();return v==='high'?'high':v==='medium'?'medium':'low';};

export function normalizeFmpEvent(raw:unknown):StoredEvent|null{
 const r=raw as Record<string,unknown>;
 if(!r||typeof r!=='object')return null;
 const date=typeof r.date==='string'?r.date.trim():'',event=typeof r.event==='string'?r.event.trim().slice(0,300):'';
 if(!event||!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(date))return null;
 const startsAt=new Date(`${date.replace(' ','T').slice(0,19)}Z`);
 if(Number.isNaN(startsAt.getTime()))return null;
 const currency=String(r.currency||'').toUpperCase().replace(/[^A-Z]/g,'').slice(0,4),country=String(r.country||'').toUpperCase().slice(0,10);
 const id=`fmp:${createHash('sha1').update(`${startsAt.toISOString()}|${country}|${currency}|${event}`).digest('hex').slice(0,24)}`;
 return {id,provider:'fmp',startsAt:startsAt.toISOString(),country,currency,event,impact:impactOf(r.impact),
  actual:text(r.actual),forecast:text(r.estimate),previous:text(r.previous),unit:text(r.unit)?.slice(0,20)??null,direction:null};
}

/** FMP allows up to ~3 months per request; callers pass short ranges. */
export async function fetchFmpCalendar(from:string,to:string):Promise<StoredEvent[]>{
 const key=process.env.FMP_API_KEY?.trim();
 if(!key)throw new Error('FMP_API_KEY is not configured.');
 const url=`https://financialmodelingprep.com/stable/economic-calendar?${new URLSearchParams({from,to,apikey:key})}`;
 const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw new Error(`Economic calendar provider returned ${response.status}.`);
 const body=await response.json();
 if(!Array.isArray(body))throw new Error('Economic calendar provider returned an unexpected payload.');
 const unique=new Map<string,StoredEvent>();
 for(const row of body.slice(0,20000)){const event=normalizeFmpEvent(row);if(event)unique.set(event.id,event);}
 return [...unique.values()];
}
