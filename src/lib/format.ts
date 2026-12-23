/**
 * The one place the interface formats numbers, money, percentages, R and dates (redesign step 3).
 *
 * Locale: the app's language, never the browser's — Spanish es-MX, English en-US. The language
 * provider calls setFormatLanguage() on every render, so a language change re-formats without a reload.
 * Formatting is display only: stored values, CSV/Excel exports and API payloads keep their raw forms.
 *
 * Rules: negative numbers use the true minus sign (−), and a value that rounds to zero has no sign (never "−0.0"); P&L always carries a sign (+ / −);
 * percentages have exactly one decimal and a space before % ("75.0 %"); R has one decimal and a
 * space before R ("+1.0 R"); dates read "3 nov 2026" / "Nov 3, 2026".
 */
export type UiLanguage='es'|'en';
let current:UiLanguage='es';
export const setFormatLanguage=(language:UiLanguage)=>{current=language;};
export const formatLanguage=()=>current;
export const formatLocale=(language:UiLanguage=current)=>language==='es'?'es-MX':'en-US';

export const MINUS='−';
const NBSP=' ';
/** Intl writes negatives with a hyphen; the interface uses the minus sign. */
const minus=(text:string)=>text.replace(/^-|(?<=[\s(])-|-(?=[\d$€£])/g,MINUS);

const numberFormats=new Map<string,Intl.NumberFormat>();
function nf(locale:string,options:Intl.NumberFormatOptions){
 const key=`${locale}|${JSON.stringify(options)}`;let f=numberFormats.get(key);
 if(!f){f=new Intl.NumberFormat(locale,options);numberFormats.set(key,f);}return f;
}

/** Currency amount ("$6,900.00", "−$250.00"). 'PCT' shows % of starting balance (friend views without amounts). */
export const money=(value:number|null,currency='USD')=>{
 if(value===null||!Number.isFinite(value))return '—';
 if(currency==='PCT')return percent(value);
 const locale=formatLocale();
 // es-MX would write "USD 6,900.00": the narrow symbol keeps "$6,900.00" in both languages.
 return minus(nf(locale,{style:'currency',currency,currencyDisplay:locale==='es-MX'?'narrowSymbol':'symbol',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'negative'}).format(value));
};
/** A chart axis in money, without cents: "−$400", "$6,900", "$12.5K" (compact from 10,000). 'PCT' axes show %. */
export const axisMoney=(value:number,currency='USD')=>{
 if(!Number.isFinite(value))return '';
 if(currency==='PCT')return percent(value);
 const locale=formatLocale(),big=Math.abs(value)>=10000;
 return minus(nf(locale,{style:'currency',currency,currencyDisplay:locale==='es-MX'?'narrowSymbol':'symbol',notation:big?'compact':'standard',maximumFractionDigits:big?1:0}).format(value));
};
/** A calendar month ("2026-11") as "nov 2026" / "Nov 2026"; anything else is returned unchanged. */
export const formatMonth=(value:string)=>/^\d{4}-\d{2}$/.test(value)?df(formatLocale(),{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${value}-15T12:00:00Z`)).replace(/\.(?=\s|$)/g,''):value;
/** Money with a chosen number of decimals ("$1,356", "−$100", "$1,356.40"): headline figures and equations. */
export const moneyDigits=(value:number|null,currency='USD',digits=0)=>{
 if(value===null||!Number.isFinite(value))return '—';
 const locale=formatLocale();
 const rounded=Math.round(value*10**digits)/10**digits||0;
 return minus(nf(locale,{style:'currency',currency,currencyDisplay:locale==='es-MX'?'narrowSymbol':'symbol',minimumFractionDigits:digits,maximumFractionDigits:digits}).format(rounded));
};
/** Signed money with a chosen number of decimals ("+$826", "−$100"); a value that rounds to zero is unsigned. */
export const signedMoneyDigits=(value:number,currency='USD',digits=0)=>{const rounded=Math.round(value*10**digits)/10**digits||0;return `${rounded>0?'+':''}${moneyDigits(rounded,currency,digits)}`;};
/**
 * A probability given as a proportion (0.683 → "68.3 %"). Below 0.1 % it keeps two decimals ("0.04 %"), and a
 * value that is not zero but below 0.005 % reads "< 0.01 %", so a real chance never shows as "0.0 %".
 */
export const probability=(p:number|null)=>{
 if(p===null||!Number.isFinite(p))return '—';
 const v=Math.max(0,Math.min(1,p))*100;
 if(v===0)return percent(0);
 if(v<0.005)return `<${NBSP}${number(0.01,2,2)}${NBSP}%`;
 if(v<0.1)return `${number(v,2,2)}${NBSP}%`;
 // Just under 100 %: never show a certainty the simulation did not find.
 if(v<100&&v>=99.95)return `>${NBSP}${number(99.9,1,1)}${NBSP}%`;
 return percent(v);
};
/** Percentage points, one decimal, always signed with + or the minus sign ("+33.1", "−4.0"); zero is "0.0". */
export const signedPoints=(value:number)=>{const r=Math.round(value*10)/10;return r===0?number(0,1,1):`${r>0?'+':''}${number(r,1,1)}`;};
/** P&L: always signed ("+$500.00", "−$250.00"); zero stays unsigned (break-even). */
export const signedMoney=(value:number,currency='USD')=>`${value>0?'+':''}${money(value,currency)}`;
/** A plain number in the app's locale ("2,634.10", "12,500", "−109"). */
export const number=(value:number|null,digits=2,minimumDigits=0)=>value===null||!Number.isFinite(value)?'—':minus(nf(formatLocale(),{minimumFractionDigits:minimumDigits,maximumFractionDigits:digits,signDisplay:'negative'}).format(value));
/** A value already in percent units, always one decimal: 75 → "75.0 %", −4.2 → "−4.2 %". (The second argument is kept for older callers and ignored.) */
export const percent=(value:number|null,_digits?:number)=>value===null||!Number.isFinite(value)?'—':`${number(value,1,1)}${NBSP}%`;
/** A chart axis in percent units, no forced decimal: −18 → "−18 %", 2.5 → "2.5 %". */
export const axisPercent=(value:number)=>Number.isFinite(value)?`${number(value,1,0)}${NBSP}%`:'';
/** Signed percentage for results: "+12.5 %", "−4.2 %". */
export const signedPercent=(value:number|null)=>value===null||!Number.isFinite(value)?'—':`${value>0?'+':''}${percent(value)}`;
/** R multiple, one decimal, signed: "+1.0 R", "−0.5 R"; `signed:false` for planned R ("2.0 R"). */
export const formatR=(value:number|null|undefined,{signed=true}:{signed?:boolean}={})=>{
 if(value===null||value===undefined||!Number.isFinite(value))return '—';
 const text=number(Math.abs(value),1,1),sign=value<0?MINUS:signed&&value>0?'+':'';
 return `${sign}${text}${NBSP}R`;
};

const dateFormats=new Map<string,Intl.DateTimeFormat>();
function df(locale:string,options:Intl.DateTimeFormatOptions){
 const key=`${locale}|${JSON.stringify(options)}`;let f=dateFormats.get(key);
 if(!f){f=new Intl.DateTimeFormat(locale,options);dateFormats.set(key,f);}return f;
}
const DATE_ONLY=/^\d{4}-\d{2}-\d{2}$/;
/**
 * A date for the interface: "3 nov 2026" / "Nov 3, 2026". A date-only value ("2026-11-03") is a
 * calendar day and is shown as that day (no timezone shift). A timestamp is shown in `timeZone`
 * (default: the viewer's), as the app already did.
 */
export function formatDate(value:string|Date|null|undefined,{timeZone,withTime=false}:{timeZone?:string;withTime?:boolean}={}){
 if(!value)return '—';
 const dateOnly=typeof value==='string'&&DATE_ONLY.test(value);
 const date=typeof value==='string'?new Date(dateOnly?`${value}T12:00:00Z`:value):value;
 if(Number.isNaN(date.getTime()))return typeof value==='string'?value:'—';
 const options:Intl.DateTimeFormatOptions={day:'numeric',month:'short',year:'numeric',...(dateOnly?{timeZone:'UTC'}:timeZone?{timeZone}:{}),...(withTime&&!dateOnly?{hour:'2-digit',minute:'2-digit',hour12:false}:{})};
 return df(formatLocale(),options).format(date).replace(/\.(?=\s|,|$)/g,'');
}
/** "3–28 nov 2026" / "Nov 3–28, 2026" (and the full form when months or years differ). */
export function formatDateRange(from:string|null|undefined,to:string|null|undefined){
 if(!from||!to)return formatDate(from||to);
 if(from===to)return formatDate(from);
 const a=new Date(`${from.slice(0,10)}T12:00:00Z`),b=new Date(`${to.slice(0,10)}T12:00:00Z`);
 if(Number.isNaN(a.getTime())||Number.isNaN(b.getTime()))return `${formatDate(from)} – ${formatDate(to)}`;
 if(a.getUTCFullYear()!==b.getUTCFullYear()||a.getUTCMonth()!==b.getUTCMonth())return `${formatDate(from.slice(0,10))} – ${formatDate(to.slice(0,10))}`;
 const month=df(formatLocale(),{month:'short',timeZone:'UTC'}).format(a).replace(/\.$/,''),year=a.getUTCFullYear(),d1=a.getUTCDate(),d2=b.getUTCDate();
 return current==='es'?`${d1}–${d2} ${month} ${year}`:`${month} ${d1}–${d2}, ${year}`;
}

/** ICU plural category in the app's language: plural(1) → 'one', plural(2) → 'other'. */
export const pluralCategory=(count:number)=>new Intl.PluralRules(formatLocale()).select(count);
/** Picks the right form: plural(1,{one:'1 operación',other:'{count} operaciones'}). "{count}" is filled in. */
export function plural(count:number,forms:{one:string;other:string}){
 const form=pluralCategory(count)==='one'?forms.one:forms.other;
 return form.replace('{count}',number(count,0));
}
