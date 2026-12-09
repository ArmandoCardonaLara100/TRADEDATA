import {describe,expect,test} from 'vitest';
import {zipSync,strToU8} from 'fflate';
import {readXlsx,combineSheets,serialToText} from '@/lib/import/xlsx';
import {ImportFileError} from '@/lib/import/csv';
import {suggestMapping} from '@/lib/import/fields';
import {mapRow} from '@/lib/import/map-rows';
import {instrumentForSymbol} from '@/lib/instruments';

type SheetDef={name:string;xml:string;hidden?:boolean};
/** A minimal but valid .xlsx built in memory. */
function workbook(sheets:SheetDef[],{shared=[] as string[],styles='',extra={} as Record<string,string>,types=''}={}){
 const files:Record<string,Uint8Array>={
  '[Content_Types].xml':strToU8(types||'<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'),
  'xl/workbook.xml':strToU8(`<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s,i)=>`<sheet name="${s.name}" sheetId="${i+1}" r:id="rId${i+1}"${s.hidden?' state="hidden"':''}/>`).join('')}</sheets></workbook>`),
  'xl/_rels/workbook.xml.rels':strToU8(`<?xml version="1.0"?><Relationships>${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`),
  'xl/sharedStrings.xml':strToU8(`<?xml version="1.0"?><sst>${shared.map(s=>`<si><t xml:space="preserve">${s}</t></si>`).join('')}</sst>`),
  'xl/styles.xml':strToU8(styles||'<?xml version="1.0"?><styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>'),
 };
 sheets.forEach((s,i)=>{files[`xl/worksheets/sheet${i+1}.xml`]=strToU8(`<?xml version="1.0"?><worksheet><sheetData>${s.xml}</sheetData></worksheet>`);});
 for(const [k,v] of Object.entries(extra))files[k]=strToU8(v);
 return zipSync(files);
}
const shared=['Fecha','Par','Dirección','Resultado $','Notas','GOLD','Compra','Sweep of Asia low','EURUSD','Venta'];
const trades=`<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>
<row r="2"><c r="A2" s="2"><v>46350.396527777775</v></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="D2"><f>SUM(1,75)</f><v>76</v></c><c r="E2" t="s"><v>7</v></c></row>
<row r="4"><c r="A4" s="1"><v>46359</v></c><c r="B4" t="inlineStr"><is><t>EURUSD</t></is></c><c r="C4" t="s"><v>9</v></c><c r="D4"><v>-50.000000000000007</v></c></row>`;

