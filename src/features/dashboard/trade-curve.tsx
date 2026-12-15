'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type KeyboardEvent,type PointerEvent} from 'react';
import {CartesianGrid,Line,LineChart,ReferenceDot,ReferenceLine,ResponsiveContainer,XAxis,YAxis} from 'recharts';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {Button} from '@/components/ui';
import {InstrumentIcon} from '@/components/instrument-icon';
import {api} from '@/lib/client';
import {money,formatR,formatLocale,percent} from '@/lib/format';
import {useLanguage} from '@/lib/i18n';
import type {CurvePoint} from '@/lib/analytics/multi-account';
import type {Trade,TradingAccount,Units} from '@/types/trading';
import {AccountDot,fill} from '@/features/workspace/account-scope';
import {TradeDetails} from '@/features/journal/trade-dialog';

const MARGIN={top:12,right:12,bottom:2,left:0},Y_WIDTH=66;
const axis={stroke:'var(--text-faint)',fontSize:12,tickLine:false,axisLine:false} as const;

/**
 * Combined equity curve, explorable trade by trade.
 *
 * The x axis is the trade's position (not its date, which repeats when several
 * trades share a day), so every point maps to exactly one trade. Pointer
 * events over the plot pick the nearest trade while hovering or dragging
 * (mouse, touch and pen); the detail sits beside the chart so it never covers
 * the line. A slider, the arrow keys and Previous/Next step through the history.
 */
