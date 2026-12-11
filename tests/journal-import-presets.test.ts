import {describe,expect,test} from 'vitest';
import {zipSync,strToU8} from 'fflate';
import {readCsv} from '@/lib/import/csv';
import {readXlsx} from '@/lib/import/xlsx';
import {suggestMapping,type Mapping} from '@/lib/import/fields';
import {mapRow,type MapOptions} from '@/lib/import/map-rows';
import {groupFills,looksLikeFills,FILL_HEADERS,FILL_MAPPING,FILL_NUMBER_FORMATS} from '@/lib/import/fills';
import {PRESETS} from '@/lib/import/presets';
import {SOURCES,sourceByKey,type SourceKey} from '@/lib/import/sources';
import {instrumentForSymbol} from '@/lib/instruments';
import {defaultPointValue} from '@/lib/analytics/session';

const account={id:'11111111-1111-4111-8111-111111111111',name:'Main',initialBalance:'10000',defaultRiskPercent:'0.01',currency:'USD'};
const opts=(mapping:Mapping):MapOptions=>({mapping,accountId:account.id,accounts:[account],fromZone:'UTC',toZone:'UTC',dateOrder:'auto',...(mapping===FILL_MAPPING?{numberFormats:FILL_NUMBER_FORMATS}:{}),resolveSymbol:s=>{const i=instrumentForSymbol(s);return i?{instrumentId:i.id,symbol:i.symbol}:null;}});
const table=(csv:string)=>readCsv(new TextEncoder().encode(csv));
const matched=(source:SourceKey,t:{headers:string[];rows:string[][]})=>Object.fromEntries(suggestMapping(t.headers,t.rows,null,PRESETS[source]).map(c=>[c.header,c.target])) as Mapping;

