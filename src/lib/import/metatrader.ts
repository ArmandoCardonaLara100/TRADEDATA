/**
 * MetaTrader trading reports (History → right-click → Report): MT5 HTML or
 * Open XML (.xlsx), the older XML spreadsheet (.xml), and MT4 detailed
 * statements (.htm/.html). The closed positions are read from the
 * "Positions" table (MT5) or "Closed Transactions" (MT4), found by their
 * column names in English or Spanish; deposits, credits and cancelled orders
 * are left out. Times are the broker's server time: the trader confirms that
 * time zone in step 2.
 */
import {XMLParser} from 'fast-xml-parser';
import {decodeText,sniffBinary,ImportFileError,MAX_ROWS} from './csv';
import {readXlsxGrids} from './xlsx';
import {fold,parseNumber,type Mapping} from './fields';

export const MT_HEADERS=['Open time','Close time','Symbol','Type','Volume','Open price','S / L','T / P','Close price','Commission','Swap','Profit','Ticket'] as const;
export const MT_MAPPING:Mapping={'Open time':'openTime','Close time':'closeTime',Symbol:'instrument',Type:'direction',Volume:'size','Open price':'entry','S / L':'stop','T / P':'target','Close price':'exit',Commission:'commission',Swap:'swap',Profit:'grossPnl',Ticket:'notes'};
export interface MtReport{kind:'mt4'|'mt5';account:string;rows:string[][];skipped:number}

const ENTITIES:Record<string,string>={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'"};
const decode=(s:string)=>s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi,(m,e:string)=>{const k=e.toLowerCase();if(ENTITIES[k]!==undefined)return ENTITIES[k];if(k.startsWith('#x'))return String.fromCodePoint(parseInt(k.slice(2),16));if(k.startsWith('#'))return String.fromCodePoint(Number(k.slice(1)));return m;});
const clean=(s:string)=>decode(s.replace(/<br\s*\/?>/gi,' ').replace(/<[^>]*>/g,'')).replace(/\s+/g,' ').trim();

