import {describe,expect,test} from 'vitest';
import {zipSync,strToU8} from 'fflate';
import {readMetaTrader,htmlGrid,extractPositions,symbolCandidates,MT_HEADERS,MT_MAPPING} from '@/lib/import/metatrader';
import {ImportFileError} from '@/lib/import/csv';
import {mapRow} from '@/lib/import/map-rows';
import {instrumentForSymbol} from '@/lib/instruments';
import {sourceByKey} from '@/lib/import/sources';
import {suggestMapping} from '@/lib/import/fields';
import {PRESETS} from '@/lib/import/presets';

const account={id:'11111111-1111-4111-8111-111111111111',name:'FundedNext 146864',initialBalance:'5000',defaultRiskPercent:'0.01',currency:'USD'};
const resolve=(raw:string)=>{for(const c of symbolCandidates(raw)){const i=instrumentForSymbol(c);if(i)return {instrumentId:i.id,symbol:i.symbol};}return null;};
const utf16=(s:string)=>{const b=new Uint8Array(2+s.length*2);b[0]=0xff;b[1]=0xfe;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);b[2+i*2]=c&255;b[3+i*2]=c>>8;}return b;};
const head='<tr align=center bgcolor="#E5F0FC"><td nowrap><b>Time</b></td><td><b>Position</b></td><td><b>Symbol</b></td><td><b>Type</b></td><td><b>Volume</b></td><td><b>Price</b></td><td><b>S / L</b></td><td><b>T / P</b></td><td><b>Time</b></td><td><b>Price</b></td><td><b>Commission</b></td><td><b>Swap</b></td><td colspan=2><b>Profit</b></td></tr>';
const MT5_HTML=`<html><head><title>Trade History Report</title><style>td{font:8pt Tahoma}</style></head><body><table>
<tr align=left><td colspan=3>Name:</td><td colspan=10><b>Fernando</b></td></tr>
<tr align=left><td colspan=3>Account:</td><td colspan=10><b>146864 (USD, FundedNext-Server, real, Hedge)</b></td></tr>
<tr align=center><th colspan=14><div><b>Positions</b></div></th></tr>${head}
<tr bgcolor="#FFFFFF" align=right><td>2026.11.24 09:31:05</td><td>51234567</td><td>XAUUSD.raw</td><td>buy</td><td>0.5</td><td>2634.10</td><td>2631.90</td><td>0</td><td>2026.11.24 10:05:00</td><td>2638.10</td><td>-3.50</td><td>0.00</td><td colspan=2>200.00</td><td class=hidden>secret</td></tr>
<tr bgcolor="#F7F7F7" align=right><td>2026.11.25 08:00:00</td><td>51234570</td><td>EURUSDm</td><td>sell</td><td>1.00 / 1.00</td><td>1.08410</td><td>1.08530</td><td>1.08000</td><td>2026.11.25 09:12:30</td><td>1.08530</td><td>-7.00</td><td>-1.20</td><td colspan=2>-120.00</td></tr>
<tr bgcolor="#FFFFFF" align=right><td>2026.11.26 08:00:00</td><td>51234571</td><td></td><td>balance</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td colspan=2>5 000.00</td></tr>
<tr align=center><th colspan=14><b>Orders</b></th></tr>
<tr><td>Open Time</td><td>Order</td><td>Symbol</td><td>Type</td><td>Volume</td><td>Price</td><td>S / L</td><td>T / P</td><td>Time</td><td>State</td><td>Comment</td></tr>
<tr align=center><th colspan=14><b>Deals</b></th></tr>
<tr><td>Time</td><td>Deal</td><td>Symbol</td><td>Type</td><td>Direction</td><td>Volume</td><td>Price</td><td>Order</td><td>Commission</td><td>Fee</td><td>Swap</td><td>Profit</td><td>Balance</td></tr>
</table></body></html>`;
const MT4_HTML=`<html><body><table>
<tr align=left><td colspan=2><b>Account: 2088888</b></td><td colspan=5><b>Name: Fernando</b></td><td colspan=2><b>Currency: USD</b></td></tr>
<tr align=left><td colspan=13><b>Closed Transactions:</b></td></tr>
<tr align=center bgcolor="#C0C0C0"><td>Ticket</td><td nowrap>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td nowrap>Close Time</td><td>Price</td><td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td></tr>
<tr align=right><td>12340</td><td class=msdate>2026.11.20 08:00:00</td><td>balance</td><td colspan=10 align=left>Deposit</td><td class=mspt>5&nbsp;000.00</td></tr>
<tr align=right><td>12345</td><td class=msdate>2026.11.24 09:31:05</td><td>buy</td><td class=mspt>0.50</td><td>xauusd</td><td>2634.10</td><td>2631.90</td><td>0.00</td><td class=msdate>2026.11.24 10:05:00</td><td>2638.10</td><td>-3.50</td><td>0.00</td><td>0.00</td><td class=mspt>200.00</td></tr>
<tr align=right><td>12346</td><td class=msdate>2026.11.24 11:00:00</td><td>buy limit</td><td class=mspt>0.50</td><td>xauusd</td><td>2620.00</td><td>0.00</td><td>0.00</td><td class=msdate>2026.11.24 12:00:00</td><td colspan=5>cancelled</td></tr>
<tr align=right><td colspan=10>&nbsp;</td><td class=mspt>-3.50</td><td>0.00</td><td>0.00</td><td class=mspt>200.00</td></tr>
<tr align=right><td colspan=10><b>Closed P/L:</b></td><td colspan=4><b>196.50</b></td></tr>
<tr align=left><td colspan=13><b>Open Trades:</b></td></tr>
</table></body></html>`;

