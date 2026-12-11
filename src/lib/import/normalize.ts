/**
 * Strict readers for imported values. Each one says how it read a value, and refuses to guess:
 * a number whose decimal separator can't be told from the column, a date that reads two ways,
 * a direction or outcome it doesn't know — all come back as "ambiguous" or "invalid", never as a value.
 */
import {fold} from './fields';

// ---- Numbers ----------------------------------------------------------------------------
/** Which character is the decimal separator in a column: "dot" (2,634.10) or "comma" (2.634,10). */
export type NumberFormat='dot'|'comma';
export type NumberRead={status:'empty'}|{status:'ok';value:number;explicitSign:boolean}|{status:'ambiguous'}|{status:'invalid'};
type Body={negative:boolean;explicitSign:boolean;digits:string};

const CURRENCY_CODE=/^(?:USD|EUR|GBP|MXN|JPY|CHF|CAD|AUD|NZD|BRL|COP|ARS|CLP|PEN|USDT|USDC)$/i;
/** Strip currency, sign, parentheses, %, R and spaces; null when it isn't a number at all. */
function body(raw:string):Body|'empty'|null{
 let s=String(raw).normalize('NFKC').replace(/[−–]/g,'-').replace(/[   ]/g,' ').trim();
 if(!s||/^[-—]$/.test(s))return 'empty';
 let negative=false,signs=0,explicitSign=false;
 if(/^\(.*\)$/.test(s)){negative=true;signs++;explicitSign=true;s=s.slice(1,-1).trim();}
 // Currency before or after, with or without a space: "$ -109", "-109 USD", "USD 1,234.50", "€1.234,50", "US$12".
 const strip=()=>{let changed=true;while(changed){changed=false;
  const lead=/^(US\$|[$€£¥]|[A-Za-z]{3,4})\s*/.exec(s);if(lead&&(lead[1].length===1||lead[1]==='US$'||CURRENCY_CODE.test(lead[1]))){s=s.slice(lead[0].length);changed=true;}
  const trail=/\s*([$€£¥%]|[A-Za-z]{3,4}|R)$/.exec(s);if(trail&&(trail[1].length===1||CURRENCY_CODE.test(trail[1]))){s=s.slice(0,-trail[0].length);changed=true;}
  if(/^[-+]/.test(s)){if(s[0]==='-'){negative=!negative;signs++;}explicitSign=true;s=s.slice(1).trim();changed=true;}
  if(/-$/.test(s)){negative=!negative;signs++;explicitSign=true;s=s.slice(0,-1).trim();changed=true;}
 }};
 strip();
 if(signs>1)return null;
 // Spaces and apostrophes group thousands ("1 234,56", "1'234.50").
 s=s.replace(/(\d)[ '](?=\d{3}(\D|$))/g,'$1');
 if(!/^\d[\d.,]*$/.test(s)||/[.,]$/.test(s)||/[.,]{2}/.test(s))return null;
 return {negative,explicitSign,digits:s};
}
/** "1,234,567" is valid grouping when thousands use `sep`: first group 1–3 digits (not a lone 0), then groups of 3. */
const grouped=(int:string,sep:string)=>{const g=int.split(sep);return g.length>1&&/^[1-9]\d{0,2}$/.test(g[0])&&g.slice(1).every(x=>/^\d{3}$/.test(x));};

/** What a single value says about its column's format (or that it can't say). */
export function evidence(raw:string):NumberFormat|'neutral'|'ambiguous'|'invalid'|'empty'{
 const b=body(raw);if(b==='empty')return 'empty';if(!b)return 'invalid';
 const s=b.digits,dots=(s.match(/\./g)||[]).length,commas=(s.match(/,/g)||[]).length;
 if(!dots&&!commas)return 'neutral';
 if(dots&&commas){
  const dec=s.lastIndexOf('.')>s.lastIndexOf(',')?'.':',',other=dec==='.'?',':'.';
  const [int,frac]=[s.slice(0,s.lastIndexOf(dec)),s.slice(s.lastIndexOf(dec)+1)];
  if(s.split(dec).length>2||!/^\d+$/.test(frac)||!grouped(int,other))return 'invalid';
  return dec==='.'?'dot':'comma';
 }
 const sep=dots?'.':',',count=dots||commas,fmtIfDecimal:NumberFormat=sep==='.'?'dot':'comma',fmtIfThousands:NumberFormat=sep==='.'?'comma':'dot';
 if(count>1)return grouped(s,sep)?fmtIfThousands:'invalid';
 const [int,frac]=s.split(sep);
 // Exactly three digits after a single separator, after a valid leading group: 1,234 or 1.234 — either way.
 if(frac.length===3&&/^[1-9]\d{0,2}$/.test(int))return 'ambiguous';
 return fmtIfDecimal;
}

/** Read a number with the column's format. Without a format, only values that read one way are accepted. */
export function readNumber(raw:string|undefined|null,format:NumberFormat|null):NumberRead{
 if(raw===undefined||raw===null)return {status:'empty'};
 const b=body(raw);if(b==='empty')return {status:'empty'};if(!b)return {status:'invalid'};
 const e=evidence(raw);
 const fmt:NumberFormat|null=format??(e==='dot'||e==='comma'?e:e==='neutral'?'dot':null);
 if(!fmt)return {status:e==='invalid'?'invalid':'ambiguous'};
 const dec=fmt==='dot'?'.':',',thousands=fmt==='dot'?',':'.';
 let s=b.digits;
 if(s.includes(thousands)){const int=s.split(dec)[0];if(!grouped(int,thousands))return {status:'invalid'};s=s.split(thousands).join('');}
 if(s.split(dec).length>2)return {status:'invalid'};
 const n=Number(s.replace(dec,'.'));
 return Number.isFinite(n)?{status:'ok',value:b.negative?-n:n,explicitSign:b.explicitSign}:{status:'invalid'};
}

export interface NumberColumn{format:NumberFormat|null;certain:boolean;conflict:boolean;ambiguous:number;dot:number;comma:number;invalid:number}
/** A column's format from its values: decided only by values that read one way, and never when they disagree. */
export function detectNumberFormat(values:string[]):NumberColumn{
 let dot=0,comma=0,ambiguous=0,invalid=0;
 for(const v of values){const e=evidence(v);if(e==='dot')dot++;else if(e==='comma')comma++;else if(e==='ambiguous')ambiguous++;else if(e==='invalid')invalid++;}
 const conflict=dot>0&&comma>0;
 const format:NumberFormat|null=conflict?null:dot?'dot':comma?'comma':ambiguous?null:'dot';
 return {format,certain:format!==null,conflict,ambiguous,dot,comma,invalid};
}

// ---- Dates ------------------------------------------------------------------------------
/** "07/12/2026": day and month could be swapped (both 12 or less). */
export function dayMonthAmbiguous(raw:string){
 const m=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(raw.trim());
 return Boolean(m&&+m[1]<=12&&+m[2]<=12&&m[1]!==m[2]&&!(+m[1]===+m[2]));
}
export interface DateColumn{order:'mdy'|'dmy'|null;certain:boolean;conflict:boolean;ambiguous:number;dmy:number;mdy:number;kind:'day_month'|'iso'|'serial'|'text'|'mixed'|'empty'}
/** Day/month order from every value: values with a part over 12 decide; when they disagree, or none decide, it is not certain. */
export function detectDateFormat(values:string[]):DateColumn{
 let dmy=0,mdy=0,ambiguous=0,dayMonth=0,iso=0,serial=0,text=0;
 for(const raw of values){const v=raw.trim();if(!v)continue;
  const m=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(v);
  if(m){dayMonth++;if(+m[1]>12&&+m[2]<=12)dmy++;else if(+m[2]>12&&+m[1]<=12)mdy++;else if(dayMonthAmbiguous(v))ambiguous++;continue;}
  if(/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(v))iso++;else if(/^\d{5}(\.\d+)?$/.test(v))serial++;else text++;
 }
 const kinds=[dayMonth&&'day_month',iso&&'iso',serial&&'serial',text&&'text'].filter(Boolean) as DateColumn['kind'][];
 const kind=kinds.length>1?'mixed':kinds[0]??'empty';
 const conflict=dmy>0&&mdy>0;
 const order=conflict?null:dmy?'dmy':mdy?'mdy':null;
 return {order,certain:order!==null||(dayMonth===0),conflict,ambiguous,dmy,mdy,kind};
}

// ---- Direction and outcome ----------------------------------------------------------------
const LONG=new Set(['long','buy','compra','comprar','c','b','l','bull','bullish','largo','larga','buy limit','buy stop','alcista']);
const SHORT=new Set(['short','sell','venta','vender','v','s','bear','bearish','corto','corta','sell limit','sell stop','sell short','bajista']);
/** Long/short from a direction cell; `custom` holds the trader's own mapping of values (folded). */
export function readDirection(raw:string,custom:Record<string,'long'|'short'>={}):{status:'empty'}|{status:'ok';value:'long'|'short'}|{status:'unknown'}{
 const f=fold(raw);if(!f)return {status:'empty'};
 if(custom[f])return {status:'ok',value:custom[f]};
 if(LONG.has(f))return {status:'ok',value:'long'};if(SHORT.has(f))return {status:'ok',value:'short'};
 return {status:'unknown'};
}
export type Outcome='win'|'loss'|'breakeven';
const WIN=new Set(['won','win','w','winner','winning','ganada','ganado','gano','ganadora','ganador','ganancia','g','profit','tp','take profit','positive','positivo']);
const LOSS=new Set(['lost','loss','l','loser','losing','perdida','perdido','perdio','perdedora','perdedor','p','sl','stop loss','stopped','stopped out','negative','negativo']);
const BE=new Set(['be','b e','breakeven','break even','scratch','neutral','empate','0']);
export function readOutcome(raw:string):{status:'empty'}|{status:'ok';value:Outcome}|{status:'unknown'}{
 const f=fold(raw);if(!f)return {status:'empty'};
 if(WIN.has(f))return {status:'ok',value:'win'};if(LOSS.has(f))return {status:'ok',value:'loss'};if(BE.has(f))return {status:'ok',value:'breakeven'};
 return {status:'unknown'};
}

/**
 * The sign of a result: an explicit sign wins; otherwise a Won/Lost column gives it; an outcome that
 * contradicts an explicit sign is a conflict for the trader to settle.
 */
export function signResult(value:number,explicitSign:boolean,outcome:Outcome|null):{value:number;source:'sign'|'outcome'|'plain';conflict:boolean}{
 if(outcome===null)return {value,source:explicitSign?'sign':'plain',conflict:false};
 if(explicitSign){
  const conflict=(outcome==='win'&&value<0)||(outcome==='loss'&&value>0);
  return {value,source:'sign',conflict};
 }
 if(outcome==='loss')return {value:-Math.abs(value),source:'outcome',conflict:false};
 return {value:Math.abs(value),source:outcome==='win'?'outcome':'plain',conflict:false};
}
