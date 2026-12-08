'use client';
import {useEffect,useMemo,useState} from 'react';
import {Check,ChevronLeft,ChevronRight} from 'lucide-react';
import {Empty,ErrorMessage,PageHeading,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {money,number} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {addDays,type Impact,type LocalEvent} from '@/lib/analytics/economic';
import {fill} from '@/features/workspace/account-scope';
import type {getAgenda} from '@/lib/server/repository';
import {News} from './news';

type Agenda=Awaited<ReturnType<typeof getAgenda>>;
const IMPACTS:Impact[]=['high','medium','low'];
const FILTER_KEY='tradedata-agenda-filters';

export function AgendaPage(){
 const {t}=useLanguage(),[tab,setTab]=useState<'calendar'|'headlines'>('calendar');
 return <><div className="segmented page-tabs" role="tablist">{(['calendar','headlines'] as const).map(v=><button key={v} type="button" role="tab" aria-selected={tab===v} className={tab===v?'selected':''} onClick={()=>setTab(v)}>{t(v==='calendar'?'agenda.tabCalendar':'agenda.tabHeadlines')}</button>)}</div>{tab==='calendar'?<EconomicCalendar/>:<News/>}</>;
}

function ImpactBars({impact}:{impact:Impact}){const level=impact==='high'?3:impact==='medium'?2:1;return <span className={`impact-bars ${impact}`} aria-hidden="true">{[1,2,3].map(i=><i key={i} className={i<=level?'on':''}/>)}</span>;}

export function EconomicCalendar(){
 const {t,language}=useLanguage(),locale=language==='es'?'es-MX':'en-US';
 const [week,setWeek]=useState<string|null>(null),[data,setData]=useState<Agenda|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const [impacts,setImpacts]=useState<Impact[]>(['high','medium']),[onlyMine,setOnlyMine]=useState(false),[currency,setCurrency]=useState<string[]>([]),[now,setNow]=useState(()=>Date.now());
 useEffect(()=>{try{const saved=JSON.parse(localStorage.getItem(FILTER_KEY)||'null');if(saved){if(Array.isArray(saved.impacts))setImpacts(saved.impacts);setOnlyMine(Boolean(saved.onlyMine));}}catch{/* Storage is optional. */}},[]);
 useEffect(()=>{try{localStorage.setItem(FILTER_KEY,JSON.stringify({impacts,onlyMine}));}catch{/* Storage is optional. */}},[impacts,onlyMine]);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer);},[]);
 useEffect(()=>{const abort=new AbortController();setLoading(true);setError('');
  let tz='UTC';try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';}catch{/* UTC */}
  api<Agenda>(`/api/agenda?${new URLSearchParams({tz,...(week?{week}:{})})}`,{signal:abort.signal}).then(setData).catch(e=>{if(!abort.signal.aborted)setError(message(e));}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
  return ()=>abort.abort();},[week]);
 const visible=useMemo(()=>(data?.events||[]).filter(e=>impacts.includes(e.impact)&&(!onlyMine||data!.myCurrencies.includes(e.currency))&&(!currency.length||currency.includes(e.currency))),[data,impacts,onlyMine,currency]);
 const days=useMemo(()=>{const map=new Map<string,LocalEvent[]>();for(const e of visible){const list=map.get(e.date)||[];list.push(e);map.set(e.date,list);}return [...map.entries()];},[visible]);
 const dayLabel=(date:string)=>new Intl.DateTimeFormat(locale,{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
 const range=data?`${new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${data.week}T12:00:00Z`))} – ${new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${addDays(data.week,4)}T12:00:00Z`))}`:'';
 const affects=(e:LocalEvent)=>data?data.myInstruments.filter(s=>{const cur=s.length===6?[s.slice(0,3),s.slice(3)]:[];return cur.includes(e.currency)||(e.currency==='USD'&&/^X(AU|AG)USD$/.test(s));}):[];
 const next=data?.next,seconds=next?Math.max(0,Math.floor((new Date(next.startsAt).getTime()-now)/1000)):0,pad=(n:number)=>String(n).padStart(2,'0');
 const countdown=`${pad(Math.floor(seconds/3600))}:${pad(Math.floor(seconds/60)%60)}:${pad(seconds%60)}`;
 const shift=(time:string,delta:number)=>{const m=Number(time.slice(0,2))*60+Number(time.slice(3,5))+delta,v=(m+1440)%1440;return `${pad(Math.floor(v/60))}:${pad(v%60)}`;};
 const value=(v:string|null,unit:string|null)=>v===null?'—':`${v}${unit&&!v.endsWith(unit)?unit:''}`;
 return <>
  <div className="page-heading" data-tour="news-main"><div><div className="eyebrow">{t('agenda.eyebrow')}</div><h1>{t('agenda.title')}</h1><p>{fill(t('agenda.description'),{tz:data?.timezone||'—'})}</p></div>
   {data?.status!=='unavailable'&&<div className="heading-actions agenda-weeks"><button className="icon-button" aria-label={t('agenda.prevWeek')} disabled={!data||loading} onClick={()=>data&&setWeek(addDays(data.week,-7))}><ChevronLeft size={17}/></button>
    <button className="button secondary" onClick={()=>setWeek(null)} disabled={loading}>{range||t('agenda.thisWeek')}</button>
    <button className="icon-button" aria-label={t('agenda.nextWeek')} disabled={!data||loading} onClick={()=>data&&setWeek(addDays(data.week,7))}><ChevronRight size={17}/></button></div>}</div>
  <ErrorMessage error={error}/>
  {data?.status==='stale'&&<p className="scope-bar-note warning agenda-status">{t('agenda.stale')}</p>}
  {data&&data.status!=='unavailable'&&<section className="agenda-filters">
   <label className="switch-row agenda-mine"><input type="checkbox" checked={onlyMine} disabled={!data.myCurrencies.length} onChange={e=>setOnlyMine(e.target.checked)}/><span><strong>{t('agenda.onlyMine')}</strong> <small>{data.myInstruments.length?data.myInstruments.slice(0,8).join(' · '):t('agenda.noInstruments')}</small></span></label>
   <div className="agenda-filter-group"><span>{t('agenda.impact')}</span>{IMPACTS.map(i=><button type="button" key={i} aria-pressed={impacts.includes(i)} className={`choice ${impacts.includes(i)?'selected':''}`} onClick={()=>setImpacts(c=>c.includes(i)?c.filter(x=>x!==i):[...c,i])}>{t(`agenda.impact.${i}` as MessageKey)}</button>)}</div>
   {data.currencies.length>0&&<div className="agenda-filter-group"><span>{t('agenda.currencies')}</span><button type="button" aria-pressed={!currency.length} className={`choice ${!currency.length?'selected':''}`} onClick={()=>setCurrency([])}>{t('agenda.allCurrencies')}</button>{data.currencies.map(c=><button type="button" key={c} aria-pressed={currency.includes(c)} className={`choice ${currency.includes(c)?'selected':''}`} onClick={()=>setCurrency(cur=>cur.includes(c)?cur.filter(x=>x!==c):[...cur,c])}>{c}</button>)}</div>}
  </section>}
  {loading&&!data&&<p className="table-status" role="status">{t('common.loading')}</p>}
  {data?.status==='unavailable'?<Panel className="coming-soon"><div className="coming-soon-body">
    <span className="coming-soon-badge">{t('agenda.soonBadge')}</span><h2>{t('agenda.soonTitle')}</h2><p>{t('agenda.soonText')}</p>
    <ul>{(['agenda.soon1','agenda.soon2','agenda.soon3','agenda.soon4'] as const).map(k=><li key={k}><Check size={15}/>{t(k)}</li>)}</ul>
    <small>{t('agenda.soonFoot')}</small>
   </div></Panel>:data&&<>
   <div className="agenda-layout"><Panel className="agenda-panel">{!days.length?<Empty title={t('agenda.title')} description={t('agenda.empty')}/>:
    <div className="table-scroll"><table className="agenda-table"><thead><tr><th>{t('agenda.colTime')}</th><th>{t('agenda.colCurrency')}</th><th>{t('agenda.colImpact')}</th><th>{t('agenda.colEvent')}</th><th className="numeric">{t('agenda.colActual')}</th><th className="numeric">{t('agenda.colForecast')}</th><th className="numeric">{t('agenda.colPrevious')}</th><th>{t('agenda.colAffects')}</th></tr></thead>
     <tbody>{days.map(([date,list])=>[<tr key={date} className="agenda-day"><td colSpan={8}>{date===data.today?`${t('agenda.today')} · `:''}{dayLabel(date)}</td></tr>,...list.map(e=>{const past=new Date(e.startsAt).getTime()<now,mine=affects(e);
      return <tr key={e.id} className={`${past?'past':''} ${e.id===next?.id?'is-next':''}`}><td className="mono">{e.time}</td><td><strong>{e.currency||e.country}</strong></td><td><ImpactBars impact={e.impact}/><span className="sr-only">{t(`agenda.impact.${e.impact}` as MessageKey)}</span></td><td>{e.event}</td>
       <td className={`numeric ${e.direction==='better'?'positive':e.direction==='worse'?'negative':''}`}><strong>{value(e.actual,e.unit)}</strong></td><td className="numeric">{value(e.forecast,e.unit)}</td><td className="numeric muted">{value(e.previous,e.unit)}</td>
       <td className="agenda-affects">{mine.length?mine.join(' · '):'—'}</td></tr>;})])}</tbody></table></div>}
   </Panel>
   <div className="agenda-side">
    <Panel className="next-event"><div className="panel-body">{next?<><span className="eyebrow">{fill(t('agenda.next'),{time:next.time})}</span><strong className="countdown">{countdown}</strong><p>{next.currency} · {next.event}</p><small>{fill(t('agenda.window'),{from:shift(next.time,-15),to:shift(next.time,15)})}</small></>:<p className="muted">{t('agenda.nextNone')}</p>}</div></Panel>
    <Panel title={t('agenda.history')} description={t('agenda.historyNote')}>{!data.history.available?<p className="panel-body muted">{t('agenda.historyUnavailable')}</p>:
     <dl className="stat-list">{data.history.types.map(row=><div key={row.type}><dt>{t(`agenda.type.${row.type}` as MessageKey)}</dt><dd className={(row.netR??row.netUsd)>=0?'positive':'negative'}>{fill(t('agenda.historyRow'),{ideas:row.ideas,result:row.netR===null?money(row.netUsd):`${row.netR>0?'+':''}${number(row.netR,1)}R`})}</dd></div>)}
      <div><dt>{t('agenda.historyQuiet')}</dt><dd className={(data.history.quiet.netR??data.history.quiet.netUsd)>=0?'positive':'negative'}>{fill(t('agenda.historyRow'),{ideas:data.history.quiet.ideas,result:data.history.quiet.netR===null?money(data.history.quiet.netUsd):`${data.history.quiet.netR>0?'+':''}${number(data.history.quiet.netR,1)}R`})}</dd></div>
      {!data.history.types.length&&<p className="muted history-empty">{t('agenda.historyEmpty')}</p>}</dl>}<div style={{height:12}}/></Panel>
   </div></div>
   <p className="source-caption">{t('agenda.source')}</p>
  </>}
 </>;
}
