/**
 * Step 3 "Revisar valores": how each column was read, with real examples from the file,
 * and which rows need the trader. Pure functions (no database), shared by the server and tests.
 */
import {parseDateTime,type DateOrder,type Mapping,type Target} from './fields';
import {detectDateFormat,detectNumberFormat,dayMonthAmbiguous,readDirection,readNumber,readOutcome,type NumberFormat,type Outcome} from './normalize';
import {BLOCKING,WARNINGS,type MappedRow,type Problem} from './map-rows';
import {fold} from './fields';

export const NUMERIC_TARGETS:Target[]=['entry','exit','stop','target','size','netPnl','grossPnl','commission','swap','rResult'];
/** Row number as the trader sees it in the file (row 1 is the header). */
export const fileRow=(rowIndex:number)=>rowIndex+2;

export interface NumberChoice{header:string;target:Target;format:NumberFormat|null;source:'excel'|'detected'|'chosen'|null;needsChoice:boolean;conflict:boolean;suggested:NumberFormat|null}
/**
 * The decimal separator used for each numeric column: Excel number cells are exact; otherwise the
 * trader's choice, else what the column's values establish. Columns they can't establish are left
 * unset, so only their unambiguous values are read.
 */
export function numberFormatsFor(headers:string[],rows:string[][],mapping:Mapping,chosen:Record<string,NumberFormat>,typed:Set<string>):NumberChoice[]{
 const out:NumberChoice[]=[];
 const detections=headers.map((h,i)=>NUMERIC_TARGETS.includes(mapping[h] as Target)?detectNumberFormat(rows.map(r=>r[i]??'')):null);
 // A suggestion for undecided columns: what the file's other columns use (never applied without the trader).
 const votes={dot:0,comma:0};detections.forEach(d=>{if(d&&d.format&&(d.dot||d.comma))votes[d.format]++;});
 const suggested:NumberFormat|null=votes.comma>votes.dot?'comma':votes.dot>votes.comma?'dot':null;
 headers.forEach((h,i)=>{const d=detections[i];if(!d)return;
  const target=mapping[h] as Target;
  if(typed.has(h)){out.push({header:h,target,format:'dot',source:'excel',needsChoice:false,conflict:false,suggested:null});return;}
  if(chosen[h]){out.push({header:h,target,format:chosen[h],source:'chosen',needsChoice:false,conflict:d.conflict,suggested:null});return;}
  out.push({header:h,target,format:d.format,source:d.format?'detected':null,needsChoice:!d.format&&(d.ambiguous>0||d.conflict),conflict:d.conflict,suggested:d.format?null:suggested});
 });
 return out;
}

export interface DateChoice{header:string|null;order:'mdy'|'dmy'|null;source:'detected'|'chosen'|null;needsChoice:boolean;conflict:boolean;kind:string}
export function dateFormatFor(headers:string[],rows:string[][],mapping:Mapping,chosen:DateOrder):DateChoice{
 const i=headers.findIndex(h=>mapping[h]==='openTime');
 if(i<0)return {header:null,order:null,source:null,needsChoice:false,conflict:false,kind:'empty'};
 const d=detectDateFormat(rows.map(r=>r[i]??''));
 if(chosen!=='auto')return {header:headers[i],order:chosen,source:'chosen',needsChoice:false,conflict:d.conflict,kind:d.kind};
 return {header:headers[i],order:d.order,source:d.order?'detected':null,needsChoice:!d.order&&(d.ambiguous>0||d.conflict),conflict:d.conflict,kind:d.kind};
}

type Example={original:string;value:string|number|null};
export interface FieldCards{
 date:{header:string|null;order:'mdy'|'dmy'|null;source:DateChoice['source'];needsChoice:boolean;conflict:boolean;kind:string;examples:Example[];ok:number;total:number;badRows:number[]};
 numbers:(NumberChoice&{examples:Example[];ok:number;total:number;badRows:number[]})[];
 direction:{header:string|null;values:{raw:string;count:number;side:'long'|'short'|null;source:'builtin'|'custom'|null}[]};
 outcome:{header:string;values:{raw:string;count:number;outcome:Outcome|null}[]}|null;
 result:{bySource:Record<'file'|'outcome'|'gross'|'prices'|'r',number>;check:{match:number;mismatch:number;unverifiable:number}};
 risk:{sizeHeader:string|null;withStop:number;noStop:number;kinds:{calculated:number;estimated:number;from_file:number;missing:number}};
}

/** Two informative examples: values with separators, signs or currency first. */
function pickExamples<T>(items:{original:string;value:T}[]):{original:string;value:T}[]{
 const score=(s:string)=>(/[.,]/.test(s)?2:0)+(/[-()]/.test(s)?2:0)+(/[^\d.,\s()-]/.test(s)?1:0);
 const seen=new Set<string>();
 return [...items].sort((a,b)=>score(b.original)-score(a.original)).filter(x=>{if(seen.has(x.original))return false;seen.add(x.original);return true;}).slice(0,2);
}

