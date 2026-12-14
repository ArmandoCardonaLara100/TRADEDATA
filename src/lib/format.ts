/** Currency amount. The pseudo-currency 'PCT' shows % of starting balance (friend views without amounts). */
export const money=(value:number|null,currency='USD')=>value===null?'—':currency==='PCT'?`${new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value)}%`:new Intl.NumberFormat('en-US',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
export const percent=(value:number|null,digits=2)=>value===null?'—':`${new Intl.NumberFormat('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(value)}%`;
export const number=(value:number|null,digits=2,minimumDigits=0)=>value===null?'—':new Intl.NumberFormat('en-US',{minimumFractionDigits:minimumDigits,maximumFractionDigits:digits}).format(value);
export const signedMoney=(value:number,currency='USD')=>`${value>0?'+':''}${money(value,currency)}`;

/**
 * Numbers in the app's language: Spanish "2634,10 · 1,5% · +2,0R", English "2,634.10 · 1.5% · +2.0R".
 * (Spanish groups thousands only from five digits: 12.345,00.) Formatting never changes the value.
 */
export type Lang='es'|'en';
const localeOf=(lang:Lang)=>lang==='es'?'es-ES':'en-US';
const CURRENCY_SIGN:Record<string,string>={USD:'$',EUR:'€',GBP:'£',MXN:'$'};
export const localNumber=(value:number|null|undefined,lang:Lang,{min=0,max=Math.max(min,8)}:{min?:number;max?:number}={})=>
 value===null||value===undefined||!Number.isFinite(value)?'—':value.toLocaleString(localeOf(lang),{minimumFractionDigits:min,maximumFractionDigits:max});
/** Decimals as written in the source ("2.634,10" → 2), so a price keeps its precision. */
export const decimalsIn=(original:string|undefined)=>{const m=/[.,](\d{1,8})\D*$/.exec(original??'');return m?m[1].length:0;};
/** Money with its sign (unless signed=false): "+$500,00", "−$109,00"; other currencies keep their code. */
export const localMoney=(value:number|null|undefined,currency:string,lang:Lang,signed=true)=>{
 if(value===null||value===undefined||!Number.isFinite(value))return '—';
 const sign=value<0?'−':signed&&value>0?'+':'',symbol=CURRENCY_SIGN[currency];
 return `${sign}${symbol??''}${localNumber(Math.abs(value),lang,{min:2,max:2})}${symbol?'':` ${currency}`}`;
};
/** A percentage already in percent units (1.5 → "1,5%"). */
export const localPercent=(value:number|null|undefined,lang:Lang,max=2)=>value===null||value===undefined||!Number.isFinite(value)?'—':`${localNumber(value,lang,{max})}%`;
/** An R multiple with one decimal and its sign: "+2,0R". */
export const localR=(value:number|null|undefined,lang:Lang)=>value===null||value===undefined||!Number.isFinite(value)?'—':`${value>0?'+':value<0?'−':''}${localNumber(Math.abs(value),lang,{min:1,max:1})}R`;
