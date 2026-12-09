import {describe,expect,test} from 'vitest';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import {readPdf} from '@/lib/import/pdf';
import {suggestMapping} from '@/lib/import/fields';
import {mapRow} from '@/lib/import/map-rows';
import {instrumentForSymbol} from '@/lib/instruments';
import {sourceByKey} from '@/lib/import/sources';

type Col={label:string;x:number;w:number;right?:boolean};
/** A PDF statement drawn with real text, like a broker or journal export. */
function statement(cols:Col[],rows:string[][],{perPage=40,title='Account statement'}={}){
 const doc=new PDFDocument({size:'LETTER',margin:40});const chunks:Buffer[]=[];doc.on('data',(c:Buffer)=>chunks.push(c));
 const done=new Promise<Uint8Array>(r=>doc.on('end',()=>r(new Uint8Array(Buffer.concat(chunks)))));
 const header=(y:number)=>{doc.font('Helvetica-Bold').fontSize(9);cols.forEach(c=>doc.text(c.label,c.x,y,{width:c.w,align:c.right?'right':'left',lineBreak:false}));};
 doc.font('Helvetica-Bold').fontSize(16).text(title,40,40);doc.font('Helvetica').fontSize(9).text('Account: 146864 · Currency: USD',40,64);
 let y=100;header(y);y+=18;
 rows.forEach((r,i)=>{
  if(i&&i%perPage===0){doc.font('Helvetica').fontSize(8).text(`Page ${Math.ceil(i/perPage)}`,40,740,{lineBreak:false});doc.addPage();y=60;header(y);y+=18;}
  doc.font('Helvetica').fontSize(9);cols.forEach((c,k)=>doc.text(r[k],c.x,y,{width:c.w,align:c.right?'right':'left',lineBreak:false}));y+=16;
 });
 doc.font('Helvetica-Bold').fontSize(9).text('Total',40,y+6,{lineBreak:false}).text('-33.00',cols.at(-1)!.x,y+6,{width:cols.at(-1)!.w,align:'right',lineBreak:false});
 doc.end();return done;
}
const COLS:Col[]=[{label:'Date',x:40,w:100},{label:'Symbol',x:150,w:60},{label:'Side',x:215,w:40},{label:'Lots',x:260,w:40,right:true},{label:'Entry',x:310,w:60,right:true},{label:'Stop',x:375,w:60,right:true},{label:'Exit',x:440,w:60,right:true},{label:'Profit',x:505,w:60,right:true}];
const ROWS=[['2026-11-24 09:31','XAUUSD','Buy','0.50','2634.10','2631.90','2638.10','200.00'],['2026-11-25 08:00','EURUSD','Sell','1.00','1.08410','1.08530','1.08530','-120.00'],['2026-11-26 10:15','GBPUSD','Buy','0.20','1.27000','1.26800','1.26900','-20.00']];
const account={id:'11111111-1111-4111-8111-111111111111',name:'A',initialBalance:'5000',defaultRiskPercent:'0.01',currency:'USD'};

describe('PDF import (BETA)',()=>{
 test('the source is enabled as BETA; Other journal takes PDF too',()=>{
  expect(sourceByKey('pdf')).toMatchObject({enabled:true,beta:true,extensions:['pdf']});
  expect(sourceByKey('other')!.extensions).toEqual(['csv','xlsx','pdf']);
 });
 test('a text PDF statement: the table is rebuilt from positions; titles, totals and footers are left out',async()=>{
  const t=await readPdf(await statement(COLS,ROWS));
  expect(t).toMatchObject({pages:1,textPages:1,scannedPages:0});
  expect(t.headers).toEqual(['Date','Symbol','Side','Lots','Entry','Stop','Exit','Profit']);
  expect(t.rows).toEqual(ROWS);
 });
 test('rows from a PDF map like any other source',async()=>{
  const t=await readPdf(await statement(COLS,ROWS));
  const mapping=Object.fromEntries(suggestMapping(t.headers,t.rows).map(c=>[c.header,c.target]));
  expect(mapping).toMatchObject({Date:'openTime',Symbol:'instrument',Side:'direction',Lots:'size',Entry:'entry',Stop:'stop',Exit:'exit',Profit:'netPnl'});
  const r=mapRow(t.headers,t.rows[0],{mapping,accountId:account.id,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:'auto',resolveSymbol:s=>{const i=instrumentForSymbol(s);return i?{instrumentId:i.id,symbol:i.symbol}:null;}});
  expect(r.status).toBe('ready');expect(r.mapped.preview).toMatchObject({date:'2026-11-24',symbol:'XAUUSD',side:'long',pnl:200,rEstimated:false});
 });
 test('a table over several pages: the repeated header is skipped',async()=>{
  const many=Array.from({length:55},(_,i)=>[`2026-11-${String(1+(i%28)).padStart(2,'0')} 09:${String(i%60).padStart(2,'0')}`,'EURUSD',i%2?'Sell':'Buy','1.00','1.08000','1.07900','1.08100',i%2?'-100.00':'100.00']);
  const t=await readPdf(await statement(COLS,many,{perPage:30}));
  expect(t.pages).toBe(2);expect(t.rows).toHaveLength(55);expect(t.rows[30]).toEqual(many[30]);
 });
 test('Spanish headers are recognized',async()=>{
  const es=COLS.map((c,i)=>({...c,label:['Fecha','Símbolo','Tipo','Lotes','Entrada','Stop','Salida','Resultado'][i]}));
  const t=await readPdf(await statement(es,ROWS,{title:'Estado de cuenta'}));
  expect(t.headers[0]).toBe('Fecha');expect(t.rows).toHaveLength(3);
 });
 test('a scanned PDF (only images) is refused with a clear message',async()=>{
  const doc=new PDFDocument();const chunks:Buffer[]=[];doc.on('data',(c:Buffer)=>chunks.push(c));const done=new Promise<Uint8Array>(r=>doc.on('end',()=>r(new Uint8Array(Buffer.concat(chunks)))));
  doc.image(await sharp({create:{width:200,height:100,channels:3,background:'#888'}}).png().toBuffer(),40,40);doc.end();
  await expect(readPdf(await done)).rejects.toThrow(/only images/);
 });
 test('a PDF without a trades table, or a file that is not a PDF, says so',async()=>{
  const doc=new PDFDocument();const chunks:Buffer[]=[];doc.on('data',(c:Buffer)=>chunks.push(c));const done=new Promise<Uint8Array>(r=>doc.on('end',()=>r(new Uint8Array(Buffer.concat(chunks)))));
  doc.text('Monthly newsletter. Nothing to see here.');doc.end();
  await expect(readPdf(await done)).rejects.toThrow(/No table of trades/);
  await expect(readPdf(new TextEncoder().encode('Date,Symbol\n'))).rejects.toThrow(/not a PDF/);
 });
});