export function describeFields(o:{headers:string[];rows:{index:number;cells:string[]}[];mapping:Mapping;date:DateChoice;numbers:NumberChoice[];directionMap:Record<string,'long'|'short'>;results:MappedRow[]}):FieldCards{
 const {headers,rows,mapping}=o,col=(t:Target)=>headers.findIndex(h=>mapping[h]===t);
 // Dates.
 const di=col('openTime'),dateItems:{original:string;value:string|null}[]=[],badDates:number[]=[];let dateOk=0,dateTotal=0;
 if(di>=0)for(const r of rows){const v=(r.cells[di]??'').trim();if(!v)continue;dateTotal++;
  const w=o.date.order||!dayMonthAmbiguous(v)?parseDateTime(v,o.date.order??'auto'):null;
  if(w){dateOk++;dateItems.push({original:v,value:w.time?`${w.date} ${w.time.slice(0,5)}`:w.date});}else badDates.push(fileRow(r.index));}
 // Numbers, column by column.
 const numbers=o.numbers.map(n=>{const i=headers.indexOf(n.header),items:{original:string;value:number|null}[]=[],bad:number[]=[];let ok=0,total=0;
  for(const r of rows){const v=(r.cells[i]??'').trim();if(!v)continue;total++;const read=readNumber(v,n.format);
   if(read.status==='ok'){ok++;items.push({original:v,value:read.value});}else bad.push(fileRow(r.index));}
  return {...n,examples:pickExamples(items),ok,total,badRows:bad.slice(0,50)};});
 // Distinct direction and outcome values.
 const distinct=(i:number)=>{const m=new Map<string,number>();if(i>=0)for(const r of rows){const v=(r.cells[i]??'').trim();if(v)m.set(v,(m.get(v)??0)+1);}return [...m.entries()].sort((a,b)=>b[1]-a[1]).slice(0,100);};
 const dirI=col('direction');
 const direction={header:dirI>=0?headers[dirI]:null,values:distinct(dirI).map(([raw,count])=>{const custom=o.directionMap[fold(raw)];const d=readDirection(raw,{});
  return {raw,count,side:custom??(d.status==='ok'?d.value:null),source:custom?'custom' as const:d.status==='ok'?'builtin' as const:null};})};
 const outI=col('outcome');
 const outcome=outI>=0?{header:headers[outI],values:distinct(outI).map(([raw,count])=>{const r=readOutcome(raw);return {raw,count,outcome:r.status==='ok'?r.value:null};})}:null;
 // Result and risk, from the mapped rows.
 const bySource={file:0,outcome:0,gross:0,prices:0,r:0},check={match:0,mismatch:0,unverifiable:0},kinds={calculated:0,estimated:0,from_file:0,missing:0};let withStop=0,noStop=0;
 for(const m of o.results){const t=m.mapped.trace;if(t.resultSource)bySource[t.resultSource]++;if(t.pnlCheck!=='na')check[t.pnlCheck]++;kinds[t.rKind]++;if(m.issues.includes('no_stop'))noStop++;else if(m.mapped.shared?.stopPrice)withStop++;}
 const si=col('size');
 return {
  date:{...o.date,examples:pickExamples(dateItems).slice(0,2),ok:dateOk,total:dateTotal,badRows:badDates.slice(0,50)},
  numbers,direction,outcome,result:{bySource,check},risk:{sizeHeader:si>=0?headers[si]:null,withStop,noStop,kinds},
 };
}

/** How the review shows a row: valid, warning, check, error, skipped or duplicate. */
export type RowState='valid'|'warning'|'check'|'error'|'skipped'|'duplicate'|'imported';
export function rowState(status:string,issues:string[],imported=false):RowState{
 if(imported)return 'imported';
 if(status==='skipped')return 'skipped';if(status==='duplicate')return 'duplicate';
 if(issues.some(i=>BLOCKING.includes(i as never)))return 'error';
 if(issues.includes('from_pdf'))return 'check';
 if(issues.some(i=>WARNINGS.includes(i as never)&&i!=='no_stop'))return 'warning';
 return 'valid';
}

/** The problems of a row worth showing in "Filas con problemas" (no-stop alone is not a problem). */
export const shownProblems=(problems:Problem[])=>problems.filter(p=>p.issue!=='no_stop'&&p.issue!=='from_pdf');

const csvCell=(v:unknown)=>{const s=v===null||v===undefined?'':String(v);return /[",\n;]/.test(s)||/^[=+\-@]/.test(s)?`"${(/^[=+\-@]/.test(s)?`'${s}`:s).replace(/"/g,'""')}"`:s;};
/** The downloadable report: every row of the file, its state, why, and what was corrected. */
export function reportCsv(o:{headers:string[];rows:{index:number;cells:string[];status:string;issues:string[];problems:Problem[];fix:Record<string,string>|null;imported:boolean}[];label:(key:string)=>string}){
 const head=[o.label('row'),o.label('state'),o.label('problems'),o.label('corrections'),...o.headers];
 const lines=[head.map(csvCell).join(',')];
 for(const r of o.rows){
  const state=rowState(r.status,r.issues,r.imported);
  const problems=r.problems.filter(p=>p.issue!=='from_pdf').map(p=>`${o.label(`problem.${p.issue}`)}${p.original?` (${p.original})`:''}`).join(' · ');
  const fixes=r.fix?Object.entries(r.fix).map(([k,v])=>`${k}=${v===''?'∅':v}`).join(' · '):'';
  lines.push([fileRow(r.index),o.label(`state.${state}`),problems,fixes,...o.headers.map((_,i)=>r.cells[i]??'')].map(csvCell).join(','));
 }
 return '﻿'+lines.join('\r\n')+'\r\n';
}
