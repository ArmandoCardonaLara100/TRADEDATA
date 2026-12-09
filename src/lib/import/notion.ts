/**
 * Notion "Markdown & CSV" exports (with subpages): the database CSV, one Markdown
 * page per row and the images those pages show. Rows and pages are paired by
 * title, so nested folders and a flat export ("Create folders for subpages" off)
 * both work. Exports that Notion wraps in a second ZIP are opened too.
 * Nothing is executed; HTML is stripped from page text; paths that leave the
 * archive are refused; only real PNG, JPEG, WebP and GIF files become images.
 */
import {unzipSync} from 'fflate';
import {readCsv,ImportFileError} from './csv';

export interface NotionRow{notes:string;images:{name:string;bytes:Uint8Array}[];skippedImages:number}
export interface NotionExport{csvName:string;headers:string[];rows:string[][];pages:NotionRow[];pagesWithNotes:number;images:number;skippedImages:number;pagesFound:number}

const MAX_ENTRIES=5000,MAX_EXPANDED=300*1024*1024,MAX_ENTRY=60*1024*1024;
export const MAX_IMAGES_PER_TRADE=4;
const HASH=/\s+[0-9a-f]{32}$/i;
const norm=(s:string)=>s.normalize('NFC').replace(HASH,'').replace(/\s+/g,' ').trim().toLowerCase();
const imageType=(b:Uint8Array)=>b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47?'png':b[0]===0xff&&b[1]===0xd8&&b[2]===0xff?'jpg'
 :String.fromCharCode(...b.subarray(0,4))==='RIFF'&&String.fromCharCode(...b.subarray(8,12))==='WEBP'?'webp':['GIF87a','GIF89a'].includes(String.fromCharCode(...b.subarray(0,6)))?'gif':null;

/** Unzips with limits; refuses names that leave the archive. */
function unpack(bytes:Uint8Array,budget:{entries:number;expanded:number}){
 try{return unzipSync(bytes,{filter:f=>{
  budget.entries++;budget.expanded+=f.originalSize;
  if(budget.entries>MAX_ENTRIES||budget.expanded>MAX_EXPANDED||f.originalSize>MAX_ENTRY)throw new ImportFileError('too_many_rows','The export is too large once unpacked (up to 5,000 files and 300 MB).');
  if(/(^|[\\/])\.\.([\\/]|$)|^[\\/]|^[a-z]:/i.test(f.name))throw new ImportFileError('binary','The export contains unsafe file names.');
  return !f.name.endsWith('/');
 }});}catch(e){if(e instanceof ImportFileError)throw e;throw new ImportFileError('binary','This ZIP file could not be opened.');}
}
const dirOf=(p:string)=>p.includes('/')?p.slice(0,p.lastIndexOf('/')):'';
const baseOf=(p:string)=>p.slice(p.lastIndexOf('/')+1);
/** "a/b/../c.png" -> "a/c.png"; null when it would leave the archive. */
function resolve(dir:string,ref:string){
 let rel=ref.trim().replace(/^<|>$/g,'');
 try{rel=decodeURIComponent(rel);}catch{/* keep as written */}
 if(/^[a-z][a-z0-9+.-]*:/i.test(rel)||rel.startsWith('/'))return null;
 const parts=(dir?`${dir}/${rel}`:rel).split('/'),out:string[]=[];
 for(const p of parts){if(p===''||p==='.')continue;if(p==='..'){if(!out.length)return null;out.pop();}else out.push(p);}
 return out.join('/');
}

