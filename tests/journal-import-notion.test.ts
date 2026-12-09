import {beforeAll,describe,expect,test} from 'vitest';
import {zipSync,strToU8} from 'fflate';
import sharp from 'sharp';
import {readNotion,pageText,MAX_IMAGES_PER_TRADE} from '@/lib/import/notion';
import {ImportFileError} from '@/lib/import/csv';
import {suggestMapping} from '@/lib/import/fields';

const H='1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',P1='aaaaaaaabbbbbbbbccccccccdddddddd',P2='eeeeeeeeffffffff0000000011111111',P3='22222222333333334444444455555555';
let png:Uint8Array,jpg:Uint8Array;
beforeAll(async()=>{
 png=new Uint8Array(await sharp({create:{width:40,height:20,channels:3,background:'#123456'}}).png().toBuffer());
 jpg=new Uint8Array(await sharp({create:{width:40,height:20,channels:3,background:'#654321'}}).jpeg().toBuffer());
});
const csv='﻿Name,Date,Pair,Long/Short,Result $,RR,Files & media\nLondon sweep,"November 24, 2026 9:31 AM",GOLD,Long,76,1:3,\nCPI mistake,"December 4, 2026 9:31 AM",XAUUSD,Short,-109,1:2,CPI%20mistake/extra.jpg\nNo page row,"December 5, 2026 8:00 AM",EURUSD,Short,-50,1:2,\nLondon sweep,"December 6, 2026 8:00 AM",GOLD,Long,40,1:2,\n';
const page=(title:string,body:string,date='November 24, 2026 9:31 AM')=>`# ${title}\n\nDate: ${date}\nPair: GOLD\nLong/Short: Long\nResult $: 76\n\n${body}\n`;
function nested(extra:Record<string,Uint8Array>={}){
 return zipSync({
  [`Trading Journal ${H}.csv`]:strToU8(csv),
  [`Trading Journal ${H}_all.csv`]:strToU8(csv),
  [`Trading Journal ${H}/London sweep ${P1}.md`]:strToU8(page('London sweep','Waited for the sweep of **Asia low**.\n\n![chart](London%20sweep/chart.png)\n\n<aside>Patience</aside>\n\nSee [TradingView](https://www.tradingview.com/x/abc/).')),
  [`Trading Journal ${H}/London sweep/chart.png`]:png,
  [`Trading Journal ${H}/CPI mistake ${P2}.md`]:strToU8(page('CPI mistake','Entered inside the CPI window.\n\n![](CPI%20mistake/fake.png)\n<img src="CPI%20mistake/shot.jpg">')),
  [`Trading Journal ${H}/CPI mistake/fake.png`]:strToU8('not an image'),
  [`Trading Journal ${H}/CPI mistake/shot.jpg`]:jpg,
  [`Trading Journal ${H}/CPI mistake/extra.jpg`]:jpg,
  [`Trading Journal ${H}/London sweep ${P3}.md`]:strToU8(`# London sweep\n\nDate: December 6, 2026 8:00 AM\nPair: GOLD\nResult $: 40\n\nSecond trade with the same title.\n`),
  ...extra,
 });
}

