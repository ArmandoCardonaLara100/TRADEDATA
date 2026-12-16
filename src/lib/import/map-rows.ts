/**
 * Rows of an imported file -> the payload the journal saves (save_trade_idea),
 * with the problems of each row. R is always recalculated the app's way:
 * net P&L ÷ (starting balance × risk), risk from the stop loss when there is one,
 * otherwise the account's default risk (shown as estimated). An R column in the
 * file is kept only for reference.
 */
import {tradeSchema} from '@/lib/validation/schemas';
import {defaultPointValue,plannedRewardRisk} from '@/lib/analytics/session';
import {convertWallTime,fold,parseClock,parseDateTime,type DateOrder,type Mapping,type Target} from './fields';
import {dayMonthAmbiguous,readDirection,readNumber,readOutcome,signResult,type NumberFormat,type Outcome} from './normalize';

export type Issue='from_pdf'|'missing_date'|'bad_date'|'date_format'|'missing_instrument'|'unknown_instrument'|'missing_direction'|'unknown_direction'|'missing_result'|'bad_number'|'number_format'|'unknown_outcome'|'result_conflict'|'bad_size'|'stop_wrong_side'|'close_before_open'|'unknown_account'|'invalid'|'duplicate'|'no_stop'|'pnl_mismatch'|'kept_after_edit';
/** Problems that keep a row out of the import until the trader fixes or skips it. */
export const BLOCKING:Issue[]=['missing_date','bad_date','date_format','missing_instrument','unknown_instrument','missing_direction','unknown_direction','missing_result','bad_number','number_format','unknown_outcome','result_conflict','bad_size','stop_wrong_side','close_before_open','unknown_account','invalid','pnl_mismatch'];
/** Worth a look, but the row can be imported (they never change what the trade means). */
export const WARNINGS:Issue[]=['no_stop','from_pdf'];
/** Decided once for the whole file in a field card, not row by row. */
export const GROUPED:Issue[]=['date_format','number_format','unknown_direction','unknown_instrument'];
export type RowStatus='ready'|'needs_fix'|'duplicate'|'skipped';
/** Corrections typed in the review. Numbers arrive already normalized ("-109.5"); '' clears a value. */
export type RowFix=Partial<Record<'date'|'time'|'symbol'|'direction'|'netPnl'|'size'|'stop'|'target'|'entry'|'exit'|'commission'|'closeTime'|'keep',string>>;
/**
 * A correction the app made by itself because only one reading was possible. It is shown in
 * "Corregidas automáticamente" and can be undone (its key goes to the import's `noAuto`).
 */
export type AutoKind='alias'|'sign_outcome'|'sign_prices'|'direction';
export interface AutoFix{kind:AutoKind;key:string;field:Target;original:string;value:string;reason?:string}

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
 resolveSymbol:(raw:string)=>{instrumentId:string;symbol:string;source?:'catalog'|'alias'|'user'}|null;
 /** Row key for undoable corrections ("12"), and the corrections the trader undid ("sign:12", "alias:ORO"). */
 rowKey?:string;noAuto?:ReadonlySet<string>;
 /** The result column writes losses with a minus sign somewhere in the file (so a bare number is a gain). */
 resultHasNegatives?:boolean;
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
 /** The side the prices point to (a bare result read as a gain): the suggestion for an unknown direction value. */
 dirGuess?:'long'|'short'|null;
 /** The instrument's contract size is unknown, so prices can't be checked. */
 noContract?:boolean;
}
/** One problem of a row: which field, what the file says, and a suggestion when there is a safe one
 * (a wrong-side stop: the price to use as take profit; a P&L that doesn't match: the calculated one). */
export interface Problem{issue:Issue;field?:Target;original?:string;suggestion?:string;
 /** Why, and where a suggestion comes from: {reason:'day_out_of_month',day:31,month:2} · {from:'prices'} · {from:'neighbors'} · {from:'file',symbol:'XAUUSD'}. */
 detail?:Record<string,string|number>}
