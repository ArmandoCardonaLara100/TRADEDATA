/**
 * Excel (.xlsx) reading for journal imports. Formulas are never evaluated: only
 * the value Excel saved with the file is read. Macro workbooks, XML entities and
 * oversized archives are refused. Date-formatted cells come out as
 * "YYYY-MM-DD HH:MM:SS" so the importer reads them like any other date.
 */
import {unzipSync,strFromU8} from 'fflate';
import {XMLParser} from 'fast-xml-parser';
import {ImportFileError,MAX_COLUMNS,MAX_ROWS} from './csv';

/** `typed[i]`: every filled cell of column i was a number cell in Excel (so its value is exact, with a dot decimal). */
export interface Sheet{name:string;headers:string[];rows:string[][];typed:boolean[]}
type Node=Record<string,unknown>;
const object=(x:unknown)=>(x&&typeof x==='object'?x:{}) as Node;
const array=(x:unknown):unknown[]=>x===undefined?[]:Array.isArray(x)?x:[x];
const text=(x:unknown):string=>x===undefined||x===null?'':typeof x==='object'?text(object(x)['#text']):String(x);

const MAX_ENTRIES=5000,MAX_EXPANDED=200*1024*1024,MAX_ENTRY=120*1024*1024,MAX_CELLS=2_000_000;
/** Built-in number formats that are dates or times (ECMA-376 §18.8.30). */
const DATE_FORMATS=new Set([14,15,16,17,18,19,20,21,22,27,30,36,45,46,47,50,57]);
const pad=(n:number)=>String(n).padStart(2,'0');

/** Excel serial day (1900 system, or 1904) to "YYYY-MM-DD HH:MM:SS" (time left out at midnight). */
export function serialToText(serial:number,date1904=false){
 const ms=Math.round((serial+(date1904?1462:0)-25569)*86400000),d=new Date(ms);
 if(!Number.isFinite(ms))return '';
 const day=`${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`;
 const secs=d.getUTCHours()*3600+d.getUTCMinutes()*60+d.getUTCSeconds();
 return secs?`${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`:day;
}
/** "AB12" -> column index 27 (0-based). */
const columnIndex=(ref:string)=>{const letters=/^[A-Z]+/.exec(ref)?.[0]??'';let n=0;for(const c of letters)n=n*26+(c.charCodeAt(0)-64);return n-1;};
const isDateFormat=(code:string)=>{const c=code.replace(/"[^"]*"|\[[^\]]*\]|\\./g,'');return /[dy]/i.test(c)||(/h/i.test(c)&&/s|m/i.test(c));};
/** Clean number text: no float noise (0.30000000000000004 -> 0.3). */
const numberText=(v:string)=>{const n=Number(v);return Number.isFinite(n)?String(Number(n.toPrecision(15))):v;};

/** Every visible sheet as raw rows (empty rows dropped), before any header is chosen. */
export function readXlsxGrids(bytes:Uint8Array):{name:string;rows:string[][];numeric:boolean[][]}[]{
 if(!(bytes[0]===0x50&&bytes[1]===0x4b))throw new ImportFileError('binary','This is not an .xlsx workbook.');
 let entries=0,expanded=0;
 let files:Record<string,Uint8Array>;
 try{files=unzipSync(bytes,{filter:f=>{
  entries++;expanded+=f.originalSize;
  if(entries>MAX_ENTRIES||expanded>MAX_EXPANDED||f.originalSize>MAX_ENTRY)throw new ImportFileError('too_many_rows','The workbook is too large once unpacked.');
  if(/\.\.|^\//.test(f.name))throw new ImportFileError('binary','The workbook contains unsafe file names.');
  return /^(\[Content_Types\]\.xml|xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/sharedStrings\.xml|xl\/styles\.xml|xl\/worksheets\/[^/]+\.xml|xl\/vbaProject\.bin)$/.test(f.name);
 }});}catch(e){if(e instanceof ImportFileError)throw e;throw new ImportFileError('binary','This workbook could not be opened.');}
 const types=files['[Content_Types].xml']?strFromU8(files['[Content_Types].xml']):'';
 if(!types||!files['xl/workbook.xml'])throw new ImportFileError('binary','This is not an .xlsx workbook.');
 if(files['xl/vbaProject.bin']||/macroEnabled|vbaProject/i.test(types))throw new ImportFileError('binary','Workbooks with macros (.xlsm) are not accepted. Save it as .xlsx without macros.');
 // Character references (&#243;, &#xF3;) are decoded once, like named ones; entity declarations stay refused below.
 const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false,processEntities:true,htmlEntities:true,trimValues:false,removeNSPrefix:true});
 const xml=(name:string)=>{if(!files[name])return {};const content=strFromU8(files[name]);if(/<!DOCTYPE|<!ENTITY/i.test(content))throw new ImportFileError('binary','XML entity declarations are not accepted.');return object(parser.parse(content));};
 const shared=array(object(xml('xl/sharedStrings.xml').sst).si).map(s=>{const n=object(s);return n.t!==undefined?text(n.t):array(n.r).map(r=>text(object(r).t)).join('');});
 // Which cell styles are dates.
 const styles=object(xml('xl/styles.xml').styleSheet);
 const custom=new Map(array(object(styles.numFmts).numFmt).map(f=>{const n=object(f);return [Number(text(n['@_numFmtId'])),text(n['@_formatCode'])] as [number,string];}));
 const dateStyle=array(object(styles.cellXfs).xf).map(x=>{const id=Number(text(object(x)['@_numFmtId']));return DATE_FORMATS.has(id)||(custom.has(id)&&isDateFormat(custom.get(id)!));});
 const workbook=object(xml('xl/workbook.xml').workbook);
 const date1904=['1','true'].includes(text(object(workbook.workbookPr)['@_date1904']).toLowerCase());
 const rels=new Map(array(object(xml('xl/_rels/workbook.xml.rels').Relationships).Relationship).map(r=>{const n=object(r);return [text(n['@_Id']),text(n['@_Target'])];}));
 const out:{name:string;rows:string[][];numeric:boolean[][]}[]=[];let cells=0;
 for(const raw of array(object(workbook.sheets).sheet)){
  const s=object(raw),name=text(s['@_name']).slice(0,100),state=text(s['@_state']);
  if(state==='hidden'||state==='veryHidden')continue;
  const target=rels.get(text(s['@_r:id']??s['@_id']))||'';
  const path=target.startsWith('/')?target.slice(1):target.startsWith('xl/')?target:`xl/${target}`;
  if(!/^xl\/worksheets\/[^/]+\.xml$/.test(path)||!files[path])continue;
  const grid:string[][]=[],kinds:boolean[][]=[];let lastRow=-1;
  for(const row of array(object(object(xml(path).worksheet).sheetData).row)){
   // Positions are optional in the format: without them, rows and cells follow in order.
   const r=object(row),given=Number(text(r['@_r'])),rowIndex=Number.isFinite(given)&&given>0?given-1:lastRow+1;lastRow=rowIndex;
   if(!(rowIndex>=0)||rowIndex>MAX_ROWS+50)continue;
   const values:string[]=[],numeric:boolean[]=[];
   for(const cell of array(r.c)){
    const c=object(cell),ref=text(c['@_r']),col=ref?columnIndex(ref):values.length;
    if(col<0||col>=MAX_COLUMNS*2)continue;
    if(++cells>MAX_CELLS)throw new ImportFileError('too_many_rows','The workbook has too many cells.');
    const type=text(c['@_t']),v=text(c.v),style=Number(text(c['@_s'])||0);
    let value='';
    if(type==='s')value=shared[Number(v)]??'';
    else if(type==='inlineStr')value=(()=>{const is=object(c.is);return is.t!==undefined?text(is.t):array(is.r).map(x=>text(object(x).t)).join('');})();
    else if(type==='b')value=v==='1'?'TRUE':'FALSE';
    else if(type==='e')value='';
    else if(type==='str'||type==='d')value=v;
    else if(v!=='')value=dateStyle[style]?serialToText(Number(v),date1904):(numeric[col]=true,numberText(v));
    values[col]=value.trim();
   }
   grid[rowIndex]=values;kinds[rowIndex]=numeric;
  }
  const keep=grid.map((r,i)=>r&&r.some(v=>v)?i:-1).filter(i=>i>=0);
  const rows=keep.map(i=>Array.from({length:grid[i].length},(_,k)=>grid[i][k]??''));
  if(rows.length)out.push({name,rows,numeric:keep.map(i=>kinds[i]??[])});
 }
 if(!out.length)throw new ImportFileError('empty','The workbook has no sheets with data.');
 return out;
}

