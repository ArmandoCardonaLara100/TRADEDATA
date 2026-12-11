'use client';
import {useState} from 'react';
import {AlertTriangle,Check,Download} from 'lucide-react';
import {Button} from '@/components/ui';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/features/workspace/account-scope';
import {signedMoney} from '@/lib/format';
import type {FieldCards} from '@/lib/import/review';
import type {Problem} from '@/lib/import/map-rows';
import type {NumberFormat} from '@/lib/import/normalize';

export type ProblemRow={row:number;line:number;status:string;state:string;issues:string[];problems:Problem[];error:string|null;preview:{pnl:number|null;rawSymbol:string;date:string|null;time:string|null}|null};
export type Symbol={raw:string;rows:number;instrumentId:string|null;symbol:string|null};
type Fix=Record<string,string|boolean>;

/** Step 3 "Revisar valores": how each field was read (real examples), then the rows that need the trader. */
export function ReviewValues(p:{
 fields:FieldCards;symbols:Symbol[];currency:string;defaultRisk:string|null;
 counts:{ready:number;needsFix:number;duplicates:number;warnings:number;total:number};
 problems:ProblemRow[];problemTotal:number;page:number;onPage:(page:number)=>void;
 onDateOrder:(order:'dmy'|'mdy')=>void;onNumberFormat:(header:string,format:NumberFormat)=>void;onDirection:(raw:string,side:'long'|'short')=>void;onPickSymbol:(raw:string)=>void;
 onFix:(row:number,fix:Fix,applyToSame:boolean)=>void;reportHref:string;busy:boolean;onBack:()=>void;onContinue:()=>void;
}){
 const {t,language}=useLanguage(),f=p.fields;
 const day=(value:string)=>{const [d,tm]=value.split(' ');const date=new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`));return tm?`${date}, ${tm}`:date;};
 const number=(n:number|null)=>n===null?'—':n.toLocaleString(language==='es'?'es-MX':'en-US',{maximumFractionDigits:8});
 const rows=(list:number[])=>list.length?fill(t('jimport.card.badRows'),{rows:list.slice(0,12).join(', ')+(list.length>12?'…':'')}):'';
 const fmtLabel=(fmt:NumberFormat|null,source:string|null)=>source==='excel'?t('jimport.card.excel'):fmt?t(`jimport.card.${fmt}` as MessageKey):t('jimport.card.needsChoice');
 const unknownSymbols=p.symbols.filter(s=>!s.instrumentId),renamed=p.symbols.filter(s=>s.instrumentId&&s.symbol&&s.symbol!==s.raw.toUpperCase());
 const other=f.result.bySource.gross+f.result.bySource.r,checked=f.result.check.match+f.result.check.mismatch;
 const risk=p.defaultRisk?`${(Number(p.defaultRisk)*100).toFixed(2).replace(/\.?0+$/,'')}%`:null;
 const n=(key:string,count:number)=>count===1?t(`${key}1` as MessageKey):fill(t(key as MessageKey),{count});
 return <div className="import-step3 review-values">
  <div className="review-head"><h2>{t('jimport.review.title')}</h2><p className="muted">{t('jimport.review.subtitle')}</p></div>
  <div className="review-cards">
   {/* Date and time */}
   <section className={`review-card ${f.date.needsChoice?'attention':''}`}>
    <header><strong>{t('jimport.card.date')}</strong>{f.date.header&&<small>{t('jimport.card.column')}: {f.date.header}</small>}{!f.date.needsChoice&&f.date.badRows.length===0&&<span className="import-pill matched"><Check size={11}/>{t('jimport.card.ok')}</span>}</header>
    <p className="review-format">{t('jimport.card.format')}: <strong>{f.date.order?t(`jimport.card.${f.date.order}` as MessageKey):t(`jimport.card.${f.date.kind}` as MessageKey)}</strong></p>
    {f.date.kind==='day_month'||f.date.kind==='mixed'||f.date.needsChoice?<div className="review-choice">{(f.date.needsChoice||f.date.conflict)&&<p className="warning-text"><AlertTriangle size={13}/> {t(f.date.conflict?'jimport.card.dateConflict':'jimport.card.dateAmbiguous')}</p>}
     <div className="segmented" role="group" aria-label={t('jimport.card.format')}>{(['dmy','mdy'] as const).map(o=><button type="button" key={o} className={f.date.order===o?'selected':''} aria-pressed={f.date.order===o} disabled={p.busy} onClick={()=>p.onDateOrder(o)}>{t(`jimport.card.${o}` as MessageKey)}</button>)}</div></div>:null}
    <ul className="review-examples">{f.date.examples.map(e=><li key={e.original}><code>{e.original}</code><span aria-hidden="true">→</span><strong>{day(String(e.value))}</strong></li>)}</ul>
    {f.date.total>0&&<p className={f.date.ok===f.date.total?'muted':'warning-text'}>{fill(t('jimport.card.dateCount'),{ok:f.date.ok,total:f.date.total})}{f.date.badRows.length>0&&` · ${rows(f.date.badRows)}`}</p>}
   </section>
   {/* Numbers, column by column */}
   <section className={`review-card ${f.numbers.some(x=>x.needsChoice)?'attention':''}`}>
    <header><strong>{t('jimport.card.numbers')}</strong>{f.numbers.every(x=>!x.needsChoice&&!x.badRows.length)&&<span className="import-pill matched"><Check size={11}/>{t('jimport.card.ok')}</span>}</header>
    <div className="review-columns">{f.numbers.map(x=><div key={x.header} className={`review-column ${x.needsChoice?'attention':''}`}>
     <div className="review-column-head"><strong>{x.header}</strong><small>{fmtLabel(x.format,x.source)}</small></div>
     {x.needsChoice&&<><p className="warning-text"><AlertTriangle size={13}/> {x.conflict?t('jimport.card.numberConflict'):fill(t('jimport.card.numberAmbiguous'),{example:x.examples[0]?.original??''})}</p>
      {x.suggested&&<p className="muted small">{fill(t('jimport.card.suggested'),{format:t(`jimport.card.${x.suggested}` as MessageKey)})}</p>}</>}
     {x.source!=='excel'&&<div className="segmented" role="group" aria-label={`${t('jimport.card.format')}: ${x.header}`}>{(['dot','comma'] as const).map(o=><button type="button" key={o} className={x.format===o?'selected':''} aria-pressed={x.format===o} disabled={p.busy} onClick={()=>p.onNumberFormat(x.header,o)}>{t(`jimport.card.${o}` as MessageKey)}</button>)}</div>}
     <ul className="review-examples">{x.examples.map(e=><li key={e.original}><code>{e.original}</code><span aria-hidden="true">→</span><strong>{number(e.value as number|null)}</strong></li>)}</ul>
     {x.total>0&&<p className={x.ok===x.total?'muted small':'warning-text small'}>{fill(t('jimport.card.numberCount'),{ok:x.ok,total:x.total})}{x.badRows.length>0&&` · ${rows(x.badRows)}`}</p>}
    </div>)}</div>
   </section>
   {/* Direction */}
   <section className={`review-card ${f.direction.values.some(v=>!v.side)?'attention':''}`}>
    <header><strong>{t('jimport.card.direction')}</strong>{f.direction.header&&<small>{t('jimport.card.column')}: {f.direction.header}</small>}{f.direction.values.every(v=>v.side)&&<span className="import-pill matched"><Check size={11}/>{t('jimport.card.ok')}</span>}</header>
    <ul className="review-values-list">{f.direction.values.map(v=><li key={v.raw} className={v.side?'':'unknown'}><code>{v.raw}</code><span aria-hidden="true">→</span>
     {v.side&&v.source!=='custom'?<strong className={v.side==='long'?'positive':'negative'}>{t(`jimport.card.${v.side}`)}</strong>:
      <select aria-label={`${t('jimport.card.direction')}: ${v.raw}`} value={v.side??''} disabled={p.busy} onChange={e=>p.onDirection(v.raw,e.target.value as 'long'|'short')}><option value="" disabled>{t('jimport.card.directionUnknown')}</option><option value="long">{t('jimport.card.long')}</option><option value="short">{t('jimport.card.short')}</option></select>}
     <small className="muted">{n('jimport.card.applyAll',v.count)}</small></li>)}</ul>
   </section>
   {/* Result */}
   <section className={`review-card ${f.result.check.mismatch?'attention':''}`}>
    <header><strong>{t('jimport.card.result')}</strong></header>
    <p className="muted">{fill(t('jimport.card.bySource'),{file:f.result.bySource.file,outcome:f.result.bySource.outcome,prices:f.result.bySource.prices,other})}</p>
    {f.outcome&&<><p className="review-format">{t('jimport.card.outcome')}: <strong>{f.outcome.header}</strong></p>
     <ul className="review-values-list">{f.outcome.values.map(v=><li key={v.raw} className={v.outcome?'':'unknown'}><code>{v.raw}</code><span aria-hidden="true">→</span><strong className={v.outcome==='win'?'positive':v.outcome==='loss'?'negative':''}>{v.outcome?t(`jimport.card.${v.outcome}` as MessageKey):t('jimport.card.outcomeUnknown')}</strong><small className="muted">{n('jimport.card.applyAll',v.count)}</small></li>)}</ul></>}
    <p className={f.result.check.mismatch?'warning-text':'muted'}>{checked?fill(t('jimport.card.check'),{match:f.result.check.match,checked}):t('jimport.card.checkNone')}</p>
    {f.result.check.unverifiable>0&&<p className="muted small">{fill(t('jimport.card.unverifiable'),{count:f.result.check.unverifiable})}</p>}
   </section>
   {/* Instruments */}
   <section className={`review-card ${unknownSymbols.length?'attention':''}`}>
    <header><strong>{t('jimport.card.instruments')}</strong>{!unknownSymbols.length&&<span className="import-pill matched"><Check size={11}/>{t('jimport.card.ok')}</span>}</header>
    {renamed.length>0&&<ul className="review-values-list">{renamed.slice(0,8).map(s=><li key={s.raw}><code>{s.raw}</code><span aria-hidden="true">→</span><strong>{s.symbol}</strong><small className="muted">{n('jimport.card.applyAll',s.rows)}</small></li>)}</ul>}
    {unknownSymbols.length?<><p className="warning-text"><AlertTriangle size={13}/> {fill(t('jimport.card.instrumentsUnknown'),{count:unknownSymbols.length})}</p>
     <ul className="review-values-list">{unknownSymbols.slice(0,12).map(s=><li key={s.raw} className="unknown"><code>{s.raw}</code><button type="button" className="text-link" onClick={()=>p.onPickSymbol(s.raw)}>{t('jimport.card.choose')}</button><small className="muted">{n('jimport.card.applyAll',s.rows)}</small></li>)}</ul></>
     :<p className="muted">{t('jimport.card.instrumentsOk')}</p>}
   </section>
   {/* Size and risk */}
   <section className="review-card">
    <header><strong>{t('jimport.card.risk')}</strong>{f.risk.sizeHeader&&<small>{t('jimport.card.column')}: {f.risk.sizeHeader}</small>}</header>
    <p className="muted">{fill(t('jimport.card.riskKinds'),{calculated:f.risk.kinds.calculated,estimated:f.risk.kinds.estimated,fromFile:f.risk.kinds.from_file,missing:f.risk.kinds.missing})}</p>
    {f.risk.noStop>0&&<p className="muted">{risk?fill(t('jimport.card.noStopRisk'),{count:f.risk.noStop,risk}):fill(t('jimport.card.noStopNoRisk'),{count:f.risk.noStop})}</p>}
   </section>
  </div>

  <section className="review-problems">
   <h3>{fill(t('jimport.problems.title'),{count:p.problemTotal,total:p.counts.total})}</h3>
   {p.problemTotal===0?<p className="muted">{t('jimport.problems.none')}</p>:<div className="import-table-wrap"><table className="import-preview review-problems-table">
    <thead><tr><th>{t('jimport.th.row')}</th><th>{t('jimport.th.problem')}</th><th>{t('jimport.th.inFile')}</th><th>{t('jimport.th.fix')}</th><th>{t('jimport.th.action')}</th></tr></thead>
    <tbody>{p.problems.map(r=><ProblemLine key={r.row} row={r} currency={p.currency} busy={p.busy} onFix={(fix,same)=>p.onFix(r.row,fix,same)} onPickSymbol={p.onPickSymbol}/>)}</tbody></table>
    {p.problemTotal>25&&<div className="import-pager"><Button variant="secondary" disabled={p.page<=1} onClick={()=>p.onPage(p.page-1)}>{t('jimport.prev')}</Button><span className="muted">{p.page} / {Math.ceil(p.problemTotal/25)}</span><Button variant="secondary" disabled={p.page*25>=p.problemTotal} onClick={()=>p.onPage(p.page+1)}>{t('jimport.next')}</Button></div>}</div>}
  </section>

  <div className="import-foot review-foot">
   <span className="review-counts">{fill(t('jimport.foot.counts'),{ready:p.counts.ready,fix:p.counts.needsFix,dup:p.counts.duplicates})}</span>
   <a className="button secondary" href={p.reportHref} download><Download size={15}/>{t('jimport.report')}</a>
   <Button variant="secondary" onClick={p.onBack}>{t('jimport.back')}</Button>
   <Button disabled={!p.counts.ready||p.busy} onClick={p.onContinue}>{n('jimport.continueN',p.counts.ready)}</Button>
  </div>
 </div>;
}

/** One row of "Filas con problemas": what's wrong, what the file says, and a correction that fits the problem. */
function ProblemLine({row:r,currency,busy,onFix,onPickSymbol}:{row:ProblemRow;currency:string;busy:boolean;onFix:(fix:Fix,applyToSame:boolean)=>void;onPickSymbol:(raw:string)=>void}){
 const {t}=useLanguage(),[same,setSame]=useState(false),[values,setValues]=useState<Record<string,string>>({});
 const main=r.problems[0];
 const set=(k:string,v:string)=>setValues(x=>({...x,[k]:v}));
 const apply=(fix:Fix=values)=>{if(Object.keys(fix).length)onFix(fix,same);};
 const field=main?.field;
 const numberInput=(key:string)=><input type="number" step="any" inputMode="decimal" aria-label={t('jimport.th.fix')} value={values[key]??''} onChange={e=>set(key,e.target.value)}/>;
 let editor:React.ReactNode=null;
 if(!main){editor=r.error?<span className="muted small">{r.error}</span>:null;}
 else if(main.issue==='stop_wrong_side')editor=<div className="review-fix-buttons">{main.suggestion&&<Button variant="secondary" disabled={busy} onClick={()=>apply({target:main.suggestion!,stop:''})}>{t('jimport.fix.useAsTarget')}</Button>}<Button variant="secondary" disabled={busy} onClick={()=>apply({stop:''})}>{t('jimport.fix.removeStop')}</Button></div>;
 else if(main.issue==='close_before_open'||field==='closeTime')editor=<Button variant="secondary" disabled={busy} onClick={()=>apply({closeTime:''})}>{t('jimport.fix.removeClose')}</Button>;
 else if(main.issue==='pnl_mismatch')editor=<div className="review-fix-buttons"><Button variant="secondary" disabled={busy} onClick={()=>apply({netPnl:main.suggestion??''})}>{fill(t('jimport.fix.useCalculated'),{value:signedMoney(Number(main.suggestion),currency)})}</Button></div>;
 else if(main.issue==='unknown_instrument')editor=<button type="button" className="text-link" onClick={()=>onPickSymbol(main.original??r.preview?.rawSymbol??'')}>{t('jimport.card.choose')}</button>;
 else if(field==='openTime')editor=<div className="review-fix-inputs"><input type="date" aria-label={t('jimport.th.date')} value={values.date??''} onChange={e=>set('date',e.target.value)}/><input type="time" aria-label={t('jimport.fix.time')} value={values.time??''} onChange={e=>set('time',e.target.value)}/><Button variant="secondary" disabled={busy||!values.date} onClick={()=>apply()}>{t('jimport.fix.apply')}</Button></div>;
 else if(field==='instrument')editor=<div className="review-fix-inputs"><input aria-label={t('jimport.th.instrument')} maxLength={30} value={values.symbol??''} onChange={e=>set('symbol',e.target.value)}/><Button variant="secondary" disabled={busy||!values.symbol} onClick={()=>apply()}>{t('jimport.fix.apply')}</Button></div>;
 else if(field==='direction')editor=<select aria-label={t('jimport.th.side')} value="" disabled={busy} onChange={e=>apply({direction:e.target.value})}><option value="" disabled>{t('jimport.th.side')}</option><option value="long">{t('jimport.card.long')}</option><option value="short">{t('jimport.card.short')}</option></select>;
 else if(field&&['netPnl','grossPnl','outcome','size','stop','target','entry','exit','commission'].includes(field)){
  const key=field==='grossPnl'||field==='outcome'?'netPnl':field;
  editor=<div className="review-fix-inputs">{numberInput(key)}<Button variant="secondary" disabled={busy||values[key]===undefined||values[key]===''} onClick={()=>apply({[key]:values[key]})}>{t('jimport.fix.apply')}</Button></div>;
 }
 const explain=main?.issue==='pnl_mismatch'?fill(t('jimport.explain.pnl_mismatch'),{value:signedMoney(Number(main.suggestion),currency)}):main&&['stop_wrong_side','close_before_open'].includes(main.issue)?t(`jimport.explain.${main.issue}` as MessageKey):'';
 const canApplySame=main&&main.original!==undefined&&!['pnl_mismatch','stop_wrong_side','close_before_open'].includes(main.issue);
 return <tr className={`state-${r.state}`}>
  <td className="num">{r.line}</td>
  <td><span className={`import-pill ${r.state==='warning'?'check':'needs'}`}>{t(`jimport.state.${r.state}` as MessageKey)}</span> {r.problems.map(x=>t(`jimport.problem.${x.issue}` as MessageKey)).join(' · ')||(r.error??'')}{explain&&<small className="muted review-explain">{explain}</small>}</td>
  <td>{main?.original!==undefined?<code>{main.original||'—'}</code>:<span className="muted">—</span>}</td>
  <td>{editor}{canApplySame&&<label className="review-same"><input type="checkbox" checked={same} onChange={e=>setSame(e.target.checked)}/>{t('jimport.fix.applySame')}</label>}</td>
  <td><Button variant="ghost" disabled={busy} onClick={()=>onFix({skip:true},false)}>{t('jimport.fix.skipRow')}</Button></td>
 </tr>;
}
