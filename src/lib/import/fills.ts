/**
 * Fills (executions) -> trades. Used when an export lists each buy and sell
 * separately (TraderSync "Executions", MetaTrader deals, broker fills).
 *
 * Per account and instrument, in time order: a trade opens when the position
 * leaves zero and closes when it returns to zero. A fill that crosses zero
 * closes the trade and opens the next one with the rest. Entry and exit are
 * size-weighted averages; size is the quantity opened; commissions add up.
 * Gross P&L comes from prices and the point value when it is known, otherwise
 * from the fills' own P&L column. A position still open at the end stays out
 * (no result) until the trader fixes it.
 */
import {parseDateTime,parseDirection,parseNumber,fold,type DateOrder,type Mapping,type Target} from './fields';

export const FILL_HEADERS=['Open date','Close date','Instrument','Direction','Entry price','Exit price','Size','Gross P&L','Net P&L','Commission','Notes','Account'] as const;
export const FILL_MAPPING:Mapping={'Open date':'openTime','Close date':'closeTime',Instrument:'instrument',Direction:'direction','Entry price':'entry','Exit price':'exit',Size:'size','Gross P&L':'grossPnl','Net P&L':'netPnl',Commission:'commission',Notes:'notes',Account:'account'};
/** Trades built from fills carry numbers the app computed itself (dot decimal, exact). */
export const FILL_NUMBER_FORMATS=Object.fromEntries(FILL_HEADERS.map(h=>[h,'dot' as const]));

interface Fill{row:number;at:number;when:string;symbol:string;account:string;sign:1|-1;qty:number;price:number;commission:number;pnl:number|null;notes:string}
const round=(n:number,d=10)=>Number(n.toFixed(d));

/** Does this table look like fills? A price and size per row, and no result of any kind (no P&L, R or exit price). Anything else is a trades table unless the trader says otherwise. */
export function looksLikeFills(mapping:Mapping){
 const has=(t:Target)=>Object.values(mapping).includes(t);
 return has('size')&&has('entry')&&has('direction')&&!has('exit')&&!has('netPnl')&&!has('grossPnl')&&!has('rResult');
}

export function groupFills(headers:string[],rows:string[][],mapping:Mapping,o:{dateOrder:DateOrder;pointValue?:(symbol:string,price:number)=>number|null}){
 const col=(t:Target)=>headers.findIndex(h=>mapping[h]===t);
 const c={open:col('openTime'),clock:col('openClock'),symbol:col('instrument'),side:col('direction'),qty:col('size'),price:col('entry'),commission:col('commission'),pnl:col('netPnl'),account:col('account')};
 const notesCols=headers.map((h,i)=>mapping[h]==='notes'?i:-1).filter(i=>i>=0);
 const fills:Fill[]=[],unusable:number[]=[];
 rows.forEach((r,row)=>{
  const when=[r[c.open]??'',c.clock>=0?r[c.clock]??'':''].join(' ').trim(),w=parseDateTime(when,o.dateOrder);
  const sign=parseDirection(r[c.side]??''),qty=Math.abs(parseNumber(r[c.qty])??0),price=parseNumber(r[c.price]);
  if(!w||!sign||!qty||price===null||!(r[c.symbol]??'').trim()){unusable.push(row);return;}
  fills.push({row,at:Date.parse(`${w.date}T${w.time??'00:00:00'}Z`)-(w.offsetMinutes??0)*60000,when,symbol:(r[c.symbol]??'').trim(),account:c.account>=0?(r[c.account]??'').trim():'',
   sign:sign==='long'?1:-1,qty,price,commission:Math.abs(parseNumber(r[c.commission])??0),pnl:c.pnl>=0?parseNumber(r[c.pnl]):null,notes:notesCols.map(i=>r[i]).filter(Boolean).join('\n')});
 });
 fills.sort((a,b)=>a.at-b.at||a.row-b.row);
 type Open={sign:1|-1;pos:number;opened:number;entryCost:number;closed:number;exitCost:number;gross:number;pnl:number|null;commission:number;first:Fill;last:Fill;rows:number[];notes:string[]};
 const open=new Map<string,Open>(),trades:Open[]=[];
 const start=(f:Fill,qty:number):Open=>({sign:f.sign,pos:f.sign*qty,opened:qty,entryCost:qty*f.price,closed:0,exitCost:0,gross:0,pnl:null,commission:0,first:f,last:f,rows:[],notes:[]});
 for(const f of fills){
  const key=`${fold(f.account)}|${f.symbol.toUpperCase()}`;
  let t=open.get(key),qty=f.qty;
  if(!t){t=start(f,qty);open.set(key,t);qty=0;}
  else if(f.sign===t.sign){t.pos+=f.sign*qty;t.opened+=qty;t.entryCost+=qty*f.price;qty=0;}
  else{
   const closing=Math.min(qty,Math.abs(t.pos)),avgEntry=t.entryCost/t.opened,pv=o.pointValue?.(f.symbol,f.price)??null;
   t.closed+=closing;t.exitCost+=closing*f.price;t.pos+=f.sign*closing;qty-=closing;
   if(pv!==null)t.gross+=(f.price-avgEntry)*closing*t.sign*pv;else t.gross=Number.NaN;
  }
  if(!t.rows.includes(f.row))t.rows.push(f.row);
  t.commission+=f.commission;if(f.pnl!==null)t.pnl=(t.pnl??0)+f.pnl;if(f.notes)t.notes.push(f.notes);t.last=f;
  if(Math.abs(t.pos)<1e-9){trades.push(t);open.delete(key);
   // The rest of a fill that crossed zero opens the next trade.
   if(qty>1e-9){const next=start(f,qty);next.rows.push(f.row);open.set(key,next);}
  }
 }
 trades.push(...open.values());
 trades.sort((a,b)=>a.first.at-b.first.at||a.first.row-b.first.row);
 const out=trades.map(t=>{
  const closed=t.closed>0&&Math.abs(t.pos)<1e-9,grossKnown=closed&&Number.isFinite(t.gross);
  return {rows:t.rows,cells:[t.first.when,closed?t.last.when:'',t.first.symbol,t.sign===1?'Long':'Short',String(round(t.entryCost/t.opened)),closed?String(round(t.exitCost/t.closed)):'',String(round(t.opened,8)),
   grossKnown?String(round(t.gross,2)):'',!grossKnown&&closed&&t.pnl!==null?String(round(t.pnl,2)):'',String(round(t.commission,2)),[...new Set(t.notes)].join('\n'),t.first.account]};
 });
 return {headers:[...FILL_HEADERS],trades:out,unusable};
}