/** Each sheet as a header row and data rows. */
export function readXlsx(bytes:Uint8Array):Sheet[]{
 const out:Sheet[]=[];
 for(const {name,rows,numeric} of readXlsxGrids(bytes)){
  const [head,...data]=rows,dataNumeric=numeric.slice(1);
  if(data.length>MAX_ROWS)throw new ImportFileError('too_many_rows',`Sheets can have up to ${MAX_ROWS.toLocaleString('en-US')} rows.`);
  const width=Math.min(MAX_COLUMNS,Math.max(head.length,...data.map(r=>r.length)));
  const seen=new Map<string,number>();
  const headers=Array.from({length:width},(_,i)=>{let h=(head[i]??'').replace(/\s+/g,' ').trim()||`Column ${i+1}`;const n=seen.get(h)??0;seen.set(h,n+1);if(n)h=`${h} (${n+1})`;return h.slice(0,120);});
  const typed=headers.map((_,i)=>{let any=false;for(let k=0;k<data.length;k++){if(!(data[k][i]??''))continue;if(!dataNumeric[k]?.[i])return false;any=true;}return any;});
  out.push({name,headers,rows:data.map(r=>headers.map((_,i)=>r[i]??'')),typed});
 }
 if(!out.length)throw new ImportFileError('empty','The workbook has no sheets with data.');
 return out;
}

/** Several sheets as one table: columns follow the first sheet; others match by column name. */
export function combineSheets(sheets:Sheet[]):{headers:string[];rows:string[][];typed:boolean[]}{
 const headers=[...sheets[0].headers];
 for(const s of sheets.slice(1))for(const h of s.headers)if(!headers.includes(h)&&headers.length<MAX_COLUMNS)headers.push(h);
 const rows=sheets.flatMap(s=>s.rows.map(r=>headers.map(h=>{const i=s.headers.indexOf(h);return i>=0?r[i]:'';})));
 if(rows.length>MAX_ROWS)throw new ImportFileError('too_many_rows',`Imports can have up to ${MAX_ROWS.toLocaleString('en-US')} rows.`);
 const typed=headers.map(h=>sheets.every(s=>{const i=s.headers.indexOf(h);return i<0||s.typed[i]||s.rows.every(r=>!r[i]);})&&sheets.some(s=>{const i=s.headers.indexOf(h);return i>=0&&s.typed[i];}));
 return {headers,rows,typed};
}
