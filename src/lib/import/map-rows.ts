/**
 * Rows of an imported file -> the payload the journal saves (save_trade_idea),
 * with the problems of each row. R is always recalculated the app's way:
 * net P&L ÷ (starting balance × risk), risk from the stop loss when there is one,
 * otherwise the account's default risk (shown as estimated). An R column in the
 * file is kept only for reference.
 */
import {tradeSchema} from '@/lib/validation/schemas';
import {defaultPointValue} from '@/lib/analytics/session';
import {convertWallTime,fold,parseClock,parseDateTime,type DateOrder,type Mapping,type Target} from './fields';
import {dayMonthAmbiguous,readDirection,readNumber,readOutcome,signResult,type NumberFormat,type Outcome} from './normalize';

export type Issue='from_pdf'|'missing_date'|'bad_date'|'date_format'|'missing_instrument'|'unknown_instrument'|'missing_direction'|'unknown_direction'|'missing_result'|'bad_number'|'number_format'|'unknown_outcome'|'result_conflict'|'bad_size'|'stop_wrong_side'|'close_before_open'|'unknown_account'|'invalid'|'duplicate'|'no_stop'|'pnl_mismatch'|'kept_after_edit';
/** Problems that keep a row out of the import until the trader fixes or skips it. */
export const BLOCKING:Issue[]=['missing_date','bad_date','date_format','missing_instrument','unknown_instrument','missing_direction','unknown_direction','missing_result','bad_number','number_format','unknown_outcome','result_conflict','bad_size','stop_wrong_side','close_before_open','unknown_account','invalid'];
/** Worth a look, but the row can be imported. */
export const WARNINGS:Issue[]=['no_stop','pnl_mismatch','from_pdf'];
export type RowStatus='ready'|'needs_fix'|'duplicate'|'skipped';
/** Corrections typed in the review. Numbers arrive already normalized ("-109.5"); '' clears a value. */
export type RowFix=Partial<Record<'date'|'time'|'symbol'|'direction'|'netPnl'|'size'|'stop'|'target'|'entry'|'exit'|'commission'|'closeTime',string>>;

export interface ImportAccount{id:string;name:string;initialBalance:string;defaultRiskPercent:string|null;currency:string}
export interface MapOptions{
 mapping:Mapping;accountId:string;accounts:ImportAccount[];fromZone:string;toZone:string;
 /** 'auto': the trader hasn't chosen, so dates that read two ways are not accepted. */
 dateOrder:DateOrder;
 /** Decimal separator per column (header); a column without one accepts only values that read one way. */
 numberFormats?:Record<string,NumberFormat>;
 /** The trader's own direction values (folded) -> long/short. */
 directionMap?:Record<string,'long'|'short'>;
 /** Catalog id (and symbol) for a raw symbol, or null when unknown. */
 resolveSymbol:(raw:string)=>{instrumentId:string;symbol:string}|null;
 /** Money per 1.0 price move per lot, when known (user specs, then defaults). */
 pointValue?:(symbol:string,entry:number|null)=>number|null;
}
export interface Preview{date:string|null;time:string|null;symbol:string;rawSymbol:string;side:'long'|'short'|null;entry:number|null;pnl:number|null;r:number|null;rEstimated:boolean;notes:string;shots:number;accountId:string}
/** How the row was read, for the "Revisar valores" cards and the report. */
export interface Trace{
 resultSource:'file'|'outcome'|'gross'|'prices'|'r'|null;
 /** Result checked against entry, exit and size: matches, doesn't, or can't be checked. */
 pnlCheck:'match'|'mismatch'|'unverifiable'|'na';expectedPnl:number|null;
 rKind:'calculated'|'estimated'|'from_file'|'missing';
 outcome:Outcome|null;
}
/** One problem of a row: which field, what the file says, and a suggestion when there is a safe one
 * (a wrong-side stop: the price to use as take profit; a P&L that doesn't match: the calculated one). */
export interface Problem{issue:Issue;field?:Target;original?:string;suggestion?:string}
export interface MappedRow{status:RowStatus;issues:Issue[];mapped:{shared?:Record<string,unknown>;executions?:Record<string,unknown>[];preview:Preview;rImported:number|null;error?:string;trace:Trace;problems:Problem[]}}

const cleanText=(s:string,max:number)=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[ \t]+/g,' ').trim().slice(0,max);
const MINDSET:[RegExp,string][]=[[/^(calm|calma|neutral|tranquilo|relaxed)$/,'neutral'],[/^(confident|confidence|confianza|seguro|trust)$/,'trust'],[/^(fear|miedo|scared)$/,'fear'],[/^(fomo)$/,'fomo'],[/^(anxiety|anxious|ansiedad|ansioso|nervous|nervioso)$/,'anxiety'],[/^(euphoria|euforia|greedy|greed|codicia)$/,'euphoria']];
const money=(n:number)=>String(Math.round(n*100)/100);
const NUMERIC:Target[]=['entry','exit','stop','target','size','netPnl','grossPnl','commission','swap','rResult'];

