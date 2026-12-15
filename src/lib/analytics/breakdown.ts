import {weekday,type InsightUnit} from './what-works';

/**
 * Estadísticas (redesign step 5): breakdowns of closed trades ("units", one per trade, chronological,
 * from /api/insights for the account scope and period in view). Same definitions everywhere:
 *   win rate = wins ÷ (wins + losses); P&L = net; average R = total R ÷ trades with R;
 *   profit factor = gross profit ÷ |gross loss| in money (as on Resumen), null without losses.
 */
export interface BreakdownRow {key:string;trades:number;wins:number;losses:number;winRate:number|null;pnl:number;averageR:number|null;totalR:number|null;profitFactor:number|null}

export function measure(key:string,units:InsightUnit[]):BreakdownRow{
 const wins=units.filter(u=>u.outcome==='win').length,losses=units.filter(u=>u.outcome==='loss').length;
 const rs=units.flatMap(u=>u.r===null?[]:[u.r]),totalR=rs.length?rs.reduce((a,b)=>a+b,0):null;
 const gain=units.filter(u=>u.usd>0).reduce((a,u)=>a+u.usd,0),pain=Math.abs(units.filter(u=>u.usd<0).reduce((a,u)=>a+u.usd,0));
 return {key,trades:units.length,wins,losses,winRate:wins+losses?wins/(wins+losses):null,pnl:units.reduce((a,u)=>a+u.usd,0),
  averageR:totalR===null?null:totalR/rs.length,totalR,profitFactor:pain>0?gain/pain:null};
}
/** One row per key; units without a key go to `missing` (e.g. "Sin setup") when given, otherwise they are left out. */
export function breakdown(units:InsightUnit[],keyOf:(u:InsightUnit)=>string|null,missing?:string):BreakdownRow[]{
 const groups=new Map<string,InsightUnit[]>();
 for(const u of units){const k=keyOf(u)??missing??null;if(k===null)continue;groups.set(k,[...(groups.get(k)||[]),u]);}
 return [...groups.entries()].map(([k,list])=>measure(k,list)).sort((a,b)=>b.trades-a.trades||a.key.localeCompare(b.key));
}

/* ---------- Market sessions (approved definition) ----------
 * The trade's own session field when set (Sydney counts as Asia). Otherwise its opening time, read in the
 * user's time zone, placed on London and New York clocks (daylight saving follows each city):
 *   Asia 00:00–08:00 London · London 08:00–13:00 London · New York 08:00–17:00 New York (after London).
 * No opening time → no session. */
export type MarketSession='asia'|'london'|'new_york';
export function recordedSession(value:string):MarketSession|null{
 const v=value.trim().toLowerCase();
 if(!v)return null;if(/asia|sydney|tokyo|tokio/.test(v))return 'asia';if(/london|londres/.test(v))return 'london';if(/new ?york|nueva york|ny/.test(v))return 'new_york';return null;
}
/** Minutes of the day in `zone` for a UTC instant. */
function clock(instant:Date,zone:string){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant);
 const h=Number(parts.find(p=>p.type==='hour')?.value),m=Number(parts.find(p=>p.type==='minute')?.value);return h*60+m;}
/** The UTC instant of a wall-clock date + time in `zone` (two passes settle daylight-saving offsets). */
export function zonedInstant(date:string,time:string,zone:string){
 const [y,mo,d]=date.split('-').map(Number),[h,mi]=time.split(':').map(Number),target=Date.UTC(y,mo-1,d,h,mi);
 let guess=target;
 for(let i=0;i<2;i++){const parts=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(guess));
  const get=(t:string)=>Number(parts.find(p=>p.type===t)?.value);const shown=Date.UTC(get('year'),get('month')-1,get('day'),get('hour'),get('minute'));guess+=target-shown;}
 return new Date(guess);
}
export function marketSession(unit:Pick<InsightUnit,'session'|'date'|'time'>,zone:string):MarketSession|null{
 const recorded=recordedSession(unit.session);if(recorded)return recorded;
 if(!unit.date||!unit.time||!/^\d{2}:\d{2}/.test(unit.time))return null;
 let instant:Date;try{instant=zonedInstant(unit.date,unit.time.slice(0,5),zone||'UTC');}catch{return null;}
 const london=clock(instant,'Europe/London'),ny=clock(instant,'America/New_York');
 if(london>=8*60&&london<13*60)return 'london';
 if(ny>=8*60&&ny<17*60)return 'new_york';
 if(london<8*60)return 'asia';
 return null;
}