describe('journal sources',()=>{
 test('every journal is enabled with EN and ES steps; "Other journal" takes CSV, Excel and PDF',()=>{
  for(const k of ['tradersync','tradervue','tradezella','edgewonk','tradesviz','other'] as const){
   const s=sourceByKey(k)!;expect(s.enabled,k).toBe(true);expect(s.steps!.en.length,k).toBe(s.steps!.es.length);
  }
  expect(sourceByKey('other')!.extensions).toEqual(['csv','xlsx','pdf']);
  expect(sourceByKey('tradezella')!.steps!.en.join(' ')).toContain('Bulk Actions → Export Trades to CSV');
  expect(sourceByKey('tradervue')!.steps!.en.join(' ')).toContain('Notes and Tags');
  expect(SOURCES.filter(s=>!s.enabled).map(s=>s.key)).toEqual([]);
 });
 test('TraderSync trades export',()=>{
  const t=table('Status,Symbol,Open Date,Open Time,Close Date,Close Time,Side,Volume,Entry Price,Exit Price,Return $,Return %,Setups,Mistakes,Notes\nWIN,EURUSD,2026-11-24,09:31:00,2026-11-24,10:05:00,LONG,100000,1.0800,1.0850,500,0.5,London sweep,"Early exit",Clean trade\n');
  const m=matched('tradersync',t);
  expect(m).toMatchObject({Symbol:'instrument','Open Date':'openTime','Open Time':'openClock','Close Date':'closeTime',Side:'direction',Volume:'size','Entry Price':'entry','Exit Price':'exit','Return $':'netPnl','Return %':'ignore',Setups:'setup',Mistakes:'tags',Notes:'notes',Status:'ignore'});
  const r=mapRow(t.headers,t.rows[0],opts(m));
  expect(r.status).toBe('ready');expect(r.mapped.preview).toMatchObject({date:'2026-11-24',time:'09:31:00',symbol:'EURUSD',side:'long',pnl:500});
  expect(r.mapped.shared).toMatchObject({strategy:'London sweep',tags:'Early exit',notes:'Clean trade'});
 });
 test('Tradervue export (L/S sides, Net P&L, notes and tags)',()=>{
  const t=table('Open Datetime,Close Datetime,Symbol,Side,Volume,Exec Count,Entry Price,Exit Price,Gross P&L,Gross P&L (%),Net P&L,Net P&L (%),Commission,Notes,Tags\n2026-11-24 09:31:00,2026-11-24 10:00:00,XAUUSD,S,0.5,2,2650,2648,100,0.1,96.5,0.1,3.5,Rejection at the high,"london, a+"\n');
  const m=matched('tradervue',t);
  expect(m).toMatchObject({'Open Datetime':'openTime','Close Datetime':'closeTime',Symbol:'instrument',Side:'direction','Gross P&L':'grossPnl','Net P&L':'netPnl','Net P&L (%)':'ignore','Gross P&L (%)':'ignore',Commission:'commission',Notes:'notes',Tags:'tags'});
  const r=mapRow(t.headers,t.rows[0],opts(m));
  expect(r.mapped.preview).toMatchObject({side:'short',pnl:96.5});expect(r.mapped.shared!.tags).toBe('london, a+');
  expect(r.mapped.shared!.duration).toBe(29);
 });
 test('TradeZella export (R-multiple kept for reference only)',()=>{
  const t=table('Account Name,Symbol,Side,Open Date,Open Time,Close Date,Close Time,Quantity,Entry Price,Exit Price,Stop Loss,Net P&L,Commissions,Realized R-Multiple,Setups,Mistakes,Notes\nMain,GBPUSD,Short,11/24/2026,9:31 AM,11/24/2026,10:10 AM,1,1.2741,1.2721,1.2761,196,4,9.9,FVG,,Good patience\n');
  const m=matched('tradezella',t);
  expect(m).toMatchObject({'Account Name':'account','Open Date':'openTime','Open Time':'openClock',Quantity:'size','Stop Loss':'stop','Net P&L':'netPnl',Commissions:'commission','Realized R-Multiple':'rResult',Setups:'setup'});
  const r=mapRow(t.headers,t.rows[0],opts(m));
  // Risk = 20 pips × 1 lot × 100,000 = $200 → R = 196 / 200, not the 9.9 in the file.
  expect(r.mapped.preview).toMatchObject({time:'09:31:00',pnl:196,r:0.98,rEstimated:false});expect(r.mapped.rImported).toBe(9.9);
 });
 test('Edgewonk Excel export',()=>{
  const cells=['Entry Date','Instrument','Direction','Entry Price','Stop Loss','Position Size','Result (Currency)','Result (R)','Setup','Comment'];
  const row=['2026-11-24 09:31','US30','Long','44000','43950','1','120','2.4','Breakout','Held to target'];
  const xml=`<row r="1">${cells.map((h,i)=>`<c r="${'ABCDEFGHIJ'[i]}1" t="inlineStr"><is><t>${h}</t></is></c>`).join('')}</row><row r="2">${row.map((v,i)=>`<c r="${'ABCDEFGHIJ'[i]}2" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`;
  const wb=zipSync({'[Content_Types].xml':strToU8('<Types/>'),'xl/workbook.xml':strToU8('<workbook><sheets><sheet name="Journal" sheetId="1" r:id="rId1"/></sheets></workbook>'),
   'xl/_rels/workbook.xml.rels':strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),'xl/worksheets/sheet1.xml':strToU8(`<worksheet><sheetData>${xml}</sheetData></worksheet>`)});
  const [s]=readXlsx(wb),m=matched('edgewonk',s);
  expect(m).toMatchObject({'Entry Date':'openTime',Instrument:'instrument',Direction:'direction','Stop Loss':'stop','Position Size':'size','Result (Currency)':'netPnl','Result (R)':'rResult',Setup:'setup',Comment:'notes'});
  expect(mapRow(s.headers,s.rows[0],opts(m)).mapped.preview).toMatchObject({symbol:'US30',pnl:120});
 });
 test('TradesViz export',()=>{
  const t=table('Open Date,Open Time,Symbol,Side,Quantity,Avg Entry Price,Avg Exit Price,Profit,Commission,Notes,Tags\n2026-11-24,09:31,ETHUSD,Long,2,3000,3050,98,2,Trend day,momentum\n');
  const m=matched('tradesviz',t);
  expect(m).toMatchObject({'Open Date':'openTime','Open Time':'openClock',Quantity:'size','Avg Entry Price':'entry','Avg Exit Price':'exit',Profit:'netPnl'});
  expect(mapRow(t.headers,t.rows[0],opts(m)).mapped.preview).toMatchObject({time:'09:31:00',pnl:98});
 });
 test('a time column before the date column still ends up as the time of day',()=>{
  const m=Object.fromEntries(suggestMapping(['Open Time','Open Date','Pair'],[['09:31','2026-11-24','GOLD']]).map(c=>[c.header,c.target]));
  expect(m).toMatchObject({'Open Time':'openClock','Open Date':'openTime'});
 });
});

describe('grouping fills into trades',()=>{
 const H=['Date/Time','Symbol','Side','Qty','Price','Commission','Account'];
 const M:Mapping={'Date/Time':'openTime',Symbol:'instrument',Side:'direction',Qty:'size',Price:'entry',Commission:'commission',Account:'account'};
 const pv=(s:string,price:number)=>defaultPointValue(s,price);
 test('a fills table is recognized; a trades table with a result is not',()=>{expect(looksLikeFills(M)).toBe(true);expect(looksLikeFills({...M,X:'exit'})).toBe(false);expect(looksLikeFills({...M,X:'netPnl'})).toBe(false);});
 test('scale in, scale out: one trade with weighted prices and summed commissions',()=>{
  const rows=[['2026-11-24 09:31:00','EURUSD','Buy','1','1.0800','2','Main'],['2026-11-24 09:40:00','EURUSD','Buy','1','1.0820','2','Main'],
   ['2026-11-24 10:00:00','EURUSD','Sell','1.5','1.0850','3','Main'],['2026-11-24 10:15:00','EURUSD','Sell','0.5','1.0830','1','Main']];
  const g=groupFills(H,rows,M,{dateOrder:'auto',pointValue:pv});
  expect(g.trades).toHaveLength(1);
  const [t]=g.trades;expect(t.rows).toEqual([0,1,2,3]);
  const c=Object.fromEntries(FILL_HEADERS.map((h,i)=>[h,t.cells[i]]));
  // Entry 1.0810, exit (1.5×1.0850 + 0.5×1.0830)/2 = 1.0845, size 2, gross (1.0845−1.0810)×2×100,000 = 700.
  expect(c).toMatchObject({'Open date':'2026-11-24 09:31:00','Close date':'2026-11-24 10:15:00',Instrument:'EURUSD',Direction:'Long','Entry price':'1.081','Exit price':'1.0845',Size:'2','Gross P&L':'700',Commission:'8',Account:'Main'});
  const r=mapRow([...FILL_HEADERS],t.cells,opts(FILL_MAPPING));
  expect(r.status).toBe('ready');expect(r.mapped.preview).toMatchObject({side:'long',pnl:692});
 });
 test('a fill that flips the position closes one trade and opens the next',()=>{
  const rows=[['2026-11-24 09:00','EURUSD','Buy','1','1.0800','0',''],['2026-11-24 09:30','EURUSD','Sell','3','1.0850','0',''],['2026-11-24 10:00','EURUSD','Buy','2','1.0830','0','']];
  const g=groupFills(H,rows,M,{dateOrder:'auto',pointValue:pv});
  expect(g.trades.map(t=>[t.cells[3],t.cells[6],t.cells[7],t.rows])).toEqual([['Long','1','500',[0,1]],['Short','2','400',[1,2]]]);
 });
 test('separate instruments and accounts never mix; an open position stays out',()=>{
  const rows=[['2026-11-24 09:00','EURUSD','Buy','1','1.08','0','A'],['2026-11-24 09:01','GBPUSD','Sell','1','1.27','0','A'],['2026-11-24 09:02','EURUSD','Buy','1','1.08','0','B'],
   ['2026-11-24 09:10','EURUSD','Sell','1','1.09','0','A'],['2026-11-24 09:11','GBPUSD','Buy','1','1.26','0','A']];
  const g=groupFills(H,rows,M,{dateOrder:'auto',pointValue:pv});
  expect(g.trades.map(t=>[t.cells[2],t.cells[11],t.cells[7]])).toEqual([['EURUSD','A','1000'],['GBPUSD','A','1000'],['EURUSD','B','']]);
  const open=mapRow([...FILL_HEADERS],g.trades[2].cells,opts(FILL_MAPPING));
  expect(open.status).toBe('needs_fix');expect(open.issues).toContain('missing_result');
 });
 test('without a point value, the fills’ own P&L column is used',()=>{
  const rows=[['2026-11-24 09:00','US100','Buy','1','21480','1','','0'],['2026-11-24 09:30','US100','Sell','1','21500','1','','40']];
  const g=groupFills([...H,'P&L'],rows,{...M,'P&L':'netPnl'},{dateOrder:'auto',pointValue:()=>null});
  const c=Object.fromEntries(FILL_HEADERS.map((h,i)=>[h,g.trades[0].cells[i]]));
  expect(c).toMatchObject({'Gross P&L':'','Net P&L':'40',Commission:'2'});
 });
 test('rows that are not fills are reported, not guessed',()=>{
  expect(groupFills(H,[['','EURUSD','Buy','1','1.08','0',''],['2026-11-24 09:00','EURUSD','?','1','1.08','0','']],M,{dateOrder:'auto'}).unusable).toEqual([0,1]);
 });
 test('a TraderSync executions export maps with its preset and groups',()=>{
  const t=table('Date/Time,Symbol,Action,Qty,Price,Commission\n11/24/2026 09:31:00,XAUUSD,Buy,0.5,2634.10,1\n11/24/2026 10:01:00,XAUUSD,Sell,0.5,2638.10,1\n');
  const m=matched('tradersync',t);
  expect(m).toMatchObject({'Date/Time':'openTime',Symbol:'instrument',Action:'direction',Qty:'size',Price:'entry',Commission:'commission'});
  expect(looksLikeFills(m)).toBe(true);
  const g=groupFills(t.headers,t.rows,m,{dateOrder:'auto',pointValue:pv});
  const r=mapRow([...FILL_HEADERS],g.trades[0].cells,opts(FILL_MAPPING));
  // (2638.10 − 2634.10) × 0.5 × 100 = 200 gross, 2 commission.
  expect(r.mapped.preview).toMatchObject({date:'2026-11-24',time:'09:31:00',symbol:'XAUUSD',side:'long',pnl:198});expect(r.mapped.shared!.duration).toBe(30);
 });
});
