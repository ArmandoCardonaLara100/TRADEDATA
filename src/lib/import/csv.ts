/**
 * CSV reading for journal imports. Never evaluates anything: cells are plain text.
 * Detects the encoding (UTF-8, else Windows-1252) and the delimiter (, ; tab |),
 * supports quoted fields with line breaks, and refuses binary files by content.
 */
export const MAX_ROWS=20000;
export const MAX_COLUMNS=300;
export const MAX_CELL=20000;

export class ImportFileError extends Error{constructor(public code:'binary'|'empty'|'too_many_rows'|'too_many_columns'|'no_header',message:string){super(message);}}

/** Looks at the first bytes: zip, PDF, executables and anything with NUL bytes is not a CSV. */
export function sniffBinary(bytes:Uint8Array){
 const head=bytes.subarray(0,8192);
 const starts=(sig:number[])=>sig.every((b,i)=>head[i]===b);
 if(starts([0x50,0x4b,0x03,0x04])||starts([0x25,0x50,0x44,0x46])||starts([0x4d,0x5a])||starts([0x7f,0x45,0x4c,0x46])||starts([0xd0,0xcf,0x11,0xe0]))return true;
 // UTF-16 files start with a byte order mark; everything else with NUL bytes is binary.
 if(starts([0xff,0xfe])||starts([0xfe,0xff]))return false;
 return head.includes(0);
}

export function decodeText(bytes:Uint8Array){
 if(bytes[0]===0xff&&bytes[1]===0xfe)return new TextDecoder('utf-16le').decode(bytes.subarray(2));
 if(bytes[0]===0xfe&&bytes[1]===0xff)return new TextDecoder('utf-16be').decode(bytes.subarray(2));
 const body=bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf?bytes.subarray(3):bytes;
 try{return new TextDecoder('utf-8',{fatal:true}).decode(body);}catch{return new TextDecoder('windows-1252').decode(body);}
}

/** The delimiter that splits the first lines into the most consistent number of columns. */
export function detectDelimiter(text:string){
 const lines=text.split(/\r?\n/).filter(l=>l.trim()).slice(0,20);
 let best=',',score=-1;
 for(const d of [',',';','\t','|']){
  const counts=lines.map(l=>{let n=0,q=false;for(const c of l){if(c==='"')q=!q;else if(c===d&&!q)n++;}return n;});
  if(!counts.length||counts[0]===0)continue;
  const same=counts.filter(c=>c===counts[0]).length,s=same*100+counts[0];
  if(s>score){score=s;best=d;}
 }
 return best;
}

/** RFC 4180 parsing with the given delimiter. */
export function parseRows(text:string,delimiter:string,limit=MAX_ROWS+2):string[][]{
 const rows:string[][]=[];let row:string[]=[],cell='',q=false;
 const push=()=>{row.push(cell.length>MAX_CELL?cell.slice(0,MAX_CELL):cell);cell='';};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else q=false;}else cell+=c;continue;}
  if(c==='"'&&cell==='')q=true;
  else if(c===delimiter)push();
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;push();if(row.some(v=>v.trim()!==''))rows.push(row);row=[];if(rows.length>=limit)return rows;}
  else cell+=c;
 }
 push();if(row.some(v=>v.trim()!==''))rows.push(row);
 return rows;
}

export interface ParsedTable{headers:string[];rows:string[][];delimiter:string}
/** A CSV file as a header row and data rows. */
export function readCsv(bytes:Uint8Array):ParsedTable{
 if(!bytes.length)throw new ImportFileError('empty','The file is empty.');
 if(sniffBinary(bytes))throw new ImportFileError('binary','This is not a CSV or text file.');
 const text=decodeText(bytes),delimiter=detectDelimiter(text),all=parseRows(text,delimiter);
 if(!all.length)throw new ImportFileError('empty','The file has no rows.');
 const [head,...rows]=all;
 if(head.length>MAX_COLUMNS)throw new ImportFileError('too_many_columns',`Files can have up to ${MAX_COLUMNS} columns.`);
 if(rows.length>MAX_ROWS)throw new ImportFileError('too_many_rows',`Files can have up to ${MAX_ROWS.toLocaleString('en-US')} rows.`);
 if(!head.some(h=>h.trim()))throw new ImportFileError('no_header','The first row must hold the column names.');
 const seen=new Map<string,number>();
 const headers=head.map((h,i)=>{let name=h.replace(/\s+/g,' ').trim()||`Column ${i+1}`;const n=seen.get(name)??0;seen.set(name,n+1);if(n)name=`${name} (${n+1})`;return name.slice(0,120);});
 return {headers,rows:rows.map(r=>headers.map((_,i)=>(r[i]??'').trim())),delimiter};
}
