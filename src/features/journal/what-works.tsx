'use client';
import {useEffect,useMemo,useState} from 'react';
import {InstrumentIcon} from '@/components/instrument-icon';
import {Empty,ErrorMessage,Panel} from '@/components/ui';
import {api,message} from '@/lib/client';
import {money,number,percent} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {localTradeDate} from '@/lib/trade-date';
import {baseline,bestAndWorst,groupUnits,heatmap,measureValue,type GroupBy,type GroupStats,type InsightUnit,type Measure} from '@/lib/analytics/what-works';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';

type Result={units:InsightUnit[];countBy:'idea'|'execution';accounts:number;period:string};
const GROUPS:GroupBy[]=['rr','hour','weekday','setup','instrument','session','account'];
const MEASURES:Measure[]=['expectancy','winRate','net','profitFactor'];
const SAMPLE_KEY='tradedata-min-sample';

export function WhatWorks(){
 const {scopeQuery,period,accounts}=useWorkspace(),{t}=useLanguage();
 const [data,setData]=useState<Result|null>(null),[error,setError]=useState(''),[by,setBy]=useState<GroupBy>('rr'),[measure,setMeasure]=useState<Measure>('expectancy');
 const [minSample,setMinSample]=useState(10);
 useEffect(()=>{try{const saved=Number(localStorage.getItem(SAMPLE_KEY));if(saved>=1&&saved<=100)setMinSample(saved);}catch{/* Storage is optional. */}},[]);
 useEffect(()=>{const abort=new AbortController();setError('');
  api<Result>(`/api/insights?${scopeQuery}&period=${period}&today=${localTradeDate()}`,{signal:abort.signal}).then(setData).catch(e=>{if(!abort.signal.aborted)setError(message(e));});
  return ()=>abort.abort();},[scopeQuery,period]);
 const groups=useMemo(()=>data?groupUnits(data.units,by,minSample):[],[data,by,minSample]);
 const picks=useMemo(()=>bestAndWorst(groups),[groups]);
 const map=useMemo(()=>data?heatmap(data.units):null,[data]);
 const kind=t(data?.countBy==='execution'?'works.executions':'works.ideas');
 const label=(key:string)=>by==='rr'?(key==='<1'?'< 1R':key==='>3'?'> 3R':`${key.replace('-',' – ')}R`):by==='hour'?(key==='12+'?'12:00+':key.replace('-',':00 – ')+':00'):by==='weekday'?t(`works.day.${key}` as MessageKey):by==='account'?accounts.find(a=>a.id===key)?.name||key:key;
 const labelNode=(key:string)=>by==='instrument'?<span className="inline-instrument"><InstrumentIcon symbol={key} size={18}/>{key}</span>:label(key);
 const format=(m:Measure,v:number|null)=>v===null?'—':m==='winRate'?percent(v*100,1):m==='profitFactor'?number(v,2):m==='net'?`${v>0?'+':''}${number(v,1)}R`:`${v>0?'+':''}${number(v,2)}R`;
 const values=groups.map(g=>measureValue(g,measure)).filter((v):v is number=>v!==null),base=baseline(measure);
 const span=Math.max(...values.map(v=>Math.abs(v-base)),measure==='winRate'?0.1:0.1);
 const saveSample=(value:number)=>{const v=Math.min(100,Math.max(1,Math.round(value)||10));setMinSample(v);try{localStorage.setItem(SAMPLE_KEY,String(v));}catch{/* Storage is optional. */}};
 const periodLabel=t(`scope.period.${period}` as MessageKey).toLowerCase();
 if(error)return <ErrorMessage error={error}/>;
 if(!data)return <p className="table-status" role="status">{t('common.loading')}</p>;
 const card=(title:string,group:GroupStats|null,tone:string)=><div className={`works-card ${tone}`}><span className="eyebrow">{title}</span>{group?<><h2>{labelNode(group.key)}{group.small&&<span className="small-sample">{t('works.small')}</span>}</h2><p>{fill(t('works.bestDetail'),{exp:format('expectancy',group.expectancy),kind:kind.replace(/s$/,''),wr:group.winRate===null?'—':percent(group.winRate*100,1),count:group.count})}</p></>:<><h2>{t('works.none')}</h2><p>{t('works.noneDetail')}</p></>}</div>;
 return <div className="works">
  <section className="works-controls">
   <div className="works-row"><span>{t('works.groupBy')}</span><div className="chip-group">{GROUPS.map(g=><button type="button" key={g} aria-pressed={by===g} className={`choice ${by===g?'selected':''}`} onClick={()=>setBy(g)}>{t(`works.by.${g}` as MessageKey)}</button>)}</div></div>
   <div className="works-row"><span>{t('works.measure')}</span><div className="chip-group">{MEASURES.map(m=><button type="button" key={m} aria-pressed={measure===m} className={`choice ${measure===m?'selected':''}`} onClick={()=>setMeasure(m)}>{t(`works.m.${m}` as MessageKey)}</button>)}</div>
    <small className="works-context">{fill(t('works.context'),{units:data.units.length,kind,accounts:data.accounts,period:periodLabel})}</small></div>
  </section>
  {!data.units.length?<Panel><Empty title={t('works.empty')} description={t('works.noneDetail')}/></Panel>:<>
   <div className="works-cards">{card(t('works.best'),picks.best,'good')}{card(t('works.worst'),picks.worst,'bad')}
    <div className="works-card"><span className="eyebrow">{t('works.confidence')}</span><h2>{fill(t('works.confidenceTitle'),{small:picks.small,total:picks.total})}</h2><p>{t('works.confidenceText')}</p>
     <label className="min-sample">{t('works.minSample')} <input type="number" min={1} max={100} value={minSample} onChange={e=>saveSample(Number(e.target.value))}/></label></div></div>
   <Panel title={fill(t('works.chartTitle'),{measure:t(`works.m.${measure}` as MessageKey),by:by==='rr'?t('works.by.rr'):t(`works.by.${by}` as MessageKey).toLowerCase()})} actions={<span className="panel-note">{fill(t('works.baseline'),{value:format(measure,base)})}</span>}>
    {by==='rr'&&data.units.some(u=>u.rewardRisk===null)&&<p className="panel-note works-note">{t('works.rrNone')}</p>}
    <div className="table-scroll"><table className="works-table"><thead><tr><th>{t(`works.by.${by}` as MessageKey)}</th><th aria-hidden="true"/><th className="numeric">{measure==='expectancy'?t('works.colExp'):t(`works.m.${measure}` as MessageKey)}</th><th className="numeric">{t('works.colCount')}</th><th className="numeric">{t('works.colNet')}</th></tr></thead>
     <tbody>{groups.map(g=>{const v=measureValue(g,measure),delta=v===null?0:v-base,width=Math.min(50,Math.abs(delta)/span*50);return <tr key={g.key}>
      <td><strong>{labelNode(g.key)}</strong>{g.small&&<span className="small-sample">{t('works.small')}</span>}</td>
      <td className="bar-cell"><span className="bar-axis"/>{v!==null&&<span className={`bar ${delta>=0?'up':'down'}`} style={{width:`${width}%`,[delta>=0?'left':'right']:'50%'}}/>}</td>
      <td className={`numeric ${delta>0?'positive':delta<0?'negative':''}`}>{format(measure,v)}</td><td className="numeric">{g.count}</td>
      <td className="numeric">{g.netR!==null?`${g.netR>0?'+':''}${number(g.netR,1)}R`:money(g.netUsd)}</td></tr>;})}</tbody></table></div>
   </Panel>
   {map&&<Panel className="section-gap" title={t('works.heatmap')} actions={<span className="panel-note">{t('works.heatmapNote')}</span>}>
    <div className="table-scroll"><table className="heatmap"><thead><tr><th/>{map.days.map(d=><th key={d}>{t(`works.day.${d}` as MessageKey)}</th>)}</tr></thead>
     <tbody>{map.hours.map(h=><tr key={h}><th scope="row">{h}</th>{map.days.map(d=>{const c=map.cell(h,d),intensity=c?Math.min(1,Math.abs(c.expectancy)/1):0;
      return <td key={d}><span className={`heat ${!c?'empty':c.expectancy>0?'up':c.expectancy<0?'down':'flat'}`} style={c?{['--heat' as string]:String(0.25+intensity*0.75)}:undefined} title={c?`${c.count}`:undefined}>{c?`${c.expectancy>0?'+':''}${number(c.expectancy,2)}R`:'—'}</span></td>;})}</tr>)}</tbody></table></div>
   </Panel>}
  </>}
 </div>;
}
