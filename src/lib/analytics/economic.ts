/**
 * Economic calendar helpers shared by the agenda, the premarket, the live
 * session and reminders. Events are stored in UTC and shown in the user's
 * IANA timezone; journal trades are wall-clock local times.
 */
export type Impact='low'|'medium'|'high';
export interface EconomicEvent {
 id:string;startsAt:string;country:string;currency:string;event:string;impact:Impact;
 actual:string|null;forecast:string|null;previous:string|null;unit:string|null;direction:'better'|'worse'|null;
}
export interface LocalEvent extends EconomicEvent {date:string;time:string}

const INDEX_CURRENCY:Record<string,string>={NAS100:'USD',NDX:'USD',US100:'USD',US30:'USD',DJ30:'USD',SPX500:'USD',US500:'USD',SPX:'USD',US2000:'USD',
 GER40:'EUR',DE40:'EUR',GER30:'EUR',DAX:'EUR',EU50:'EUR',FRA40:'EUR',ESP35:'EUR',UK100:'GBP',FTSE:'GBP',JP225:'JPY',NIKKEI:'JPY',AUS200:'AUD',HK50:'HKD',
 USOIL:'USD',WTI:'USD',UKOIL:'USD',BRENT:'USD',XTIUSD:'USD',XBRUSD:'USD',NATGAS:'USD'};
const CURRENCIES=new Set(['USD','EUR','GBP','JPY','CHF','CAD','AUD','NZD','CNY','CNH','HKD','SGD','SEK','NOK','DKK','MXN','ZAR','TRY','PLN']);
/** Currencies whose news moves an instrument: XAUUSD → USD, GBPUSD → GBP + USD, NAS100 → USD. */
export function instrumentCurrencies(symbol:string):string[]{
 const s=symbol.split('.')[0].toUpperCase().replace(/[^A-Z0-9]/g,'');
 if(INDEX_CURRENCY[s])return [INDEX_CURRENCY[s]];
 if(/^X(AU|AG|PT|PD)[A-Z]{3}$/.test(s))return [s.slice(3)].filter(c=>CURRENCIES.has(c));
 if(/^(BTC|ETH|SOL|XRP|LTC)(USD|USDT|EUR)$/.test(s))return [s.endsWith('EUR')?'EUR':'USD'];
 if(/^[A-Z]{6}$/.test(s))return [s.slice(0,3),s.slice(3)].filter(c=>CURRENCIES.has(c)).map(c=>c==='CNH'?'CNY':c);
 return [];
}
export function currenciesFor(symbols:string[]){return [...new Set(symbols.flatMap(instrumentCurrencies))].sort();}

export type EventType='nfp'|'cpi'|'fomc'|'ism'|'gdp'|'retail'|'jobless'|'pmi';
const TYPES:[EventType,RegExp][]=[
 ['nfp',/non[- ]?farm|nfp/i],['fomc',/fomc|fed(eral)? (funds|interest)|interest rate decision/i],['cpi',/\bcpi\b|consumer price/i],
 ['ism',/\bism\b/i],['gdp',/\bgdp\b|gross domestic/i],['retail',/retail sales/i],['jobless',/jobless|initial claims|unemployment claims/i],['pmi',/\bpmi\b/i],
];
/** Coarse type of an event name, for "how you trade on NFP days". */
export function eventType(name:string):EventType|null{for(const [type,pattern] of TYPES)if(pattern.test(name))return type;return null;}

const formatterCache=new Map<string,Intl.DateTimeFormat>();
/** Local date and time of a UTC instant in an IANA timezone (invalid zones fall back to UTC). */
export function localParts(iso:string,timeZone:string){
 let f=formatterCache.get(timeZone);
 if(!f){try{f=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});}catch{f=new Intl.DateTimeFormat('en-CA',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});}formatterCache.set(timeZone,f);}
 const parts=Object.fromEntries(f.formatToParts(new Date(iso)).map(p=>[p.type,p.value]));
 return {date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`};
}
export function toLocal(events:EconomicEvent[],timeZone:string):LocalEvent[]{
 return events.map(e=>({...e,...localParts(e.startsAt,timeZone)})).sort((a,b)=>a.startsAt.localeCompare(b.startsAt)||a.currency.localeCompare(b.currency));
}
export function validTimeZone(value:unknown):value is string{
 if(typeof value!=='string'||!value||value.length>64)return false;
 try{new Intl.DateTimeFormat('en',{timeZone:value});return true;}catch{return false;}
}
/** Monday of the week containing a date-only string. */
export function weekStart(date:string){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);}
export function addDays(date:string,days:number){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}

const minutes=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
/** Trades entered within ±buffer minutes of a high-impact event on their currencies (same local day). */
export function newsWindowHits(trades:{id:string;date:string|null;tradeTime:string|null;symbol:string}[],events:LocalEvent[],bufferMin:number){
 const high=events.filter(e=>e.impact==='high');
 return trades.flatMap(trade=>{
  if(!trade.date||!trade.tradeTime)return [];
  const currencies=instrumentCurrencies(trade.symbol),at=minutes(trade.tradeTime);
  const event=high.find(e=>e.date===trade.date&&currencies.includes(e.currency)&&Math.abs(minutes(e.time)-at)<=bufferMin);
  return event?[{tradeId:trade.id,event}]:[];
 });
}

/**
 * How the user trades on days with each type of high-impact event, and on
 * days without any, within the period the calendar covers (from `from`).
 */
export function newsHistory(units:{date:string|null;r:number|null;usd:number}[],events:LocalEvent[],currencies:string[],from:string){
 const relevant=events.filter(e=>e.impact==='high'&&(!currencies.length||currencies.includes(e.currency)));
 const daysByType=new Map<EventType,Set<string>>(),newsDays=new Set(relevant.map(e=>e.date));
 for(const e of relevant){const type=eventType(e.event);if(!type)continue;const set=daysByType.get(type)||new Set<string>();set.add(e.date);daysByType.set(type,set);}
 const summarize=(match:(date:string)=>boolean)=>{const list=units.filter(u=>u.date&&match(u.date)),withR=list.filter(u=>u.r!==null);
  return {ideas:list.length,netR:withR.length?Number(withR.reduce((s,u)=>s+u.r!,0).toFixed(4)):null,netUsd:Number(list.reduce((s,u)=>s+u.usd,0).toFixed(2))};};
 return {
  types:[...daysByType.entries()].map(([type,days])=>({type,days:days.size,...summarize(d=>days.has(d)&&d>=from)})).filter(t=>t.ideas>0).sort((a,b)=>b.ideas-a.ideas),
  quiet:summarize(d=>!newsDays.has(d)&&d>=from),
 };
}

/** Next high-impact event at or after `nowIso` on the given currencies. */
export function nextHighImpact(events:LocalEvent[],currencies:string[],nowIso:string){
 return events.find(e=>e.impact==='high'&&e.startsAt>=nowIso&&(!currencies.length||currencies.includes(e.currency)))??null;
}