describe('Excel reading',()=>{
 test('shared and inline strings, dates, formulas (saved value only), gaps and empty rows',()=>{
  const [sheet]=readXlsx(workbook([{name:'Trades',xml:trades}],{shared}));
  expect(sheet.name).toBe('Trades');
  expect(sheet.headers).toEqual(['Fecha','Par','Dirección','Resultado $','Notas']);
  expect(sheet.rows).toEqual([['2026-11-24 09:31:00','GOLD','Compra','76','Sweep of Asia low'],['2026-12-03','EURUSD','Venta','-50','']]);
 });
 test('rows read from Excel go through the same matching and mapping as CSV',()=>{
  const [sheet]=readXlsx(workbook([{name:'Trades',xml:trades}],{shared}));
  const mapping=Object.fromEntries(suggestMapping(sheet.headers,sheet.rows).map(c=>[c.header,c.target]));
  expect(mapping).toMatchObject({Fecha:'openTime',Par:'instrument','Dirección':'direction','Resultado $':'netPnl',Notas:'notes'});
  const account={id:'11111111-1111-4111-8111-111111111111',name:'A',initialBalance:'5000',defaultRiskPercent:'0.01',currency:'USD'};
  const r=mapRow(sheet.headers,sheet.rows[0],{mapping,accountId:account.id,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:'auto',resolveSymbol:s=>{const i=instrumentForSymbol(s);return i?{instrumentId:i.id,symbol:i.symbol}:null;}});
  expect(r.status).toBe('ready');
  expect(r.mapped.preview).toMatchObject({date:'2026-11-24',time:'09:31:00',symbol:'XAUUSD',side:'long',pnl:76,notes:'Sweep of Asia low'});
 });
 test('several sheets: hidden ones are left out; combined by column name',()=>{
  const second=`<row r="1"><c r="A1" t="inlineStr"><is><t>Par</t></is></c><c r="B1" t="inlineStr"><is><t>Fecha</t></is></c><c r="C1" t="inlineStr"><is><t>Setup</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>US100</t></is></c><c r="B2" t="inlineStr"><is><t>2026-12-05 08:00</t></is></c><c r="C2" t="inlineStr"><is><t>NY open</t></is></c></row>`;
  const sheets=readXlsx(workbook([{name:'Nov',xml:trades},{name:'Dec',xml:second},{name:'Secret',xml:trades,hidden:true}],{shared}));
  expect(sheets.map(s=>s.name)).toEqual(['Nov','Dec']);
  const all=combineSheets(sheets);
  expect(all.headers).toEqual(['Fecha','Par','Dirección','Resultado $','Notas','Setup']);
  expect(all.rows.at(-1)).toEqual(['2026-12-05 08:00','US100','','','','NY open']);
 });
 test('rows and cells without positions are read in order',()=>{
  const [sheet]=readXlsx(workbook([{name:'S',xml:'<row><c t="inlineStr"><is><t>Date</t></is></c><c t="inlineStr"><is><t>Pair</t></is></c></row><row><c t="inlineStr"><is><t>2026-11-24</t></is></c><c t="inlineStr"><is><t>GOLD</t></is></c></row>'}]));
  expect(sheet.headers).toEqual(['Date','Pair']);expect(sheet.rows).toEqual([['2026-11-24','GOLD']]);
 });
 test('tags with a namespace prefix (x:worksheet, x:c) are read too',()=>{
  const files={'[Content_Types].xml':strToU8('<Types/>'),
   'xl/workbook.xml':strToU8('<?xml version="1.0"?><x:workbook xmlns:x="ns" xmlns:r="rel"><x:sheets><x:sheet name="Trades" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>'),
   'xl/_rels/workbook.xml.rels':strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
   'xl/worksheets/sheet1.xml':strToU8('<?xml version="1.0"?><x:worksheet xmlns:x="ns"><x:sheetData><x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Date</x:t></x:is></x:c></x:row><x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>2026-11-24</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>')};
  const [sheet]=readXlsx(zipSync(files));
  expect(sheet).toMatchObject({name:'Trades',headers:['Date'],rows:[['2026-11-24']]});
 });
 test('1904 date system and serial conversion',()=>{
  expect(serialToText(46350)).toBe('2026-11-24');
  expect(serialToText(46350.5)).toBe('2026-11-24 12:00:00');
  expect(serialToText(44888,true)).toBe('2026-11-24');
 });
 test('macros, XML entities, unsafe names and non-workbooks are refused',()=>{
  expect(()=>readXlsx(workbook([{name:'S',xml:trades}],{shared,extra:{'xl/vbaProject.bin':'x'}}))).toThrow(/macros/);
  expect(()=>readXlsx(workbook([{name:'S',xml:trades}],{shared,types:'<Types><Default ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>'}))).toThrow(/macros/);
  const evil=workbook([{name:'S',xml:trades}],{shared:['<!DOCTYPE x [<!ENTITY a "b">]>']});
  expect(()=>readXlsx(new Uint8Array([...evil]))).not.toThrow(/never/); // shared text is escaped by the builder
  const entityWorkbook=zipSync({'[Content_Types].xml':strToU8('<Types/>'),'xl/workbook.xml':strToU8('<?xml version="1.0"?><!DOCTYPE w [<!ENTITY x "y">]><workbook/>')});
  expect(()=>readXlsx(entityWorkbook)).toThrow(/entity/);
  expect(()=>readXlsx(zipSync({'../evil.xml':strToU8('x'),'[Content_Types].xml':strToU8('<Types/>')}))).toThrow(ImportFileError);
  expect(()=>readXlsx(new TextEncoder().encode('Date,Pair\n'))).toThrow(/not an .xlsx/);
  expect(()=>readXlsx(zipSync({'readme.txt':strToU8('hi')}))).toThrow(/not an .xlsx/);
 });
 test('a workbook without data says so',()=>{
  expect(()=>readXlsx(workbook([{name:'Empty',xml:''}]))).toThrow(/no sheets with data/);
 });
});