/** HTML tables as rows of cells: hidden cells are skipped, merged cells take their full width. */
export function htmlGrid(html:string):string[][]{
 const body=html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi,'');
 const rows:string[][]=[];
 for(const tr of body.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)){
  if(/display\s*:\s*none|\bhidden\b/i.test(tr[1]))continue;
  const cells:string[]=[];
  for(const td of tr[2].matchAll(/<t([dh])\b([^>]*)>([\s\S]*?)<\/t\1>/gi)){
   const attrs=td[2];if(/display\s*:\s*none|class\s*=\s*["']?[^"'>]*\bhidden\b/i.test(attrs))continue;
   const span=Math.min(50,Math.max(1,Number(/colspan\s*=\s*["']?(\d+)/i.exec(attrs)?.[1]??1)));
   cells.push(clean(td[3]),...Array(span-1).fill(''));
  }
  if(cells.some(Boolean))rows.push(cells);
  if(rows.length>MAX_ROWS*4)break;
 }
 return rows;
}

/** XML Spreadsheet 2003 (older "XML (Excel)" exports). */
export function spreadsheetMlGrid(xml:string):string[][]{
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new ImportFileError('binary','XML entity declarations are not accepted.');
 const doc=new XMLParser({ignoreAttributes:false,removeNSPrefix:true,parseTagValue:false,trimValues:false}).parse(xml) as Record<string,unknown>;
 const arr=(x:unknown):unknown[]=>x===undefined?[]:Array.isArray(x)?x:[x];
 const obj=(x:unknown)=>(x&&typeof x==='object'?x:{}) as Record<string,unknown>;
 const text=(x:unknown):string=>x===undefined||x===null?'':typeof x==='object'?text(obj(x)['#text']):String(x);
 const rows:string[][]=[];
 for(const ws of arr(obj(doc.Workbook).Worksheet))for(const r of arr(obj(obj(ws).Table).Row)){
  const cells:string[]=[];
  for(const c of arr(obj(r).Cell)){const cell=obj(c),index=Number(text(cell['@_Index']));if(index>0)while(cells.length<index-1)cells.push('');
   cells.push(clean(text(cell.Data)));for(let k=0;k<Number(text(cell['@_MergeAcross'])||0);k++)cells.push('');}
  if(cells.some(Boolean))rows.push(cells);
 }
 return rows;
}

const has=(cell:string,words:string[])=>{const f=fold(cell);return words.some(w=>f===w||f.startsWith(`${w} `));};
const W={symbol:['symbol','simbolo','item','instrumento','activo'],type:['type','tipo'],profit:['profit','beneficio','ganancia','resultado'],volume:['volume','volumen','size','tamano','lotes','lots'],
 time:['time','open time','close time','hora','fecha','tiempo','hora de apertura','hora de cierre'],price:['price','open price','close price','precio'],sl:['s l','sl','stop loss'],tp:['t p','tp','take profit'],
 commission:['commission','comision'],swap:['swap'],tax:['taxes','tax','fee','impuestos','cargo','tarifa'],ticket:['ticket','position','posicion','order','orden'],balance:['balance','saldo'],direction:['direction','direccion']};
const at=(row:string[],words:string[],nth=0)=>{let n=-1;for(let i=0;i<row.length;i++)if(has(row[i],words)&&++n===nth)return i;return -1;};

/** Finds the closed-positions table and returns it in a fixed column order. */
export function extractPositions(grid:string[][]):MtReport{
 const headerAt=grid.findIndex(r=>at(r,W.symbol)>=0&&at(r,W.type)>=0&&at(r,W.profit)>=0&&at(r,W.volume)>=0);
 if(headerAt<0)throw new ImportFileError('no_header','No positions table was found. In MetaTrader, open History, choose Positions and save the report again.');
 const head=grid[headerAt];
 // A Deals table (with Balance and Direction columns) is not a list of positions.
 if(at(head,W.balance)>=0&&at(head,W.direction)>=0)throw new ImportFileError('no_header','This report lists deals, not positions. In MetaTrader 5, open History, choose Positions and save the report again.');
 const idx={symbol:at(head,W.symbol),type:at(head,W.type),volume:at(head,W.volume),open:at(head,W.time,0),close:at(head,W.time,1),openPrice:at(head,W.price,0),closePrice:at(head,W.price,1),
  sl:at(head,W.sl),tp:at(head,W.tp),commission:at(head,W.commission),swap:at(head,W.swap),tax:at(head,W.tax),profit:at(head,W.profit),ticket:at(head,W.ticket)};
 const kind:MtReport['kind']=idx.tax>=0&&grid.some(r=>r.some(c=>/closed transactions|transacciones cerradas/i.test(c)))?'mt4':'mt5';
 // "Account: 146864" in one cell, or "Account:" followed by "146864 (USD, Server…)".
 const top=grid.slice(0,headerAt).flatMap(r=>r.filter(Boolean));
 const account=top.map((c,i)=>/^(?:account|cuenta)\s*:?\s*(\d{3,})/i.exec(c)?.[1]??(/^(?:account|cuenta)\s*:?$/i.test(c)?/^\d{3,}/.exec(top[i+1]??'')?.[0]??'':'')).find(Boolean)??'';
 const out:string[][]=[];let skipped=0;
 for(const r of grid.slice(headerAt+1)){
  const filled=r.filter(Boolean).length;
  // The table ends at the next section title or header.
  const words=r.filter(Boolean);
  if(filled<=2&&words.every(w=>!/\d/.test(w)))break;
  if(at(r,W.symbol)>=0&&at(r,W.profit)>=0)break;
  const type=fold(r[idx.type]??'');
  // Deposits, credits and cancelled orders are counted as left out; total lines are just ignored.
  if(!/^(buy|sell|compra|venta)$/.test(type)){if(type)skipped++;continue;}
  const num=(i:number)=>i>=0?(/-?[\d\s.,]+/.exec((r[i]??'').replace(/\s+\/.*$/,''))?.[0]??'').replace(/\s+/g,''):'';
  const level=(i:number)=>{const v=parseNumber(num(i));return v&&v>0?num(i):'';};
  const fees=(parseNumber(num(idx.commission))??0)+(parseNumber(num(idx.tax))??0);
  out.push([r[idx.open]??'',idx.close>=0?r[idx.close]??'':'',r[idx.symbol]??'',type.startsWith('b')||type==='compra'?'Buy':'Sell',num(idx.volume),num(idx.openPrice),level(idx.sl),level(idx.tp),
   idx.closePrice>=0?num(idx.closePrice):'',String(Math.round(fees*100)/100),num(idx.swap),num(idx.profit),idx.ticket>=0&&r[idx.ticket]?`MetaTrader ticket ${r[idx.ticket]}`:'']);
  if(out.length>MAX_ROWS)throw new ImportFileError('too_many_rows','Reports can have up to 20,000 positions.');
 }
 return {kind,account,rows:out,skipped};
}

/** A MetaTrader report file (.htm/.html, .xlsx or .xml) as positions. */
export function readMetaTrader(bytes:Uint8Array,ext:string):MtReport{
 if(ext==='xlsx')return extractPositions(readXlsxGrids(bytes).flatMap(s=>s.rows));
 if(sniffBinary(bytes))throw new ImportFileError('binary','This is not a MetaTrader report.');
 const text=decodeText(bytes);
 if(ext==='xml'||/^\s*<\?xml[\s\S]{0,400}<(?:ss:)?Workbook/i.test(text))return extractPositions(spreadsheetMlGrid(text));
 return extractPositions(htmlGrid(text));
}

/** Broker symbol suffixes: "EURUSDm", "XAUUSD.raw", "US30.cash", "GBPUSD_i", "NAS100+" -> the base name to look up. */
export function symbolCandidates(raw:string){
 const s=raw.trim(),out=[s];
 const base=s.split(/[._+#\-!]/)[0];if(base&&base!==s)out.push(base);
 const lower=/^([A-Z0-9]{5,})[a-z]+$/.exec(base);if(lower)out.push(lower[1]);
 return [...new Set(out)];
}