export interface MappedRow{status:RowStatus;issues:Issue[];mapped:{shared?:Record<string,unknown>;executions?:Record<string,unknown>[];preview:Preview;rImported:number|null;error?:string;trace:Trace;problems:Problem[];auto:AutoFix[]}}

const cleanText=(s:string,max:number)=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[ \t]+/g,' ').trim().slice(0,max);
const MINDSET:[RegExp,string][]=[[/^(calm|calma|neutral|tranquilo|relaxed)$/,'neutral'],[/^(confident|confidence|confianza|seguro|trust)$/,'trust'],[/^(fear|miedo|scared)$/,'fear'],[/^(fomo)$/,'fomo'],[/^(anxiety|anxious|ansiedad|ansioso|nervous|nervioso)$/,'anxiety'],[/^(euphoria|euforia|greedy|greed|codicia)$/,'euphoria']];
const money=(n:number)=>String(Math.round(n*100)/100);
const NUMERIC:Target[]=['entry','exit','stop','target','size','netPnl','grossPnl','commission','swap','rResult'];

/** Map one row. `fix` holds values the trader typed in the review. The file's cells are never changed. */
export function mapRow(headers:string[],cells:string[],o:MapOptions,fix:RowFix={}):MappedRow{
 const issues:Issue[]=[],problems:Problem[]=[];
 const flag=(issue:Issue,field?:Target,original?:string,suggestion?:string,detail?:Problem['detail'])=>{if(!issues.includes(issue))issues.push(issue);problems.push({issue,...(field?{field}:{}),...(original!==undefined?{original}:{}),...(suggestion!==undefined?{suggestion}:{}),...(detail?{detail}:{})});};
 const auto:AutoFix[]=[],undone=(key:string)=>Boolean(o.noAuto?.has(key)),rowKey=o.rowKey??'';
 const keep=new Set((fix.keep??'').split(',').filter(Boolean));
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
  if(!w)flag('bad_date','openTime',openRaw,undefined,impossibleDate(openRaw,fix.date?'mdy':o.dateOrder));
  else{const clock=!w.time&&one('openClock')?parseClock(one('openClock')):null;const local=convertWallTime({...w,time:w.time??clock?.time??null,offsetMinutes:w.offsetMinutes??clock?.offset??null},o.fromZone,o.toZone);date=local.date;time=local.time;}}
 let duration:number|null=null,closedAt:string|null=null;
 // A close column, or the end of a Notion date range ("start → end"). Closing before opening is an error.
 const closeRaw=fix.closeTime!==undefined?fix.closeTime:(one('closeTime')||(openRaw.includes('→')?openRaw.split('→')[1].trim():''));
 if(date&&time&&closeRaw){
  if(o.dateOrder==='auto'&&dayMonthAmbiguous(closeRaw))flag('date_format','closeTime',closeRaw);
  else{const c=parseDateTime(closeRaw,o.dateOrder);
   if(!c)flag('bad_date','closeTime',closeRaw);
   else if(c.time){const cl=convertWallTime(c,o.fromZone,o.toZone);if(cl.time){const mins=(Date.parse(`${cl.date}T${cl.time}Z`)-Date.parse(`${date}T${time}Z`))/60000;
    if(mins<0)flag('close_before_open','closeTime',closeRaw);else if(mins<1e7){duration=Math.round(mins);closedAt=`${cl.date} ${cl.time}`;}}}}
 }
 // Instrument. A built-in alias ("ORO" → XAUUSD) is an automatic, undoable correction.
 const rawSymbol=(fix.symbol??one('instrument')).trim();
 const resolved=rawSymbol?o.resolveSymbol(rawSymbol):null;
 if(!rawSymbol)flag('missing_instrument','instrument');else if(!resolved)flag('unknown_instrument','instrument',rawSymbol);
 if(resolved?.source==='alias'&&fix.symbol===undefined)auto.push({kind:'alias',key:`alias:${symbolKeyOf(rawSymbol)}`,field:'instrument',original:rawSymbol,value:resolved.symbol});
 const symbol=resolved?.symbol??rawSymbol.toUpperCase().slice(0,30);
 // Prices and size. Every value that is there must read cleanly.
 const entry=num('entry').value,exit=num('exit').value,stopRead=num('stop'),target=num('target').value,size=num('size').value;
 const pvFor=(price:number|null)=>price?(o.pointValue?.(symbol,price)??defaultPointValue(symbol,price)):null;
 const pv=size&&size>0?pvFor(entry):null;
 // Result as the file writes it (before any direction is known), with its Won/Lost column.
 const commission=Math.abs(num('commission').value??0),swap=num('swap').value??0,swapGain=Math.max(0,swap);
 const costs=commission+Math.max(0,-swap);
 const rImported=num('rResult').value;
 const outcomeRaw=one('outcome'),outcomeRead=outcomeRaw?readOutcome(outcomeRaw):{status:'empty' as const};
 const outcome=outcomeRead.status==='ok'?outcomeRead.value:null;
 const netRead=num('netPnl'),gross=num('grossPnl').value;
 const tol=(expected:number)=>Math.max(1,Math.abs(expected)*0.02)+commission;
 // Side. An unknown value ("X") is decided once in the Dirección card; until then, prices and a result
 // whose sign is reliable can settle it (an automatic, undoable correction).
 const dirRaw=fix.direction??one('direction'),dir=readDirection(dirRaw,o.directionMap);
 let side=dir.status==='ok'?dir.value:null,dirGuess:'long'|'short'|null=null;
 if(entry!==null&&exit!==null&&exit!==entry&&netRead.value!==null&&netRead.value!==0){
  const fileNet=outcome==='loss'&&!netRead.explicitSign?-Math.abs(netRead.value):netRead.value,up=exit>entry;
  dirGuess=(up===(fileNet>0))?'long':'short';
  const reliableSign=netRead.explicitSign||outcome!==null||Boolean(o.resultHasNegatives);
  // With the contract size, the amount must match the prices too.
  const amountFits=pv?Math.abs(Math.abs(fileNet)-Math.abs((exit-entry)*size!*pv))<=tol(fileNet):true;
  if(dir.status==='unknown'&&fix.direction===undefined&&reliableSign&&amountFits&&!undone(`dir:${rowKey}`)){
   side=dirGuess;
   auto.push({kind:'direction',key:`dir:${rowKey}`,field:'direction',original:dirRaw,value:side,reason:`${up?'up':'down'}_${fileNet>0?'profit':'loss'}`});
  }
 }
 if(!side){if(dir.status==='empty')flag('missing_direction','direction');else if(dir.status==='unknown')flag('unknown_direction','direction',dirRaw);}
 let stop=stopRead.value;
 // A size of zero: with the result, both prices and the contract size, the size that explains it is suggested.
 if(size!==null&&size<=0){
  const moveValue=entry!==null&&exit!==null&&exit!==entry?Math.abs(exit-entry)*(pvFor(entry)??0):0,res=netRead.value;
  const lots=moveValue>0&&res?Math.abs(res)/moveValue:null,rounded=lots!==null?Math.round(lots*100)/100:null;
  const clean=rounded!==null&&rounded>0&&Math.abs(lots!-rounded)<=rounded*0.01;
  flag('bad_size','size',fix.size??one('size'),clean?String(rounded):undefined,clean?{from:'prices'}:undefined);
 }
 // A stop on the wrong side of the entry is never swapped silently; when it lines up as a target, that is suggested.
 if(stop!==null&&entry!==null&&side&&(side==='long'?stop>=entry:stop<=entry)){
  flag('stop_wrong_side','stop',fix.stop??one('stop'),target===null&&stop!==entry?String(stop):undefined);stop=null;
 }
 // Result: the file's P&L (its sign, or the Won/Lost column), else gross, else exit and size, else R × default risk.
 let net:number|null=null,resultSource:Trace['resultSource']=null;
 const signKey=`sign:${rowKey}`;
 const signed=(value:number,explicit:boolean,field:Target)=>{
  // The trader chose to keep the file's value over its Won/Lost column.
  if(keep.has('sign'))return value;
  if(outcomeRead.status==='unknown'&&!explicit){flag('unknown_outcome','outcome',outcomeRaw);return null;}
  const s=signResult(value,explicit,outcome);
  if(s.conflict){flag('result_conflict',field,`${fix.netPnl??one(field)} · ${outcomeRaw}`,String(-value));return null;}
  // A loss written without a minus sign gets it from the Won/Lost column: automatic and undoable.
  if(s.source==='outcome'&&s.value!==value){
   if(undone(signKey)){flag('result_conflict',field,`${one(field)} · ${outcomeRaw}`,String(s.value));return null;}
   auto.push({kind:'sign_outcome',key:signKey,field,original:one(field),value:String(s.value),reason:outcomeRaw});
  }
  if(s.source==='outcome')resultSource='outcome';
  return s.value;
 };
 if(netRead.value!==null){net=signed(netRead.value,netRead.explicitSign||fix.netPnl!==undefined,'netPnl');if(net!==null&&resultSource===null)resultSource='file';}
 else if(!issues.includes('bad_number')&&!issues.includes('number_format')){
  if(gross!==null){const g=signed(gross,num('grossPnl').explicitSign,'grossPnl');if(g!==null){net=g-costs+swapGain;resultSource=resultSource??'gross';}}
  else if(entry!==null&&exit!==null&&size&&size>0&&pv&&side){net=(side==='long'?exit-entry:entry-exit)*size*pv-costs+swapGain;resultSource='prices';}
 }
 // What the prices say the result is (only with the instrument's contract size).
 const fromPrices=entry!==null&&exit!==null&&size&&size>0&&pv&&side?Math.round(((side==='long'?exit-entry:entry-exit)*size*pv-costs+swapGain)*100)/100:null;
 // A result that isn't a number: the one from the prices is offered (never applied on its own).
 const badResult=problems.find(p=>p.issue==='bad_number'&&p.field==='netPnl');
 if(badResult&&fromPrices!==null){badResult.suggestion=String(fromPrices);badResult.detail={from:'prices'};}
 const initial=account?Number(account.initialBalance):0;
 let rFromFile=false;
 if(net===null&&resultSource===null&&!problems.some(p=>p.field==='netPnl'||p.field==='grossPnl'||p.field==='outcome')&&rImported!==null&&account?.defaultRiskPercent&&initial>0){net=rImported*initial*Number(account.defaultRiskPercent);rFromFile=true;resultSource='r';}
 if(net===null&&!problems.some(p=>['netPnl','grossPnl','outcome'].includes(p.field??'')||p.issue==='bad_number'||p.issue==='number_format'))flag('missing_result','netPnl',undefined,fromPrices!==null?String(fromPrices):undefined,fromPrices!==null?{from:'prices'}:undefined);
 // The file's result against its own prices, only where the instrument's contract size is known.
 let pnlCheck:Trace['pnlCheck']='na',expectedPnl:number|null=null;
 const source=resultSource as Trace['resultSource'];
 if(net!==null&&(source==='file'||source==='outcome')&&entry!==null&&exit!==null&&size&&size>0&&side){
  if(!pv)pnlCheck='unverifiable';
  else{expectedPnl=fromPrices!;
   pnlCheck=Math.abs(net-expectedPnl)<=tol(expectedPnl)?'match':'mismatch';
   // 50× apart or more: the size is in units or contracts, not lots (TraderSync "Volume": 100000), so it can't be checked.
   if(pnlCheck==='mismatch'&&net!==0&&expectedPnl!==0&&(Math.abs(expectedPnl/net)>=50||Math.abs(net/expectedPnl)>=50))pnlCheck='unverifiable';
   // Same amount, opposite sign, a bare number and no Won/Lost column: the prices settle the sign (undoable).
   if(pnlCheck==='mismatch'&&source==='file'&&!netRead.explicitSign&&fix.netPnl===undefined&&outcome===null&&Math.abs(Math.abs(net)-Math.abs(expectedPnl))<=tol(expectedPnl)&&!undone(signKey)){
    auto.push({kind:'sign_prices',key:signKey,field:'netPnl',original:one('netPnl'),value:String(-net)});net=-net;pnlCheck='match';
   }
   // Any other difference waits for the trader: the calculated value, the file's, or skipping the row.
   if(pnlCheck==='mismatch'&&!keep.has('pnl'))flag('pnl_mismatch','netPnl',fix.netPnl??one('netPnl'),String(expectedPnl),{from:'prices'});}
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
 // Planned R:R from the levels (entry, stop, target), the same calculation as trades recorded in a session.
 const levelsRR=side&&entry!==null&&stop!==null?plannedRewardRisk(side,entry,stop,target):null;
 const plannedFromLevels=levelsRR!==null&&levelsRR>0&&levelsRR<=1000?String(Math.round(levelsRR*10000)/10000):null;
 const shared={date,tradeTime:time,symbol,...(resolved?{instrumentId:resolved.instrumentId}:{}),direction:side??'',...(closedAt?{closedAt}:{}),rewardRisk:planned&&Number(planned)>0&&Number(planned)<=1000?planned:plannedFromLevels,duration,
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
 const trace:Trace={resultSource:resultSource as Trace['resultSource'],pnlCheck,expectedPnl,rKind,outcome,dirGuess,noContract:Boolean(entry!==null&&exit!==null&&size&&size>0&&!pvFor(entry))};
 return {status:blocked?'needs_fix':'ready',issues,mapped:{...(blocked?{}:{shared,executions:[execution]}),preview,rImported,trace,problems,auto,...(error?{error}:{})}};
}

/** Same account, same instrument, open time within ±60 s and same size: already in the journal (or earlier in the file). */
export function duplicateKey(p:{accountId:string;symbol:string;date:string|null;time:string|null;size:string|null}){
 if(!p.date||!p.time)return null;
 return {accountId:p.accountId,symbol:p.symbol.toUpperCase(),at:Date.parse(`${p.date}T${p.time.length===5?`${p.time}:00`:p.time}Z`),size:p.size?Number(p.size):null};
}
export function isDuplicate(a:NonNullable<ReturnType<typeof duplicateKey>>,b:NonNullable<ReturnType<typeof duplicateKey>>){
 return a.accountId===b.accountId&&a.symbol===b.symbol&&Math.abs(a.at-b.at)<=60000&&(a.size===null||b.size===null?a.size===b.size:Math.abs(a.size-b.size)<1e-9);
}

/** Symbol as compared for aliases: letters and digits, upper case, broker suffix dropped. */
const symbolKeyOf=(raw:string)=>raw.split('.')[0].replace(/[^A-Za-z0-9]/g,'').toUpperCase().slice(0,30);
const MONTH_DAYS=(y:number,m:number)=>new Date(Date.UTC(y,m,0)).getUTCDate();
/** Why a day/month date can't exist ("31/02/2026": February has no 31st), for the explanation shown to the trader. */
export function impossibleDate(raw:string,order:DateOrder):Problem['detail']|undefined{
 const m=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/.exec(raw.trim());if(!m)return undefined;
 const a=+m[1],b=+m[2],y=+m[3];
 const [day,month]=order==='mdy'?[b,a]:order==='dmy'?[a,b]:a>12?[a,b]:b>12?[b,a]:[a,b];
 if(month<1||month>12)return {reason:'no_month',month};
 if(day>MONTH_DAYS(y,month))return {reason:'day_out_of_month',day,month};
 return undefined;
}