describe('MetaTrader reports',()=>{
 test('the source is enabled for HTML, Open XML and XML reports, with History → Report steps',()=>{
  const s=sourceByKey('metatrader')!;
  expect(s).toMatchObject({enabled:true,extensions:['xlsx','xml','html','htm']});
  expect(s.steps!.en.join(' ')).toContain('History');expect(s.steps!.es.join(' ')).toContain('Historial');
 });
 test('MT5 HTML (UTF-16): the Positions table only; deposits left out; zero S/L and T/P mean none',()=>{
  const r=readMetaTrader(utf16(MT5_HTML),'html');
  expect(r).toMatchObject({kind:'mt5',account:'146864',skipped:1});
  expect(r.rows).toEqual([
   ['2026.11.24 09:31:05','2026.11.24 10:05:00','XAUUSD.raw','Buy','0.5','2634.10','2631.90','','2638.10','-3.5','0.00','200.00','MetaTrader ticket 51234567'],
   ['2026.11.25 08:00:00','2026.11.25 09:12:30','EURUSDm','Sell','1.00','1.08410','1.08530','1.08000','1.08530','-7','-1.20','-120.00','MetaTrader ticket 51234570'],
  ]);
 });
 test('MT4 detailed statement: deposits and cancelled orders out, totals ignored',()=>{
  const r=readMetaTrader(new TextEncoder().encode(MT4_HTML),'htm');
  expect(r).toMatchObject({kind:'mt4',account:'2088888',skipped:2});
  expect(r.rows).toEqual([['2026.11.24 09:31:05','2026.11.24 10:05:00','xauusd','Buy','0.50','2634.10','2631.90','','2638.10','-3.5','0.00','200.00','MetaTrader ticket 12345']]);
 });
 test('positions become trades: profit is gross, commission and swap are costs, R from the stop, times from server time',()=>{
  const r=readMetaTrader(utf16(MT5_HTML),'html');
  const m=Object.fromEntries(suggestMapping([...MT_HEADERS],r.rows,null,PRESETS.metatrader).map(c=>[c.header,c.target]));
  expect(m).toEqual(MT_MAPPING);
  const opts={mapping:MT_MAPPING,accountId:account.id,accounts:[account],fromZone:'Europe/Athens',toZone:'America/Mexico_City',dateOrder:'auto' as const,resolveSymbol:resolve};
  const gold=mapRow([...MT_HEADERS],r.rows[0],opts),eur=mapRow([...MT_HEADERS],r.rows[1],opts);
  // 09:31 in Athens (UTC+2 in November) is 01:31 in Mexico City (UTC−6).
  expect(gold.mapped.preview).toMatchObject({date:'2026-11-24',time:'01:31:05',symbol:'XAUUSD',side:'long',pnl:196.5});
  expect(gold.mapped.executions![0]).toMatchObject({grossPnl:'200',commission:'3.5',riskPercent:'0.022'});
  expect(gold.mapped.shared).toMatchObject({stopPrice:'2631.9',targetPrice:null,notes:'MetaTrader ticket 51234567',duration:34});
  // −120 profit, −7 commission, −1.20 swap → −128.20 net; risk 12 pips × 1 lot = $120.
  expect(eur.mapped.preview).toMatchObject({symbol:'EURUSD',side:'short',pnl:-128.2,r:-1.07});
 });
 test('MT5 Open XML (.xlsx) report',()=>{
  const cells=(r:number,v:string[])=>`<row r="${r}">${v.map((x,i)=>`<c r="${String.fromCharCode(65+i)}${r}" t="inlineStr"><is><t>${x}</t></is></c>`).join('')}</row>`;
  const sheet=[cells(1,['Trade History Report']),cells(2,['Positions']),cells(3,['Time','Position','Symbol','Type','Volume','Price','S / L','T / P','Time','Price','Commission','Swap','Profit']),
   cells(4,['2026.11.24 09:31:05','51234567','US30.cash','sell','1','44000','44050','','2026.11.24 10:00:00','43950','-2','0','50']),cells(5,['Orders'])].join('');
  const wb=zipSync({'[Content_Types].xml':strToU8('<Types/>'),'xl/workbook.xml':strToU8('<workbook><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
   'xl/_rels/workbook.xml.rels':strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),'xl/worksheets/sheet1.xml':strToU8(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`)});
  const r=readMetaTrader(wb,'xlsx');
  expect(r.rows).toEqual([['2026.11.24 09:31:05','2026.11.24 10:00:00','US30.cash','Sell','1','44000','44050','','43950','-2','0','50','MetaTrader ticket 51234567']]);
  expect(resolve('US30.cash')?.symbol).toBe('US30');
 });
 test('XML Spreadsheet 2003 report',()=>{
  const row=(v:string[])=>`<Row>${v.map(x=>`<Cell><Data ss:Type="String">${x}</Data></Cell>`).join('')}</Row>`;
  const xml=`<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Report"><Table>${row(['Positions'])}${row(['Time','Position','Symbol','Type','Volume','Price','S / L','T / P','Time','Price','Commission','Swap','Profit'])}${row(['2026.11.24 09:31:05','1','GBPUSD','buy','0.2','1.27','','','2026.11.24 09:50:00','1.272','0','0','40'])}<Row><Cell ss:Index="3"><Data ss:Type="String">Orders</Data></Cell></Row></Table></Worksheet></Workbook>`;
  expect(readMetaTrader(new TextEncoder().encode(xml),'xml').rows[0].slice(0,5)).toEqual(['2026.11.24 09:31:05','2026.11.24 09:50:00','GBPUSD','Buy','0.2']);
 });
 test('a deals-only report or a non-report is refused with a clear message',()=>{
  const deals=`<table><tr><td>Deals</td></tr><tr><td>Time</td><td>Deal</td><td>Symbol</td><td>Type</td><td>Direction</td><td>Volume</td><td>Price</td><td>Commission</td><td>Swap</td><td>Profit</td><td>Balance</td></tr></table>`;
  expect(()=>readMetaTrader(new TextEncoder().encode(deals),'html')).toThrow(/deals, not positions/);
  expect(()=>readMetaTrader(new TextEncoder().encode('<html><body>Hello</body></html>'),'html')).toThrow(/No positions table/);
  expect(()=>readMetaTrader(new Uint8Array([0x4d,0x5a,0,0]),'htm')).toThrow(ImportFileError);
 });
 test('HTML parsing: hidden cells skipped, merged cells take their width, entities decoded',()=>{
  expect(htmlGrid('<tr><td colspan=2>A&amp;B</td><td style="display:none">x</td><td>C&nbsp;D</td></tr><tr style="display:none"><td>gone</td></tr>')).toEqual([['A&B','','C D']]);
 });
 test('broker symbol suffixes are tried without the suffix',()=>{
  expect(symbolCandidates('EURUSDm')).toEqual(['EURUSDm','EURUSD']);
  expect(symbolCandidates('XAUUSD.raw')).toEqual(['XAUUSD.raw','XAUUSD']);
  expect(symbolCandidates('NAS100+')).toEqual(['NAS100+','NAS100']);
  expect(resolve('GBPUSD_i')?.symbol).toBe('GBPUSD');
 });
 test('Spanish reports are read too',()=>{
  const es=`<table><tr><td>Posiciones</td></tr><tr><td>Hora</td><td>Posición</td><td>Símbolo</td><td>Tipo</td><td>Volumen</td><td>Precio</td><td>S / L</td><td>T / P</td><td>Hora</td><td>Precio</td><td>Comisión</td><td>Swap</td><td>Beneficio</td></tr><tr><td>2026.11.24 09:31:05</td><td>9</td><td>XAUUSD</td><td>buy</td><td>0.1</td><td>2634.1</td><td>0</td><td>0</td><td>2026.11.24 10:00:00</td><td>2640.1</td><td>0</td><td>0</td><td>60</td></tr></table>`;
  expect(extractPositions(htmlGrid(es)).rows[0].slice(2,5)).toEqual(['XAUUSD','Buy','0.1']);
 });
});
