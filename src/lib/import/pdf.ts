/**
 * PDF import (BETA): tables of trades in PDFs whose text is real text (exported
 * reports and statements). Pages that are only images (scans) can't be read
 * without OCR and are reported. Text is read with Mozilla's pdf.js (which no
 * longer evaluates code from fonts); scripts and XFA forms stay off.
 *
 * Lines are rebuilt from each word's position. The header line is the one with
 * the most trading column names (English or Spanish); every following line's
 * words go to the header column they line up with. Repeated headers on later
 * pages are skipped. Every row read this way must be checked by the trader.
 */
import {ImportFileError,MAX_ROWS} from './csv';
import {fold} from './fields';

export interface PdfTable{headers:string[];rows:string[][];pages:number;textPages:number;scannedPages:number}
interface Word{x:number;end:number;y:number;h:number;str:string;page:number}
const MAX_PAGES=300;

/** Words that make a line look like the header of a trades table. */
const HEADER_WORDS=['date','fecha','time','hora','open','close','apertura','cierre','symbol','simbolo','pair','par','instrument','instrumento','item','ticker','side','type','tipo','direction','direccion',
 'buy sell','long short','qty','quantity','volume','volumen','size','lots','lotes','entry','entrada','exit','salida','price','precio','sl','tp','stop','profit','p l','pnl','result','resultado','net','commission','comision','swap','notes','notas'];
const isHeaderWord=(s:string)=>{const f=fold(s);return HEADER_WORDS.some(w=>f===w||f.startsWith(`${w} `)||f.endsWith(` ${w}`));};

/** Groups words into lines (same baseline), top to bottom, left to right. */
export function toLines(words:Word[]):Word[][]{
 const sorted=[...words].sort((a,b)=>a.page-b.page||b.y-a.y||a.x-b.x),lines:Word[][]=[];
 for(const w of sorted){
  const line=lines.at(-1);
  if(line&&line[0].page===w.page&&Math.abs(line[0].y-w.y)<=Math.max(2,Math.min(line[0].h,w.h)*0.45))line.push(w);else lines.push([w]);
 }
 return lines.map(l=>{
  // Words that touch are one cell ("2026-11-24" + " " + "09:31").
  const s=l.sort((a,b)=>a.x-b.x),out:Word[]=[];
  for(const w of s){const last=out.at(-1);if(last&&w.x-last.end<Math.max(3,w.h*0.6)){last.str=`${last.str}${w.x-last.end>0.5?' ':''}${w.str}`.replace(/\s+/g,' ');last.end=Math.max(last.end,w.end);}else out.push({...w});}
  return out.filter(w=>w.str.trim());
 }).filter(l=>l.length);
}

/** The trades table from the lines: header columns by position, rows below it. */
export function tableFromLines(lines:Word[][]):{headers:string[];rows:string[][]}{
 let best=-1,score=1;
 lines.forEach((l,i)=>{const s=l.filter(w=>isHeaderWord(w.str)).length;if(s>score&&s>=Math.ceil(l.length*0.6)){score=s;best=i;}});
 if(best<0||score<3)throw new ImportFileError('no_header','No table of trades was found in this PDF. The PDF needs a header row such as Date, Symbol, Side, Price, Profit.');
 const head=lines[best],key=head.map(w=>fold(w.str)).join('|');
 const headers=head.map(w=>w.str.trim().slice(0,120));
 // Column boundaries: halfway between neighbouring header cells, using where each starts and ends.
 const edges=head.slice(1).map((w,i)=>(head[i].end+w.x)/2);
 const colOf=(w:Word)=>{const mid=(w.x+w.end)/2;let c=0;while(c<edges.length&&mid>edges[c])c++;return c;};
 const rows:string[][]=[];
 for(const line of lines.slice(best+1)){
  if(line.map(w=>fold(w.str)).join('|')===key)continue; // the header repeated on a new page
  const cells=headers.map(()=>'');
  for(const w of line){const c=colOf(w);cells[c]=cells[c]?`${cells[c]} ${w.str.trim()}`:w.str.trim();}
  // Keep lines that fill at least half the columns and have a number (totals and footers rarely do both).
  if(cells.filter(Boolean).length<Math.ceil(headers.length/2)||!cells.some(c=>/\d/.test(c)))continue;
  rows.push(cells);
  if(rows.length>MAX_ROWS)throw new ImportFileError('too_many_rows','PDFs can have up to 20,000 rows.');
 }
 if(!rows.length)throw new ImportFileError('empty','A header was found, but no rows of trades under it.');
 return {headers,rows};
}

/** Reads the text of each page and rebuilds the trades table. */
export async function readPdf(bytes:Uint8Array):Promise<PdfTable>{
 if(String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw new ImportFileError('binary','This is not a PDF file.');
 // Load the worker code in-process (and make it part of the server bundle): pdf.js uses it directly when it is on globalThis.
 const g=globalThis as unknown as {pdfjsWorker?:unknown};
 if(!g.pdfjsWorker)g.pdfjsWorker=await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const task=getDocument({data:bytes.slice(),enableXfa:false,disableFontFace:true,useSystemFonts:false,stopAtErrors:false,verbosity:0});
 let doc:Awaited<typeof task.promise>;
 try{doc=await task.promise;}
 catch(e){throw new ImportFileError('binary',/password/i.test(String(e))?'This PDF is protected with a password. Remove the password and upload it again.':'This PDF could not be opened.');}
 try{
  if(doc.numPages>MAX_PAGES)throw new ImportFileError('too_many_rows',`PDFs can have up to ${MAX_PAGES} pages.`);
  const words:Word[]=[];let textPages=0;
  for(let p=1;p<=doc.numPages;p++){
   const page=await doc.getPage(p),content=await page.getTextContent();
   let found=0;
   for(const item of content.items){
    if(!('str' in item)||!item.str.trim())continue;
    const [,,,,x,y]=item.transform as number[],h=Math.abs((item.transform as number[])[3])||item.height||10;
    words.push({x,end:x+(item.width||item.str.length*h*0.5),y,h,str:item.str,page:p});found++;
   }
   if(found)textPages++;
   page.cleanup();
  }
  if(!textPages)throw new ImportFileError('binary','This PDF has no text, only images (a scan). Scanned PDFs can’t be read yet: export the report as CSV or Excel instead.');
  return {...tableFromLines(toLines(words)),pages:doc.numPages,textPages,scannedPages:doc.numPages-textPages};
 }finally{await task.destroy();}
}