export function TradeCurve({points,accounts,units,currency}:{points:CurvePoint[];accounts:TradingAccount[];units:Units;currency:string}){
 const {t,language}=useLanguage();
 const trades=useMemo(()=>points.filter(p=>p.trade),[points]);
 const [active,setActive]=useState(points.length-1),[open,setOpen]=useState<Trade|null>(null);
 const plot=useRef<HTMLDivElement>(null),dragging=useRef(false);
 useEffect(()=>setActive(points.length-1),[points.length]);
 const pick=(v:{usd:number;pct:number;r:number})=>units==='usd'?v.usd:units==='pct'?v.pct:v.r;
 const data=useMemo(()=>points.map((p,i)=>{const row:Record<string,number>={x:i};for(const [k,v] of Object.entries(p.values))row[k]=pick(v);return row;}),[points,units]);// eslint-disable-line react-hooks/exhaustive-deps
 const fmt=(v:number)=>units==='usd'?new Intl.NumberFormat(formatLocale(),{notation:'compact',maximumFractionDigits:1}).format(v):units==='pct'?percent(v):formatR(v);
 const dayLabel=useCallback((date:string|null)=>{if(!date)return '';const [y,m,d]=date.split('-').map(Number);return new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,d)));},[language]);
 const ticks=useMemo(()=>{const n=points.length,count=Math.min(7,n);return n<2?[0]:Array.from({length:count},(_,i)=>Math.round(i*(n-1)/(count-1)));},[points.length]);
 const clamp=(i:number)=>Math.max(1,Math.min(points.length-1,i));
 // Nearest trade to the pointer, from the plot's own geometry.
 const indexAt=(clientX:number)=>{const box=plot.current?.getBoundingClientRect();if(!box||points.length<2)return active;
  const left=box.left+MARGIN.left+Y_WIDTH,width=box.width-MARGIN.left-Y_WIDTH-MARGIN.right;
  return clamp(Math.round((clientX-left)/width*(points.length-1)));};
 const onPointer=(e:PointerEvent<HTMLDivElement>)=>{if(e.pointerType==='mouse'||dragging.current)setActive(indexAt(e.clientX));};
 const onDown=(e:PointerEvent<HTMLDivElement>)=>{dragging.current=true;e.currentTarget.setPointerCapture(e.pointerId);setActive(indexAt(e.clientX));};
 const onUp=(e:PointerEvent<HTMLDivElement>)=>{dragging.current=false;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);};
 const onKey=(e:KeyboardEvent<HTMLDivElement>)=>{const step={ArrowLeft:-1,ArrowRight:1,PageDown:-10,PageUp:10}[e.key];
  if(step){e.preventDefault();setActive(i=>clamp(i+step));}else if(e.key==='Home'){e.preventDefault();setActive(1);}else if(e.key==='End'){e.preventDefault();setActive(points.length-1);}};
 const point=points[active],trade=point?.trade,position=trades.findIndex(p=>p===point)+1;
 const byId=new Map(accounts.map(a=>[a.id,a]));
 const value=(usd:number,r:number|null)=>{const rText=r===null?'—':`${formatR(r)}`,usdText=`${usd>0?'+':''}${money(usd,currency)}`;return units==='usd'?`${usdText} · ${rText}`:`${rText} · ${usdText}`;};
 async function openTrade(){if(!trade)return;try{const r=await api<{trades:Trade[]}>(`/api/trade-ideas/${trade.ideaId}`);setOpen(r.trades.find(x=>x.id===trade.tradeId)??r.trades[0]??null);}catch{/* The journal remains available. */}}
 const lineSeries=[{key:'total',color:'var(--text)',width:2.6},...accounts.map(a=>({key:a.id,color:a.color||'var(--text-faint)',width:1.6}))];
 return <div className="trade-curve">
  <div className="trade-curve-plot">
   <div ref={plot} className="trade-curve-surface" tabIndex={0} role="slider" aria-label={t('curve.explore')} aria-valuemin={1} aria-valuemax={trades.length} aria-valuenow={Math.max(1,position)} aria-valuetext={trade?`${trade.symbol} ${dayLabel(point.date)}`:''}
    onPointerMove={onPointer} onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}>
    <ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={MARGIN}>
     <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5"/>
     <XAxis dataKey="x" type="number" domain={[0,Math.max(1,points.length-1)]} ticks={ticks} tickFormatter={i=>dayLabel(points[Number(i)]?.date??null)} {...axis} dy={10} allowDecimals={false}/>
     <YAxis {...axis} width={Y_WIDTH} domain={['auto','auto']} tickFormatter={v=>fmt(Number(v))}/>
     <ReferenceLine y={0} stroke="var(--border-strong)" strokeDasharray="3 4"/>
     {lineSeries.map(s=><Line key={s.key} type="linear" dataKey={s.key} stroke={s.color} strokeWidth={s.width} dot={false} isAnimationActive={false}/>)}
     <ReferenceLine x={active} stroke="var(--primary)" strokeOpacity={.7}/>
     {lineSeries.map(s=>data[active]?.[s.key]!==undefined&&<ReferenceDot key={s.key} x={active} y={data[active][s.key]} r={s.key==='total'?6:4} fill={s.key==='total'?'var(--surface)':s.color} stroke={s.key==='total'?'var(--accent)':'var(--surface)'} strokeWidth={s.key==='total'?3:1.5}/>)}
    </LineChart></ResponsiveContainer>
   </div>
   <label className="trade-curve-slider"><span>{t('curve.stepThrough')}</span><input type="range" min={1} max={Math.max(1,points.length-1)} value={active} onChange={e=>setActive(clamp(Number(e.target.value)))} aria-label={t('curve.stepThrough')}/></label>
  </div>
  <aside className="trade-curve-detail" aria-live="polite">
   {trade?<>
    <span className="eyebrow">{fill(t('curve.tradeOf'),{n:position,total:trades.length})}</span>
    <div className="trade-curve-head"><InstrumentIcon instrumentId={trade.instrumentId} symbol={trade.symbol} size={30}/><div><strong>{trade.symbol||t('journal.unspecified')}{trade.direction?` · ${t(trade.direction==='long'?'session.buy':'session.sell')}`:''}</strong>
     <small>{[dayLabel(point.date),trade.time?.slice(0,5),trade.executions.map(e=>byId.get(e.accountId)?.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</small></div></div>
    <div className="trade-curve-this"><span>{t('curve.thisTrade')}</span><strong className={trade.usd>=0?'positive':'negative'}>{value(trade.usd,trade.r)}</strong></div>
    <span className="trade-curve-sub">{t('curve.after')}</span>
    <dl className="trade-curve-totals">{accounts.map(a=>{const v=point.values[a.id];return v&&<div key={a.id}><dt><AccountDot color={a.color}/>{a.name}</dt><dd>{value(v.usd,v.r)}</dd></div>;})}
     <div className="total"><dt>{t('overview.total')}</dt><dd className={point.values.total.usd>=0?'positive':'negative'}>{value(point.values.total.usd,point.values.total.r)}</dd></div></dl>
    <div className="trade-curve-nav"><Button variant="secondary" disabled={active<=1} onClick={()=>setActive(i=>clamp(i-1))}><ChevronLeft size={15}/>{t('curve.previous')}</Button><Button variant="secondary" disabled={active>=points.length-1} onClick={()=>setActive(i=>clamp(i+1))}>{t('curve.next')}<ChevronRight size={15}/></Button></div>
    <Button className="full-width" onClick={()=>void openTrade()}>{t('curve.open')}</Button>
   </>:<p className="muted">{t('overview.curveEmpty')}</p>}
  </aside>
  <p className="trade-curve-hint">{t('curve.hint')}</p>
  {open&&<TradeDetails key={open.id} trade={open} onClose={()=>setOpen(null)}/>}
 </div>;
}