describe('Notion export',()=>{
 test('rows pair with their pages by title; page text becomes notes; images come from the export',()=>{
  const n=readNotion(nested(),'Trading Journal.zip');
  expect(n.csvName).toBe(`Trading Journal ${H}_all.csv`);
  expect(n.headers).toEqual(['Name','Date','Pair','Long/Short','Result $','RR','Files & media']);
  expect(n.rows).toHaveLength(4);
  expect(n.pages[0].notes).toBe('Waited for the sweep of Asia low.\n\nPatience\n\nSee TradingView (https://www.tradingview.com/x/abc/).');
  expect(n.pages[0].images.map(i=>i.name)).toEqual(['chart.png']);
  // A non-image file named .png is ignored; an <img> tag and a Files & media cell are both read.
  expect(n.pages[1].notes).toBe('Entered inside the CPI window.');
  expect(n.pages[1].images.map(i=>i.name)).toEqual(['shot.jpg','extra.jpg']);
  expect(n.pages[2]).toEqual({notes:'',images:[],skippedImages:0});
  // Two pages with the same title are told apart by the properties Notion repeats on each page.
  expect(n.pages[3].notes).toBe('Second trade with the same title.');
  expect(n).toMatchObject({pagesFound:3,pagesWithNotes:3,images:3,skippedImages:0});
 });
 test('a flat export (no subpage folders) works the same',()=>{
  const flat=zipSync({[`Journal ${H}.csv`]:strToU8(csv),[`London sweep ${P1}.md`]:strToU8(page('London sweep','Flat page.\n\n![x](chart.png)')),'chart.png':png});
  const n=readNotion(flat,'Journal.zip');
  expect(n.pages[0]).toMatchObject({notes:'Flat page.',images:[{name:'chart.png'}]});
 });
 test('a ZIP inside the ZIP (large exports) is opened',()=>{
  const outer=zipSync({'Export-123-Part-1.zip':nested()});
  expect(readNotion(outer,'Export.zip').rows).toHaveLength(4);
 });
 test('at most four images per trade; the rest are counted as skipped',()=>{
  const many=Array.from({length:6},(_,i)=>`![](London%20sweep/c${i}.png)`).join('\n');
  const files:Record<string,Uint8Array>={[`T ${H}.csv`]:strToU8('Name,Date\nLondon sweep,2026-11-24\n'),[`T ${H}/London sweep ${P1}.md`]:strToU8(`# London sweep\n\n${many}`)};
  for(let i=0;i<6;i++)files[`T ${H}/London sweep/c${i}.png`]=png;
  const n=readNotion(zipSync(files),'x.zip');
  expect(n.pages[0].images).toHaveLength(MAX_IMAGES_PER_TRADE);expect(n.skippedImages).toBe(2);
 });
 test('page links that leave the export are ignored; unsafe archive names are refused',()=>{
  const files={[`T ${H}.csv`]:strToU8('Name\nA\n'),[`T ${H}/A ${P1}.md`]:strToU8('# A\n\n![](../../../../etc/passwd) ![](/abs.png) ![](https://evil.example/x.png)')};
  expect(readNotion(zipSync(files),'x.zip').pages[0].images).toEqual([]);
  expect(()=>readNotion(zipSync({'../evil.csv':strToU8('a')}),'x.zip')).toThrow(ImportFileError);
 });
 test('an export without a database CSV says how to export',()=>{
  expect(()=>readNotion(zipSync({'Page.md':strToU8('# x')}),'x.zip')).toThrow(/Markdown & CSV/);
 });
 test('the database CSV on its own is accepted (no notes or images)',()=>{
  const n=readNotion(strToU8(csv),'Trading Journal.csv');
  expect(n.rows).toHaveLength(4);expect(n.images).toBe(0);
 });
 test('Notion columns match automatically, and a "Page content" column goes to notes',()=>{
  const headers=['Name','Date','Pair','Long/Short','Result $','RR','Files & media','Page content'];
  const m=Object.fromEntries(suggestMapping(headers,[['A','November 24, 2026 9:31 AM','GOLD','Long','76','1:3','','x']]).map(c=>[c.header,c.target]));
  expect(m).toMatchObject({Date:'openTime',Pair:'instrument','Long/Short':'direction','Result $':'netPnl',RR:'plannedRR','Page content':'notes'});
 });
 test('a Notion date range gives the open time and the duration',async()=>{
  const {mapRow}=await import('@/lib/import/map-rows');
  const account={id:'11111111-1111-4111-8111-111111111111',name:'A',initialBalance:'5000',defaultRiskPercent:'0.01',currency:'USD'};
  const r=mapRow(['Date','Pair','Long/Short','Result $'],['November 24, 2026 9:31 AM → November 24, 2026 11:01 AM','GOLD','Long','$76.00'],{mapping:{Date:'openTime',Pair:'instrument','Long/Short':'direction','Result $':'netPnl'},accountId:account.id,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:'auto',resolveSymbol:()=>({instrumentId:'xauusd',symbol:'XAUUSD'})});
  expect(r.status).toBe('ready');expect(r.mapped.preview).toMatchObject({date:'2026-11-24',time:'09:31:00',pnl:76});expect(r.mapped.shared!.duration).toBe(90);
 });
 test('property lines Notion repeats at the top of a page are not notes',()=>{
  expect(pageText('# T\n\nDate: x\nPair: GOLD\n\nNote: keep this line\nBody',['Date','Pair'])).toBe('Note: keep this line\nBody');
 });
});
