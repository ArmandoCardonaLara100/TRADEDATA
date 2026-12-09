/**
 * Rows of an imported file -> the payload the journal saves (save_trade_idea),
 * with the problems of each row. R is always recalculated the app's way:
 * net P&L ÷ (starting balance × risk), risk from the stop loss when there is one,
 * otherwise the account's default risk (shown as estimated). An R column in the
 * file is kept only for reference.
 */
import {tradeSchema} from '@/lib/validation/schemas';
import {defaultPointValue} from '@/lib/analytics/session';
import {convertWallTime,fold,parseClock,parseDateTime,parseDirection,parseNumber,type DateOrder,type Mapping,type Target} from './fields';

export type Issue='from_pdf'|'missing_date'|'bad_date'|'missing_instrument'|'unknown_instrument'|'missing_direction'|'missing_result'|'unknown_account'|'invalid'|'duplicate'|'no_stop'|'kept_after_edit';
export const BLOCKING:Issue[]=['missing_date','bad_date','missing_instrument','unknown_instrument','missing_direction','missing_result','unknown_account','invalid'];
export type RowStatus='ready'|'needs_fix'|'duplicate'|'skipped';

export interface ImportAccount{id:string;name:string;initialBalance:string;defaultRiskPercent:string|null;currency:string}
export interface MapOptions{
 mapping:Mapping;accountId:string;accounts:ImportAccount[];fromZone:string;toZone:string;dateOrder:DateOrder;
 /** Catalog id (and symbol) for a raw symbol, or null when unknown. */
 resolveSymbol:(raw:string)=>{instrumentId:string;symbol:string}|null;
 /** Money per 1.0 price move per lot, when known (user specs, then defaults). */
 pointValue?:(symbol:string,entry:number|null)=>number|null;
}
export interface Preview{date:string|null;time:string|null;symbol:string;rawSymbol:string;side:'long'|'short'|null;entry:number|null;pnl:number|null;r:number|null;rEstimated:boolean;notes:string;shots:number;accountId:string}
export interface MappedRow{status:RowStatus;issues:Issue[];mapped:{shared?:Record<string,unknown>;executions?:Record<string,unknown>[];preview:Preview;rImported:number|null;error?:string}}

const cleanText=(s:string,max:number)=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[ \t]+/g,' ').trim().slice(0,max);
const MINDSET:[RegExp,string][]=[[/^(calm|calma|neutral|tranquilo|relaxed)$/,'neutral'],[/^(confident|confidence|confianza|seguro|trust)$/,'trust'],[/^(fear|miedo|scared)$/,'fear'],[/^(fomo)$/,'fomo'],[/^(anxiety|anxious|ansiedad|ansioso|nervous|nervioso)$/,'anxiety'],[/^(euphoria|euforia|greedy|greed|codicia)$/,'euphoria']];
const money=(n:number)=>String(Math.round(n*100)/100);

