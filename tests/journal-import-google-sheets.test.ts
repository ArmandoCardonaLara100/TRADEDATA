import {describe,expect,test} from 'vitest';
import {zipSync,strToU8} from 'fflate';
import {readXlsx,combineSheets} from '@/lib/import/xlsx';
import {readCsv} from '@/lib/import/csv';
import {suggestMapping} from '@/lib/import/fields';
import {mapRow} from '@/lib/import/map-rows';
import {instrumentForSymbol} from '@/lib/instruments';
import {sourceByKey} from '@/lib/import/sources';

/** An .xlsx laid out the way Google Sheets writes it (File → Download → Microsoft Excel). */
function googleWorkbook(){
 const shared=['Date','Symbol','Side','Entry','Stop','Size','P&L','Risk %','Notes','XAUUSD','Buy','EURUSD','Sell','Waited for London','Tab 2 trade'];
 const sheet1=`<row r="1">${shared.slice(0,9).map((_,i)=>`<c r="${'ABCDEFGHI'[i]}1" s="0" t="s"><v>${i}</v></c>`).join('')}</row>
<row r="2"><c r="A2" s="1"><v>46350.39652777778</v></c><c r="B2" s="0" t="s"><v>9</v></c><c r="C2" s="0" t="s"><v>10</v></c><c r="D2" s="0"><v>2634.1</v></c><c r="E2" s="0"><v>2631.9</v></c><c r="F2" s="0"><v>0.5</v></c><c r="G2" s="2"><v>76</v></c><c r="H2" s="3"><v>0.01</v></c><c r="I2" s="0" t="s"><v>13</v></c></row>
<row r="3"><c r="A3" s="1"><v>46351.4375</v></c><c r="B3" s="0" t="s"><v>11</v></c><c r="C3" s="0" t="s"><v>12</v></c><c r="D3" s="0"><v>1.0841</v></c><c r="E3" s="0"><v>1.0853</v></c><c r="F3" s="0"><v>1</v></c><c r="G3" s="2"><f>-50</f><v>-50</v></c><c r="H3" s="3"><v>0.01</v></c></row>`;
 const sheet2=`<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>6</v></c><c r="E1" t="s"><v>8</v></c></row>
<row r="2"><c r="A2" s="1"><v>46359.333333333336</v></c><c r="B2" t="s"><v>9</v></c><c r="C2" t="s"><v>12</v></c><c r="D2" s="2"><v>-25.5</v></c><c r="E2" t="s"><v>14</v></c></row>`;
 return zipSync({
  '[Content_Types].xml':strToU8('<?xml version="1.0" ?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default ContentType="application/xml" Extension="xml"/><Override ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml" PartName="/xl/workbook.xml"/></Types>'),
  'xl/workbook.xml':strToU8('<?xml version="1.0" ?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr/><sheets><sheet state="visible" name="Trades" sheetId="1" r:id="rId3"/><sheet state="visible" name="December" sheetId="2" r:id="rId4"/></sheets><definedNames/><calcPr/></workbook>'),
  'xl/_rels/workbook.xml.rels':strToU8('<?xml version="1.0" ?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>'),
  'xl/sharedStrings.xml':strToU8(`<?xml version="1.0" ?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${shared.map(s=>`<si><t>${s.replace('&','&amp;')}</t></si>`).join('')}</sst>`),
  // Google writes custom formats with capital M and H; currency and percent must stay numbers.
  'xl/styles.xml':strToU8('<?xml version="1.0" ?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="M/d/yyyy H:mm:ss"/><numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="166" formatCode="0.00%"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="166" applyNumberFormat="1"/></cellXfs></styleSheet>'),
  'xl/worksheets/sheet1.xml':strToU8(`<?xml version="1.0" ?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetData>${sheet1}</sheetData></worksheet>`),
  'xl/worksheets/sheet2.xml':strToU8(`<?xml version="1.0" ?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet2}</sheetData></worksheet>`),
 });
}
const account={id:'11111111-1111-4111-8111-111111111111',name:'A',initialBalance:'5000',defaultRiskPercent:'0.01',currency:'USD'};
const resolveSymbol=(s:string)=>{const i=instrumentForSymbol(s);return i?{instrumentId:i.id,symbol:i.symbol}:null;};

describe('Google Sheets',()=>{
 test('the source is enabled for .xlsx and .csv with the documented download steps',()=>{
  const s=sourceByKey('google_sheets')!;
  expect(s).toMatchObject({enabled:true,extensions:['xlsx','csv']});
  expect(s.steps!.en.join(' ')).toContain('File → Download → Microsoft Excel (.xlsx)');
  expect(s.steps!.es.join(' ')).toContain('Archivo → Descargar → Microsoft Excel (.xlsx)');
 });
 test('an .xlsx download: dates in Google’s format, currency and percent stay numbers, every tab',()=>{
  const sheets=readXlsx(googleWorkbook());
  expect(sheets.map(s=>s.name)).toEqual(['Trades','December']);
  expect(sheets[0].rows).toEqual([
   ['2026-11-24 09:31:00','XAUUSD','Buy','2634.1','2631.9','0.5','76','0.01','Waited for London'],
   ['2026-11-25 10:30:00','EURUSD','Sell','1.0841','1.0853','1','-50','0.01',''],
  ]);
  expect(combineSheets(sheets).rows.at(-1)).toEqual(['2026-12-03 08:00:00','XAUUSD','Sell','','','','-25.5','','Tab 2 trade']);
 });
 test('rows from Google become trades like any other source',()=>{
  const [sheet]=readXlsx(googleWorkbook());
  const mapping=Object.fromEntries(suggestMapping(sheet.headers,sheet.rows).map(c=>[c.header,c.target]));
  expect(mapping).toMatchObject({Date:'openTime',Symbol:'instrument',Side:'direction',Entry:'entry',Stop:'stop',Size:'size','P&L':'netPnl',Notes:'notes'});
  const r=mapRow(sheet.headers,sheet.rows[1],{mapping,accountId:account.id,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:'auto',resolveSymbol});
  // Risk = |1.0841 − 1.0853| × 1 lot × 100,000 = $120 → 0.024 of $5,000; R = −50 / 120.
  expect(r.status).toBe('ready');
  expect(r.mapped.preview).toMatchObject({date:'2026-11-25',time:'10:30:00',symbol:'EURUSD',side:'short',pnl:-50,r:-0.42,rEstimated:false});
 });
 test('a .csv download of one tab (Google writes US dates and quotes fields with commas)',()=>{
  const csv='Date,Symbol,Side,P&L,Notes\r\n11/24/2026 9:31:00,XAUUSD,Buy,"1,284.50","Waited, then entered"\r\n11/25/2026 10:30:00,EURUSD,Sell,-50,\r\n';
  const t=readCsv(new TextEncoder().encode(csv));
  expect(t.rows[0]).toEqual(['11/24/2026 9:31:00','XAUUSD','Buy','1,284.50','Waited, then entered']);
  const mapping=Object.fromEntries(suggestMapping(t.headers,t.rows).map(c=>[c.header,c.target]));
  const r=mapRow(t.headers,t.rows[0],{mapping,accountId:account.id,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:'auto',resolveSymbol});
  expect(r.mapped.preview).toMatchObject({date:'2026-11-24',time:'09:31:00',pnl:1284.5,notes:'Waited, then entered'});
 });
});