/* ---------- Day and hour ---------- */
export const WEEKDAY_KEYS=['mon','tue','wed','thu','fri','sat','sun'] as const;
export const hourOf=(unit:Pick<InsightUnit,'time'>)=>unit.time&&/^\d{2}:/.test(unit.time)?Number(unit.time.slice(0,2)):null;
/** Average realized R per weekday × hour; cells without trades are absent (never 0.0 R). */
export function heatmap(units:InsightUnit[]){
 const cells=new Map<string,{trades:number;averageR:number|null;rs:number[]}>();
 for(const u of units){const d=weekday(u.date),h=hourOf(u);if(!d||h===null)continue;const k=`${d}:${h}`;const c=cells.get(k)||{trades:0,averageR:null,rs:[]};c.trades++;if(u.r!==null)c.rs.push(u.r);c.averageR=c.rs.length?c.rs.reduce((a,b)=>a+b,0)/c.rs.length:null;cells.set(k,c);}
 return cells;
}

/* ---------- Streaks and R curve ---------- */
/** Cumulative realized R over closed trades in time order (trades without R add nothing and are marked). */
export function rCurve(units:InsightUnit[]){
 let total=0;return units.map((u,i)=>{if(u.r!==null)total+=u.r;return {n:i+1,r:total,hasR:u.r!==null,date:u.date};});
}
/** Drawdown in R from the previous peak of the R curve (0 at a new high). */
export function rDrawdown(units:InsightUnit[]){
 let peak=0;return rCurve(units).map(p=>{peak=Math.max(peak,p.r);return {n:p.n,drawdown:p.r-peak};});
}

/* ---------- "Lo que te funciona" ---------- */
export type Insight={kind:'bestInstrument'|'bestSetup'|'direction';subject:string;direction?:'long'|'short';averageR?:number;wins:number;losses:number;trades:number;small:boolean};
/**
 * Up to three facts from the trades in view, each with its sample: the best instrument and best setup by
 * average R (only when there are at least two to compare), and the instrument × direction with the most
 * trades and both outcomes. Nothing is said without data.
 */
export function insights(units:InsightUnit[],minSample=10):Insight[]{
 const out:Insight[]=[];
 const best=(rows:BreakdownRow[])=>rows.filter(r=>r.averageR!==null).sort((a,b)=>b.averageR!-a.averageR!||b.trades-a.trades||a.key.localeCompare(b.key))[0];
 const instruments=breakdown(units,u=>u.symbol||null);
 if(instruments.filter(r=>r.averageR!==null).length>=2){const r=best(instruments);out.push({kind:'bestInstrument',subject:r.key,averageR:r.averageR!,wins:r.wins,losses:r.losses,trades:r.trades,small:r.trades<minSample});}
 const setups=breakdown(units,u=>u.setup||null);
 if(setups.filter(r=>r.averageR!==null).length>=2){const r=best(setups);out.push({kind:'bestSetup',subject:r.key,averageR:r.averageR!,wins:r.wins,losses:r.losses,trades:r.trades,small:r.trades<minSample});}
 const sides=breakdown(units,u=>u.symbol&&u.direction?`${u.symbol}|${u.direction}`:null).filter(r=>r.wins>0&&r.losses>0).sort((a,b)=>b.trades-a.trades||a.key.localeCompare(b.key));
 if(sides[0]){const [symbol,direction]=sides[0].key.split('|');out.push({kind:'direction',subject:symbol,direction:direction as 'long'|'short',wins:sides[0].wins,losses:sides[0].losses,trades:sides[0].trades,small:sides[0].trades<minSample});}
 return out.slice(0,3);
}