/** Page text without the title and the property lines Notion repeats from the database. */
export function pageText(md:string,headers:string[]){
 const keys=new Set(headers.map(h=>h.trim().toLowerCase()));
 const lines=md.replace(/\r\n?/g,'\n').split('\n');
 let i=0;
 if(lines[0]?.startsWith('# '))i=1;
 while(i<lines.length&&!lines[i].trim())i++;
 while(i<lines.length&&/^([^:\n]{1,80}):\s?/.test(lines[i])&&keys.has(lines[i].slice(0,lines[i].indexOf(':')).trim().toLowerCase()))i++;
 return lines.slice(i).join('\n')
  .replace(/!\[[^\]]*\]\([^)]*\)/g,'')
  .replace(/<img\b[^>]*>/gi,'')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,'$1 ($2)')
  .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
  .replace(/<[^>]+>/g,'')
  .replace(/^\s*[-*]\s+\[( |x)\]\s+/gim,(m,x)=>x==='x'?'✓ ':'☐ ')
  .replace(/^#{1,6}\s+/gm,'')
  .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g,'$1$2')
  .replace(/\n{3,}/g,'\n\n').trim();
}
const imageRefs=(md:string)=>[...md.matchAll(/!\[[^\]]*\]\(([^)\s]+(?:\s[^)"]*)?)\)|<img\b[^>]*\bsrc="([^"]+)"/gi)].map(m=>(m[1]??m[2]??'').replace(/\s+"[^"]*"$/,'').trim()).filter(Boolean);

/** Reads a Notion export (.zip) or the database CSV on its own. */
export function readNotion(bytes:Uint8Array,fileName:string):NotionExport{
 const isZip=bytes[0]===0x50&&bytes[1]===0x4b;
 if(!isZip){const t=readCsv(bytes);return {csvName:fileName,...t,pages:t.rows.map(()=>({notes:'',images:[],skippedImages:0})),pagesWithNotes:0,images:0,skippedImages:0,pagesFound:0};}
 const budget={entries:0,expanded:0};
 let files:Record<string,Uint8Array>=unpack(bytes,budget);
 // Large exports come as a ZIP of ZIPs ("Export-…-Part-1.zip").
 if(!Object.keys(files).some(n=>n.toLowerCase().endsWith('.csv'))){
  const inner=Object.entries(files).filter(([n])=>n.toLowerCase().endsWith('.zip'));
  if(inner.length){const merged:Record<string,Uint8Array>={};for(const [,z] of inner)Object.assign(merged,unpack(z,budget));files=merged;}
 }
 const names=Object.keys(files);
 const csvs=names.filter(n=>n.toLowerCase().endsWith('.csv'));
 if(!csvs.length)throw new ImportFileError('empty','No database CSV in this export. In Notion, export the database page as “Markdown & CSV”.');
 // Prefer "<db>_all.csv" (every row, not just the current view), then the shallowest, largest CSV.
 const depth=(n:string)=>n.split('/').length;
 const csvName=[...csvs].sort((a,b)=>Number(/_all\.csv$/i.test(b))-Number(/_all\.csv$/i.test(a))||depth(a)-depth(b)||files[b].length-files[a].length)[0];
 const table=readCsv(files[csvName]),decoder=new TextDecoder();
 // Pages by title (file name without Notion's id).
 const byTitle=new Map<string,string[]>();
 for(const n of names)if(n.toLowerCase().endsWith('.md')){const k=norm(baseOf(n).replace(/\.md$/i,''));byTitle.set(k,[...(byTitle.get(k)??[]),n]);}
 const dbFolder=csvName.replace(/(_all)?\.csv$/i,'');
 for(const list of byTitle.values())list.sort((a,b)=>Number(b.startsWith(`${dbFolder}/`))-Number(a.startsWith(`${dbFolder}/`))||a.localeCompare(b));
 const csvDir=dirOf(csvName);
 let pagesWithNotes=0,images=0,skipped=0,pagesFound=0;
 const pages=table.rows.map(row=>{
  // Same title on several pages: take the one whose repeated properties match this row.
  const candidates=byTitle.get(norm(row[0]??''))??[];
  let pick=0;
  if(candidates.length>1){
   const score=(n:string)=>{const head=decoder.decode(files[n]).split('\n').slice(0,40);return table.headers.reduce((sum,h,i)=>sum+(row[i]&&head.some(l=>l.trim()===`${h}: ${row[i]}`)?1:0),0);};
   const scores=candidates.map(score);pick=scores.indexOf(Math.max(...scores));
  }
  const path=candidates.splice(pick,1)[0];
  const refs:{dir:string;ref:string}[]=[];let notes='';
  if(path){
   pagesFound++;
   const md=decoder.decode(files[path]);notes=pageText(md,table.headers);
   refs.push(...imageRefs(md).map(ref=>({dir:dirOf(path),ref})));
  }
  // Files attached in a "Files & media" property are listed in the CSV cells.
  for(const cell of row)for(const part of cell.split(/,\s*/))if(/\.(png|jpe?g|gif|webp)$/i.test(part.trim())&&!/^https?:/i.test(part.trim()))refs.push({dir:csvDir,ref:part.trim()});
  const found:{name:string;bytes:Uint8Array}[]=[],seen=new Set<string>();let rowSkipped=0;
  for(const {dir,ref} of refs){
   const target=resolve(dir,ref);if(!target||seen.has(target))continue;seen.add(target);
   // Notion writes these paths relative to the page or the database; fall back to the same path deeper in the export.
   const data=files[target]??files[names.find(n=>n.endsWith(`/${target}`))??''];
   if(!data||!imageType(data))continue;
   if(found.length>=MAX_IMAGES_PER_TRADE){rowSkipped++;continue;}
   found.push({name:baseOf(target),bytes:data});
  }
  if(notes)pagesWithNotes++;images+=found.length;skipped+=rowSkipped;
  return {notes:notes.slice(0,10000),images:found,skippedImages:rowSkipped};
 });
 return {csvName,headers:table.headers,rows:table.rows,pages,pagesWithNotes,images,skippedImages:skipped,pagesFound};
}