/** Map one row. `fix` holds values the trader typed in the review (Fix now). */
export function mapRow(headers:string[],cells:string[],o:MapOptions,fix:Partial<Record<'date'|'time'|'symbol'|'direction'|'netPnl',string>>={}):MappedRow{
 const issues:Issue[]=[];
 const cols=(t:Target)=>headers.map((h,i)=>o.mapping[h]===t?cells[i]??'':null).filter((v):v is string=>v!==null&&v.trim()!=='');
 const one=(t:Target)=>cols(t)[0]??'';
 const num=(t:Target)=>parseNumber(one(t));
 // Account: a matching Account column, else the account chosen for the import.
 let accountId=o.accountId;const accountRaw=one('account');
 if(accountRaw){const f=fold(accountRaw),match=o.accounts.find(a=>fold(a.name)===f)??o.accounts.find(a=>fold(a.name).includes(f)||f.includes(fold(a.name)));if(match)accountId=match.id;}
 const account=o.accounts.find(a=>a.id===accountId);if(!account)issues.push('unknown_account');
 // When it happened, in the trader's own time zone.
 const openRaw=fix.date?`${fix.date} ${fix.time??''}`.trim():one('openTime');
 let date:string|null=null,time:string|null=null;
 if(!openRaw)issues.push('missing_date');
 else{const w=parseDateTime(openRaw,o.dateOrder);
  if(!w)issues.push('bad_date');
  else{const clock=!w.time&&one('openClock')?parseClock(one('openClock')):null;const local=convertWallTime({...w,time:w.time??clock?.time??null,offsetMinutes:w.offsetMinutes??clock?.offset??null},o.fromZone,o.toZone);date=local.date;time=local.time;}}
 let duration:number|null=null;
 // A close column, or the end of a Notion date range ("start → end").
 const closeRaw=one('closeTime')||(openRaw.includes('→')?openRaw.split('→')[1].trim():'');
 if(date&&time&&closeRaw){const c=parseDateTime(closeRaw,o.dateOrder);if(c?.time){const cl=convertWallTime(c,o.fromZone,o.toZone);if(cl.time){const mins=(Date.parse(`${cl.date}T${cl.time}Z`)-Date.parse(`${date}T${time}Z`))/60000;if(mins>=0&&mins<1e7)duration=Math.round(mins);}}}
 // Instrument and side.
 const rawSymbol=(fix.symbol??one('instrument')).trim();
 const resolved=rawSymbol?o.resolveSymbol(rawSymbol):null;
 if(!rawSymbol)issues.push('missing_instrument');else if(!resolved)issues.push('unknown_instrument');
 const side=parseDirection(fix.direction??one('direction'));if(!side)issues.push('missing_direction');
 // Prices and size.
 const entry=num('entry'),exit=num('exit'),stop=num('stop'),target=num('target'),size=num('size');
 const symbol=resolved?.symbol??rawSymbol.toUpperCase().slice(0,30);
 const pv=size&&entry?(o.pointValue?.(symbol,entry)??defaultPointValue(symbol,entry)):null;
 // Result: net P&L, else exit and size, else R × the account's default risk.
 const commission=Math.abs(num('commission')??0)+Math.max(0,-(num('swap')??0)),swapGain=Math.max(0,num('swap')??0);
 const rImported=num('rResult');
 let net=fix.netPnl!==undefined?parseNumber(fix.netPnl):num('netPnl');
 const gross=num('grossPnl');
 let rFromFile=false;
 if(net===null&&gross!==null)net=gross-commission+swapGain;
 if(net===null&&entry!==null&&exit!==null&&size&&pv&&side)net=(side==='long'?exit-entry:entry-exit)*size*pv-commission+swapGain;
 const initial=account?Number(account.initialBalance):0;
 if(net===null&&rImported!==null&&account?.defaultRiskPercent&&initial>0){net=rImported*initial*Number(account.defaultRiskPercent);rFromFile=true;}
 if(net===null)issues.push('missing_result');
 // Risk from the stop loss; without it the app estimates R with the default risk.
 let riskPercent:number|null=null;
 if(stop!==null&&entry!==null&&size&&pv&&initial>0){const r=Math.abs(entry-stop)*size*pv/initial;if(r>0&&r<=1)riskPercent=r;}
 if(stop===null)issues.push('no_stop');
 const riskUsed=riskPercent??(account?.defaultRiskPercent?Number(account.defaultRiskPercent):null);
 const r=net!==null&&riskUsed&&initial>0?net/(initial*riskUsed):null;
 // Notes, tags, mindset and links.
 const notes=cleanText(cols('notes').join('\n\n'),10000);
 const emotions=cols('emotions').flatMap(v=>v.split(/[,;|]/)).map(v=>v.trim()).filter(Boolean);
 const mindset=emotions.map(e=>MINDSET.find(([re])=>re.test(fold(e)))?.[1]).find(Boolean)??'';
 const tags=[...cols('tags').flatMap(v=>v.split(/[,;|]/)),...emotions.filter(e=>!MINDSET.some(([re])=>re.test(fold(e))))].map(v=>cleanText(v,60)).filter(Boolean);
 const links=[...new Set(cols('screenshots').flatMap(v=>v.split(/[\s,;|]+/)).filter(v=>/^https:\/\/[^\s"'<>]+$/i.test(v)))].slice(0,4);
 const plannedRaw=one('plannedRR'),planned=/^\s*1\s*[:/]\s*(\d+(\.\d+)?)/.exec(plannedRaw)?.[1]??(parseNumber(plannedRaw)!==null?String(parseNumber(plannedRaw)):null);
 const shared={date,tradeTime:time,symbol,...(resolved?{instrumentId:resolved.instrumentId}:{}),direction:side??'',rewardRisk:planned&&Number(planned)>0&&Number(planned)<=1000?planned:null,duration,
  notes,feelings:'',strategy:cleanText(one('setup'),80),setupGrade:'',mindset,session:cleanText(one('session'),40),tags:[...new Set(tags)].join(', ').slice(0,250),
  entryPrice:entry!==null&&entry>0?String(entry):null,exitPrice:exit!==null&&exit>0?String(exit):null,stopPrice:stop!==null&&stop>0?String(stop):null,targetPrice:target!==null&&target>0?String(target):null,
  evidenceUrl:links[0]??'',additionalEvidenceUrls:links.slice(1)};
 const execution={accountId,riskPercent:riskPercent===null?null:riskPercent.toFixed(8).replace(/0+$/,'').replace(/\.$/,''),grossPnl:net===null?null:money(net+commission),commission:money(commission),lots:size&&size>0?String(size):null};
 const preview:Preview={date,time,symbol,rawSymbol,side,entry,pnl:net===null?null:Math.round(net*100)/100,r:r===null?null:Math.round(r*100)/100,rEstimated:riskPercent===null||rFromFile,notes:notes.slice(0,140),shots:links.length,accountId};
 let error:string|undefined;
 if(!issues.some(i=>BLOCKING.includes(i))){
  const check=tradeSchema.safeParse({...shared,...execution});
  if(!check.success){issues.push('invalid');error=check.error.issues[0]?.message;}
 }
 const blocked=issues.some(i=>BLOCKING.includes(i));
 return {status:blocked?'needs_fix':'ready',issues,mapped:{...(blocked?{}:{shared,executions:[execution]}),preview,rImported,...(error?{error}:{})}};
}

/** Same account, same instrument, open time within ±60 s and same size: already in the journal (or earlier in the file). */
export function duplicateKey(p:{accountId:string;symbol:string;date:string|null;time:string|null;size:string|null}){
 if(!p.date||!p.time)return null;
 return {accountId:p.accountId,symbol:p.symbol.toUpperCase(),at:Date.parse(`${p.date}T${p.time.length===5?`${p.time}:00`:p.time}Z`),size:p.size?Number(p.size):null};
}
export function isDuplicate(a:NonNullable<ReturnType<typeof duplicateKey>>,b:NonNullable<ReturnType<typeof duplicateKey>>){
 return a.accountId===b.accountId&&a.symbol===b.symbol&&Math.abs(a.at-b.at)<=60000&&(a.size===null||b.size===null?a.size===b.size:Math.abs(a.size-b.size)<1e-9);
}