/** Map one row. `fix` holds values the trader typed in the review. The file's cells are never changed. */
export function mapRow(headers:string[],cells:string[],o:MapOptions,fix:RowFix={}):MappedRow{
 const issues:Issue[]=[],problems:Problem[]=[];
 const flag=(issue:Issue,field?:Target,original?:string,suggestion?:string)=>{if(!issues.includes(issue))issues.push(issue);problems.push({issue,...(field?{field}:{}),...(original!==undefined?{original}:{}),...(suggestion!==undefined?{suggestion}:{})});};
 const cols=(t:Target)=>headers.map((h,i)=>o.mapping[h]===t?cells[i]??'':null).filter((v):v is string=>v!==null&&v.trim()!=='');
 const headerOf=(t:Target)=>headers.find(h=>o.mapping[h]===t&&(cells[headers.indexOf(h)]??'').trim()!=='')??headers.find(h=>o.mapping[h]===t);
 const one=(t:Target)=>cols(t)[0]??'';
 // Numbers: the column's format; a corrected value (already normalized) wins; '' in a fix clears it.
 const fixed:Partial<Record<Target,keyof RowFix>>={netPnl:'netPnl',size:'size',stop:'stop',target:'target',entry:'entry',exit:'exit',commission:'commission'};
 const num=(t:Target):{value:number|null;explicitSign:boolean}=>{
  const fk=fixed[t];
  if(fk&&fix[fk]!==undefined){const v=fix[fk]!;if(v==='')return {value:null,explicitSign:false};const n=Number(v);return Number.isFinite(n)?{value:n,explicitSign:/^[-+]/.test(v)||n<0}:(flag('bad_number',t,v),{value:null,explicitSign:false});}
  const raw=one(t);if(!raw)return {value:null,explicitSign:false};
  const header=headerOf(t)!,read=readNumber(raw,o.numberFormats?.[header]??null);
  if(read.status==='ok')return {value:read.value,explicitSign:read.explicitSign};
  if(read.status==='ambiguous')flag('number_format',t,raw);else if(read.status==='invalid')flag('bad_number',t,raw);
  return {value:null,explicitSign:false};
 };
 // Account: a matching Account column, else the account chosen for the import.
 let accountId=o.accountId;const accountRaw=one('account');
 if(accountRaw){const f=fold(accountRaw),match=o.accounts.find(a=>fold(a.name)===f)??o.accounts.find(a=>fold(a.name).includes(f)||f.includes(fold(a.name)));if(match)accountId=match.id;}
 const account=o.accounts.find(a=>a.id===accountId);if(!account)flag('unknown_account');
 // When it happened, in the trader's own time zone. A date that reads two ways needs the trader's choice.
 const openRaw=fix.date?`${fix.date} ${fix.time??''}`.trim():one('openTime');
 let date:string|null=null,time:string|null=null;
 if(!openRaw)flag('missing_date','openTime');
 else if(!fix.date&&o.dateOrder==='auto'&&dayMonthAmbiguous(openRaw))flag('date_format','openTime',openRaw);
 else{const w=parseDateTime(openRaw,fix.date?'mdy':o.dateOrder);
  if(!w)flag('bad_date','openTime',openRaw);
  else{const clock=!w.time&&one('openClock')?parseClock(one('openClock')):null;const local=convertWallTime({...w,time:w.time??clock?.time??null,offsetMinutes:w.offsetMinutes??clock?.offset??null},o.fromZone,o.toZone);date=local.date;time=local.time;}}
 let duration:number|null=null;
 // A close column, or the end of a Notion date range ("start → end"). Closing before opening is an error.
 const closeRaw=fix.closeTime!==undefined?fix.closeTime:(one('closeTime')||(openRaw.includes('→')?openRaw.split('→')[1].trim():''));
 if(date&&time&&closeRaw){
  if(o.dateOrder==='auto'&&dayMonthAmbiguous(closeRaw))flag('date_format','closeTime',closeRaw);
  else{const c=parseDateTime(closeRaw,o.dateOrder);
   if(!c)flag('bad_date','closeTime',closeRaw);
   else if(c.time){const cl=convertWallTime(c,o.fromZone,o.toZone);if(cl.time){const mins=(Date.parse(`${cl.date}T${cl.time}Z`)-Date.parse(`${date}T${time}Z`))/60000;
    if(mins<0)flag('close_before_open','closeTime',closeRaw);else if(mins<1e7)duration=Math.round(mins);}}}
 }
 // Instrument and side.
 const rawSymbol=(fix.symbol??one('instrument')).trim();
 const resolved=rawSymbol?o.resolveSymbol(rawSymbol):null;
 if(!rawSymbol)flag('missing_instrument','instrument');else if(!resolved)flag('unknown_instrument','instrument',rawSymbol);
 const dirRaw=fix.direction??one('direction'),dir=readDirection(dirRaw,o.directionMap);
 const side=dir.status==='ok'?dir.value:null;
 if(dir.status==='empty')flag('missing_direction','direction');else if(dir.status==='unknown')flag('unknown_direction','direction',dirRaw);
 // Prices and size. Every value that is there must read cleanly.
 const entry=num('entry').value,exit=num('exit').value,stopRead=num('stop'),target=num('target').value,size=num('size').value;
 let stop=stopRead.value;
 if(size!==null&&size<=0)flag('bad_size','size',fix.size??one('size'));
 // A stop on the wrong side of the entry is never swapped silently; when it lines up as a target, that is suggested.
 if(stop!==null&&entry!==null&&side&&(side==='long'?stop>=entry:stop<=entry)){
  flag('stop_wrong_side','stop',fix.stop??one('stop'),target===null&&stop!==entry?String(stop):undefined);stop=null;
 }
 const symbol=resolved?.symbol??rawSymbol.toUpperCase().slice(0,30);
 const pv=size&&size>0&&entry?(o.pointValue?.(symbol,entry)??defaultPointValue(symbol,entry)):null;
 // Result: the file's P&L (its sign, or the Won/Lost column), else gross, else exit and size, else R × default risk.
 const commission=Math.abs(num('commission').value??0),swap=num('swap').value??0,swapGain=Math.max(0,swap);
 const costs=commission+Math.max(0,-swap);
 const rImported=num('rResult').value;
 const outcomeRaw=one('outcome'),outcomeRead=outcomeRaw?readOutcome(outcomeRaw):{status:'empty' as const};
 const outcome=outcomeRead.status==='ok'?outcomeRead.value:null;
 const netRead=num('netPnl'),gross=num('grossPnl').value;
 let net:number|null=null,resultSource:Trace['resultSource']=null;
 const signed=(value:number,explicit:boolean,field:Target)=>{
  if(outcomeRead.status==='unknown'&&!explicit){flag('unknown_outcome','outcome',outcomeRaw);return null;}
  const s=signResult(value,explicit,outcome);
  if(s.conflict){flag('result_conflict',field,`${fix.netPnl??one(field)} · ${outcomeRaw}`);return null;}
  if(s.source==='outcome')resultSource='outcome';
  return s.value;
 };
 if(netRead.value!==null){net=signed(netRead.value,netRead.explicitSign||fix.netPnl!==undefined,'netPnl');if(net!==null&&resultSource===null)resultSource='file';}
 else if(!issues.includes('bad_number')&&!issues.includes('number_format')){
  if(gross!==null){const g=signed(gross,num('grossPnl').explicitSign,'grossPnl');if(g!==null){net=g-costs+swapGain;resultSource=resultSource??'gross';}}
  else if(entry!==null&&exit!==null&&size&&size>0&&pv&&side){net=(side==='long'?exit-entry:entry-exit)*size*pv-costs+swapGain;resultSource='prices';}
 }
 const initial=account?Number(account.initialBalance):0;
 let rFromFile=false;
 if(net===null&&resultSource===null&&!problems.some(p=>p.field==='netPnl'||p.field==='grossPnl'||p.field==='outcome')&&rImported!==null&&account?.defaultRiskPercent&&initial>0){net=rImported*initial*Number(account.defaultRiskPercent);rFromFile=true;resultSource='r';}
 if(net===null&&!problems.some(p=>['netPnl','grossPnl','outcome'].includes(p.field??'')||p.issue==='bad_number'||p.issue==='number_format'))flag('missing_result','netPnl');
 // The file's result against its own prices, only where the instrument's contract size is known.
 let pnlCheck:Trace['pnlCheck']='na',expectedPnl:number|null=null;
 const source=resultSource as Trace['resultSource'];
 if(net!==null&&(source==='file'||source==='outcome')&&entry!==null&&exit!==null&&size&&size>0&&side){
  if(!pv)pnlCheck='unverifiable';
  else{expectedPnl=Math.round(((side==='long'?exit-entry:entry-exit)*size*pv-costs+swapGain)*100)/100;
   const tolerance=Math.max(1,Math.abs(expectedPnl)*0.02)+commission;
   pnlCheck=Math.abs(net-expectedPnl)<=tolerance?'match':'mismatch';
   if(pnlCheck==='mismatch')flag('pnl_mismatch','netPnl',fix.netPnl??one('netPnl'),String(expectedPnl));}
 }
 // Risk from the stop loss; without it the app estimates R with the default risk.
 let riskPercent:number|null=null;
 if(stop!==null&&entry!==null&&size&&size>0&&pv&&initial>0){const r=Math.abs(entry-stop)*size*pv/initial;if(r>0&&r<=1)riskPercent=r;}
 if(stop===null&&!issues.includes('stop_wrong_side'))flag('no_stop');
 const riskUsed=riskPercent??(account?.defaultRiskPercent?Number(account.defaultRiskPercent):null);
 const r=net!==null&&riskUsed&&initial>0?net/(initial*riskUsed):null;
 const rKind:Trace['rKind']=r===null?'missing':rFromFile?'from_file':riskPercent!==null?'calculated':'estimated';
 // Notes, tags, mindset and links.
 const notes=cleanText(cols('notes').join('\n\n'),10000);
 const emotions=cols('emotions').flatMap(v=>v.split(/[,;|]/)).map(v=>v.trim()).filter(Boolean);
 const mindset=emotions.map(e=>MINDSET.find(([re])=>re.test(fold(e)))?.[1]).find(Boolean)??'';
 const tags=[...cols('tags').flatMap(v=>v.split(/[,;|]/)),...emotions.filter(e=>!MINDSET.some(([re])=>re.test(fold(e))))].map(v=>cleanText(v,60)).filter(Boolean);
 const links=[...new Set(cols('screenshots').flatMap(v=>v.split(/[\s,;|]+/)).filter(v=>/^https:\/\/[^\s"'<>]+$/i.test(v)))].slice(0,4);
 const plannedRaw=one('plannedRR'),plannedNum=readNumber(plannedRaw,null),planned=/^\s*1\s*[:/]\s*(\d+(\.\d+)?)/.exec(plannedRaw)?.[1]??(plannedNum.status==='ok'?String(plannedNum.value):null);
 const shared={date,tradeTime:time,symbol,...(resolved?{instrumentId:resolved.instrumentId}:{}),direction:side??'',rewardRisk:planned&&Number(planned)>0&&Number(planned)<=1000?planned:null,duration,
  notes,feelings:'',strategy:cleanText(one('setup'),80),setupGrade:'',mindset,session:cleanText(one('session'),40),tags:[...new Set(tags)].join(', ').slice(0,250),
  entryPrice:entry!==null&&entry>0?String(entry):null,exitPrice:exit!==null&&exit>0?String(exit):null,stopPrice:stop!==null&&stop>0?String(stop):null,targetPrice:target!==null&&target>0?String(target):null,
  evidenceUrl:links[0]??'',additionalEvidenceUrls:links.slice(1)};
 const execution={accountId,riskPercent:riskPercent===null?null:riskPercent.toFixed(8).replace(/0+$/,'').replace(/\.$/,''),grossPnl:net===null?null:money(net+commission),commission:money(commission),lots:size&&size>0?String(size):null};
 const preview:Preview={date,time,symbol,rawSymbol,side,entry,pnl:net===null?null:Math.round(net*100)/100,r:r===null?null:Math.round(r*100)/100,rEstimated:riskPercent===null||rFromFile,notes:notes.slice(0,140),shots:links.length,accountId};
 let error:string|undefined;
 if(!issues.some(i=>BLOCKING.includes(i))){
  const check=tradeSchema.safeParse({...shared,...execution});
  if(!check.success){flag('invalid');error=check.error.issues[0]?.message;}
 }
 const blocked=issues.some(i=>BLOCKING.includes(i));
 const trace:Trace={resultSource:resultSource as Trace['resultSource'],pnlCheck,expectedPnl,rKind,outcome};
 return {status:blocked?'needs_fix':'ready',issues,mapped:{...(blocked?{}:{shared,executions:[execution]}),preview,rImported,trace,problems,...(error?{error}:{})}};
}

/** Same account, same instrument, open time within ±60 s and same size: already in the journal (or earlier in the file). */
export function duplicateKey(p:{accountId:string;symbol:string;date:string|null;time:string|null;size:string|null}){
 if(!p.date||!p.time)return null;
 return {accountId:p.accountId,symbol:p.symbol.toUpperCase(),at:Date.parse(`${p.date}T${p.time.length===5?`${p.time}:00`:p.time}Z`),size:p.size?Number(p.size):null};
}
export function isDuplicate(a:NonNullable<ReturnType<typeof duplicateKey>>,b:NonNullable<ReturnType<typeof duplicateKey>>){
 return a.accountId===b.accountId&&a.symbol===b.symbol&&Math.abs(a.at-b.at)<=60000&&(a.size===null||b.size===null?a.size===b.size:Math.abs(a.size-b.size)<1e-9);
}
