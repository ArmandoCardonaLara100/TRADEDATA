'use client';
import {useState} from 'react';
import {AlertTriangle,Check,ChevronDown,Download,RotateCcw,Sparkles} from 'lucide-react';
import {Button} from '@/components/ui';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/features/workspace/account-scope';
import type {FieldCards} from '@/lib/import/review';
import type {AutoFix,Problem} from '@/lib/import/map-rows';
import type {NumberFormat} from '@/lib/import/normalize';

export type DuplicateOf={accountId:string;accountName:string;date:string|null;time:string|null;symbol:string;pnl:number|null}|{row:number};
export type ProblemRow={row:number;line:number;status:string;state:string;issues:string[];problems:Problem[];error:string|null;fix?:Record<string,string>|null;duplicateOf?:DuplicateOf|null;preview:{pnl:number|null;rawSymbol:string;date:string|null;time:string|null;entry?:number|null}|null};
export type AutoRow={row:number;line:number;status:string;auto:AutoFix[]};
export type Symbol={raw:string;rows:number;instrumentId:string|null;symbol:string|null};
type Fix=Record<string,string|boolean>;
const SYMBOLS:Record<string,string>={USD:'$',EUR:'€',GBP:'£',MXN:'$'};

/**
 * Numbers in the app's language, kept apart from how the file is read: Spanish "2634,10", English
 * "2,634.10". Prices keep the decimals the file wrote; money always shows two.
 */
function useNumbers(currency:string){
 const {language}=useLanguage(),locale=language==='es'?'es-ES':'en-US';
 const decimals=(original?:string)=>{const m=/[.,](\d{1,8})\D*$/.exec(original??'');return m?m[1].length:0;};
 const number=(n:number|null|undefined,original?:string)=>{if(n===null||n===undefined)return '—';const d=original!==undefined?decimals(original):Math.min(8,(String(n).split('.')[1]??'').length);
  return n.toLocaleString(locale,{minimumFractionDigits:d,maximumFractionDigits:Math.max(d,0)});};
 const money=(n:number|null|undefined,signed=true)=>{if(n===null||n===undefined||!Number.isFinite(n))return '—';
  const sign=n<0?'−':signed&&n>0?'+':'';return `${sign}${SYMBOLS[currency]??''}${Math.abs(n).toLocaleString(locale,{minimumFractionDigits:2,maximumFractionDigits:2})}${SYMBOLS[currency]?'':` ${currency}`}`;};
 return {number,money,locale};
}

/** Step 3 "Revisar valores": how each field was read (real examples), what was corrected by itself, then the rows that need the trader. */
export function ReviewValues(p:{
 fields:FieldCards;symbols:Symbol[];currency:string;defaultRisk:string|null;
 counts:{ready:number;needsFix:number;duplicates:number;warnings:number;total:number;rowFix?:number;decisions?:number;autoFixed?:number;skipped?:number};
 problems:ProblemRow[];problemTotal:number;page:number;onPage:(page:number)=>void;
 autoRows:AutoRow[];noAuto:string[];duplicateRows:ProblemRow[];accountName:string;onUndo:(key:string)=>void;onRedo:(key:string)=>void;onPickForRow:(row:number)=>void;
 onDateOrder:(order:'dmy'|'mdy')=>void;onNumberFormat:(header:string,format:NumberFormat)=>void;onDirection:(raw:string,side:'long'|'short')=>void;onPickSymbol:(raw:string)=>void;
 onFix:(row:number,fix:Fix,applyToSame:boolean)=>void;reportHref:string;busy:boolean;onBack:()=>void;onContinue:()=>void;
}){
 const {t,language}=useLanguage(),f=p.fields,{number,money}=useNumbers(p.currency);
 const day=(value:string)=>{const [d,tm]=value.split(' ');const date=new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`));return tm?`${date}, ${tm}`:date;};
 const rows=(list:number[])=>list.length?fill(t('jimport.card.badRows'),{rows:list.slice(0,12).join(', ')+(list.length>12?'…':'')}):'';
 const fmtLabel=(fmt:NumberFormat|null,source:string|null)=>source==='excel'?t('jimport.card.excel'):fmt?t(`jimport.card.${fmt}` as MessageKey):t('jimport.card.needsChoice');
 const unknownSymbols=p.symbols.filter(s=>!s.instrumentId),renamed=p.symbols.filter(s=>s.instrumentId&&s.symbol&&s.symbol!==s.raw.toUpperCase().replace(/[^A-Z0-9]/g,''));
 const other=f.result.bySource.gross+f.result.bySource.r,checked=f.result.check.match+f.result.check.mismatch;
 const risk=p.defaultRisk?`${(Number(p.defaultRisk)*100).toFixed(2).replace(/\.?0+$/,'')}%`:null;
 const n=(key:string,count:number)=>count===1?t(`${key}1` as MessageKey):fill(t(key as MessageKey),{count});
 const dateSuggestion=f.date.needsChoice&&!f.date.conflict&&f.date.suggested?f.date.suggested:null;
 const left=p.counts.needsFix;
 return <div className="import-step3 review-values">
  <div className="review-head"><h2>{t('jimport.review.title')}</h2><p className="muted">{t('jimport.review.subtitle')}</p></div>
  <div className="review-cards">
   {/* Date and time: settled by the file, or a suggestion to confirm once for the whole file. */}
   <section className={`review-card ${f.date.needsChoice?'attention':''}`}>
    <header><strong>{t('jimport.card.date')}</strong>{f.date.header&&<small>{t('jimport.card.column')}: {f.date.header}</small>}{!f.date.needsChoice&&f.date.badRows.length===0&&<span className="import-pill matched"><Check size={11}/>{t('jimport.card.ok')}</span>}</header>
    {dateSuggestion?<>
     <p className="review-suggest"><AlertTriangle size={13}/> {fill(t('jimport.card.dateSuggested'),{format:t(`jimport.card.${dateSuggestion}` as MessageKey)})}</p>
     {(f.date.clues??[]).length>0&&<p className="muted small">{t('jimport.card.dateWhy')} {(f.date.clues??[]).map(c=>t(`jimport.clue.${c}` as MessageKey)).join(' · ')}</p>}
    </>:<p className="review-format">{t('jimport.card.format')}: <strong>{f.date.order?t(`jimport.card.${f.date.order}` as MessageKey):t(`jimport.card.${f.date.kind}` as MessageKey)}</strong></p>}
    <ul className="review-examples">{f.date.examples.map(e=><li key={e.original}><code>{e.original}</code><span aria-hidden="true">→</span><strong>{day(String(e.value))}</strong></li>)}</ul>
    {f.date.kind==='day_month'||f.date.kind==='mixed'||f.date.needsChoice?<div className="review-choice">
     {f.date.conflict&&<p className="warning-text"><AlertTriangle size={13}/> {t('jimport.card.dateConflict')}</p>}
     {f.date.needsChoice&&!dateSuggestion&&!f.date.conflict&&<p className="warning-text"><AlertTriangle size={13}/> {t('jimport.card.dateAmbiguous')}</p>}
     <div className="segmented review-toggle" role="radiogroup" aria-label={t('jimport.card.format')}>{(['dmy','mdy'] as const).map(o=>{const on=(f.date.order??dateSuggestion)===o;
      return <button type="button" role="radio" key={o} className={on?'selected':''} aria-checked={on} disabled={p.busy} onClick={()=>p.onDateOrder(o)}>{on&&<Check size={12}/>}{t(`jimport.card.${o}` as MessageKey)}</button>;})}</div>
     {dateSuggestion&&<Button disabled={p.busy} onClick={()=>p.onDateOrder(dateSuggestion)}>{fill(t('jimport.card.dateConfirm'),{format:t(`jimport.card.${dateSuggestion}` as MessageKey)})}</Button>}
    </div>:null}
    {f.date.total>0&&<p className={f.date.ok===f.date.total?'muted':'warning-text'}>{fill(t('jimport.card.dateCount'),{ok:f.date.ok,total:f.date.total})}{f.date.badRows.length>0&&` · ${rows(f.date.badRows)}`}</p>}
   </section>
   {/* Numbers, column by column */}
   <section className={`review-card ${f.numbers.some(x=>x.needsChoice)?'attention':''}`}>
    <header><strong>{t('jimport.card.numbers')}</strong>{f.numbers.every(x=>!x.needsChoice&&!x.badRows.length)&&<span className="import-pill matched"><Check size={11}/>{t('jimport.card.ok')}</span>}</header>
    <div className="review-columns">{f.numbers.map(x=><div key={x.header} className={`review-column ${x.needsChoice?'attention':''}`}>
     <div className="review-column-head"><strong>{x.header}</strong><small>{fmtLabel(x.format,x.source)}</small></div>
     {x.needsChoice&&<><p className="warning-text"><AlertTriangle size={13}/> {x.conflict?t('jimport.card.numberConflict'):fill(t('jimport.card.numberAmbiguous'),{example:x.examples[0]?.original??''})}</p>
      {x.suggested&&<p className="muted small">{fill(t('jimport.card.suggested'),{format:t(`jimport.card.${x.suggested}` as MessageKey)})}</p>}</>}
     {x.source!=='excel'&&<div className="segmented review-toggle" role="radiogroup" aria-label={`${t('jimport.card.format')}: ${x.header}`}>{(['dot','comma'] as const).map(o=><button type="button" role="radio" key={o} className={x.format===o?'selected':''} aria-checked={x.format===o} disabled={p.busy} onClick={()=>p.onNumberFormat(x.header,o)}>{x.format===o&&<Check size={12}/>}{t(`jimport.card.${o}` as MessageKey)}</button>)}</div>}
     <ul className="review-examples">{x.examples.map(e=><li key={e.original}><code>{e.original}</code><span aria-hidden="true">→</span><strong>{number(e.value as number|null,e.original)}</strong></li>)}</ul>
     {x.total>0&&<p className={x.ok===x.total?'muted small':'warning-text small'}>{fill(t('jimport.card.numberCount'),{ok:x.ok,total:x.total})}{x.badRows.length>0&&` · ${rows(x.badRows)}`}</p>}
    </div>)}</div>
   </section>
   {/* Direction: an unknown value is decided once; the prices suggest a side when all its rows agree. */}
   <section className={`review-card ${f.direction.values.some(v=>!v.side)?'attention':''}`}>
    <header><strong>{t('jimport.card.direction')}</strong>{f.direction.header&&<small>{t('jimport.card.column')}: {f.direction.header}</small>}{f.direction.values.every(v=>v.side)&&<span className="import-pill matched"><Check size={11}/>{t('jimport.card.ok')}</span>}</header>
    <ul className="review-values-list">{f.direction.values.map(v=><li key={v.raw} className={v.side?'':'unknown'}><code>{v.raw}</code><span aria-hidden="true">→</span>
     {v.side&&v.source!=='custom'?<strong className={v.side==='long'?'positive':'negative'}>{t(`jimport.card.${v.side}`)}</strong>:
      <span className="review-decide">{!v.side&&v.suggested&&<Button variant="secondary" disabled={p.busy} onClick={()=>p.onDirection(v.raw,v.suggested!)}><Check size={13}/>{fill(t('jimport.card.useSide'),{side:t(`jimport.card.${v.suggested}`)})}</Button>}
       <select aria-label={`${t('jimport.card.direction')}: ${v.raw}`} value={v.side??''} disabled={p.busy} onChange={e=>p.onDirection(v.raw,e.target.value as 'long'|'short')}><option value="" disabled>{t('jimport.card.directionUnknown')}</option><option value="long">{t('jimport.card.long')}</option><option value="short">{t('jimport.card.short')}</option></select></span>}
     <small className="muted">{n('jimport.card.applyAll',v.count)}{!v.side&&v.suggested?` · ${t('jimport.card.sideWhy')}`:''}{v.inferred?` · ${fill(t('jimport.card.inferred'),{count:v.inferred})}`:''}</small></li>)}</ul>
   </section>
   {/* Result */}
   <section className={`review-card ${f.result.check.mismatch?'attention':''}`}>
    <header><strong>{t('jimport.card.result')}</strong></header>
    <p className="muted">{fill(t('jimport.card.bySource'),{file:f.result.bySource.file,outcome:f.result.bySource.outcome,prices:f.result.bySource.prices,other})}</p>
    {f.outcome&&<><p className="review-format">{t('jimport.card.outcome')}: <strong>{f.outcome.header}</strong></p>
     <ul className="review-values-list">{f.outcome.values.map(v=><li key={v.raw} className={v.outcome?'':'unknown'}><code>{v.raw}</code><span aria-hidden="true">→</span><strong className={v.outcome==='win'?'positive':v.outcome==='loss'?'negative':''}>{v.outcome?t(`jimport.card.${v.outcome}` as MessageKey):t('jimport.card.outcomeUnknown')}</strong><small className="muted">{n('jimport.card.applyAll',v.count)}</small></li>)}</ul></>}
    {f.result.signFixed>0&&<p className="muted">{n('jimport.card.signFixed',f.result.signFixed)}</p>}
    <p className={f.result.check.mismatch?'warning-text':'muted'}>{checked?fill(t('jimport.card.check'),{match:f.result.check.match,checked}):f.result.blocked==='contract'?t('jimport.card.checkContract'):t('jimport.card.checkNone')}</p>
    {f.result.check.unverifiable>0&&<p className="muted small">{fill(t('jimport.card.unverifiable'),{count:f.result.check.unverifiable})}</p>}
   </section>
   {/* Instruments: one question per unknown symbol, for all its rows. */}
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

  <AutoCorrections rows={p.autoRows} undone={p.noAuto} busy={p.busy} onUndo={p.onUndo} onRedo={p.onRedo} number={number} money={money}/>

  <section className="review-problems">
   <h3>{fill(t('jimport.problems.title'),{count:p.problemTotal,total:p.counts.total})}</h3>
   {p.problemTotal===0&&(p.counts.rowFix??0)===0?<p className="muted">{(p.counts.decisions??0)>0?n('jimport.problems.onlyDecisions',p.counts.decisions??0):t('jimport.problems.none')}</p>:p.problemTotal===0?<p className="warning-text" role="alert">{t('jimport.problems.notLoaded')}</p>:<div className="import-table-wrap"><table className="import-preview review-problems-table">
    <thead><tr><th>{t('jimport.th.row')}</th><th>{t('jimport.th.problem')}</th><th>{t('jimport.th.inFile')}</th><th>{t('jimport.th.fix')}</th><th>{t('jimport.th.action')}</th></tr></thead>
    <tbody>{p.problems.map(r=><ProblemLine key={r.row} row={r} busy={p.busy} number={number} money={money} onFix={(fix,same)=>p.onFix(r.row,fix,same)} onPickForRow={()=>p.onPickForRow(r.row)}/>)}</tbody></table>
    {p.problemTotal>25&&<div className="import-pager"><Button variant="secondary" disabled={p.page<=1} onClick={()=>p.onPage(p.page-1)}>{t('jimport.prev')}</Button><span className="muted">{p.page} / {Math.ceil(p.problemTotal/25)}</span><Button variant="secondary" disabled={p.page*25>=p.problemTotal} onClick={()=>p.onPage(p.page+1)}>{t('jimport.next')}</Button></div>}</div>}
  </section>

  <Duplicates rows={p.duplicateRows} busy={p.busy} money={money} onFix={p.onFix}/>

  <div className="import-foot review-foot">
   <span className="review-counts">{fill(t('jimport.foot.counts2'),{ready:p.counts.ready,auto:p.counts.autoFixed??0,fix:left,dup:p.counts.duplicates})}
    {p.counts.ready===0&&left>0?<strong className="warning-text"> · {n('jimport.foot.fixToContinue',left)}</strong>:left>0?<span className="muted"> · {n('jimport.foot.leftOut',left)}</span>:null}</span>
   <a className="button secondary" href={p.reportHref} download><Download size={15}/>{t('jimport.report')}</a>
   <Button variant="secondary" onClick={p.onBack}>{t('jimport.back')}</Button>
   <Button disabled={!p.counts.ready||p.busy} title={!p.counts.ready&&left?n('jimport.foot.fixToContinue',left):undefined} onClick={p.onContinue}>{n('jimport.continueN',p.counts.ready)}</Button>
  </div>
 </div>;
}

/** "Corregidas automáticamente · N": what the app changed by itself, why, and a way to undo each change. */
function AutoCorrections({rows,undone,busy,onUndo,onRedo,number,money}:{rows:AutoRow[];undone:string[];busy:boolean;onUndo:(key:string)=>void;onRedo:(key:string)=>void;number:(n:number|null|undefined,o?:string)=>string;money:(n:number|null|undefined,signed?:boolean)=>string}){
 const {t}=useLanguage();
 // An alias is one correction for every row with that symbol; signs and inferred sides are per row.
 const aliases=new Map<string,{fix:AutoFix;count:number}>(),each:{line:number;fix:AutoFix}[]=[];
 for(const r of rows)for(const a of r.auto){if(a.kind==='alias'){const x=aliases.get(a.key);aliases.set(a.key,{fix:a,count:(x?.count??0)+1});}else each.push({line:r.line,fix:a});}
 const total=rows.length;
 if(!total&&!undone.length)return null;
 const value=(a:AutoFix,v:string)=>a.field==='netPnl'?money(Number(v)):a.field==='direction'?t(`jimport.card.${v}` as MessageKey):v;
 const field=(a:AutoFix)=>t(`jimport.target.${a.field==='instrument'?'instrument':a.field==='direction'?'direction':'netPnl'}` as MessageKey);
 const why=(a:AutoFix)=>a.kind==='alias'?t('jimport.auto.alias'):a.kind==='sign_outcome'?fill(t('jimport.auto.signOutcome'),{value:a.reason??''}):a.kind==='sign_prices'?t('jimport.auto.signPrices'):t(`jimport.auto.dir.${a.reason??'up_profit'}` as MessageKey);
 void number;
 return <details className="review-auto" open={total<=5}>
  <summary><Sparkles size={15}/><strong>{fill(t('jimport.auto.title'),{count:total})}</strong><small className="muted">{t('jimport.auto.subtitle')}</small><ChevronDown size={15} className="chevron"/></summary>
  <ul className="review-auto-list">
   {[...aliases.values()].map(({fix,count})=><li key={fix.key}><code>{fix.original}</code><span aria-hidden="true">→</span><strong>{fix.value}</strong>
    <small className="muted">{field(fix)} · {why(fix)} · {count===1?t('jimport.rowsCount1'):fill(t('jimport.rowsCount'),{count})}</small>
    <Button variant="ghost" disabled={busy} onClick={()=>onUndo(fix.key)}><RotateCcw size={13}/>{t('jimport.auto.undo')}</Button></li>)}
   {each.map(({line,fix})=><li key={`${fix.key}-${line}`}><span className="review-auto-row">{fill(t('jimport.auto.row'),{row:line})}</span><code>{fix.field==='netPnl'?fix.original:fix.original||'—'}</code><span aria-hidden="true">→</span><strong>{value(fix,fix.value)}</strong>
    <small className="muted">{field(fix)} · {why(fix)}</small>
    <Button variant="ghost" disabled={busy} onClick={()=>onUndo(fix.key)}><RotateCcw size={13}/>{t('jimport.auto.undo')}</Button></li>)}
  </ul>
  {undone.length>0&&<p className="muted small review-auto-undone">{fill(t('jimport.auto.undone'),{count:undone.length})} {undone.slice(0,8).map(k=><button type="button" key={k} className="text-link" disabled={busy} onClick={()=>onRedo(k)}>{t('jimport.auto.redo')} {k.startsWith('alias:')?k.slice(6):''}</button>)}</p>}
 </details>;
}

const capitalize=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1);
const MONTHS_ES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const MONTHS_EN=['January','February','March','April','May','June','July','August','September','October','November','December'];

/** One row of "Filas con problemas": what's wrong, why, a one-click suggestion when there is a reliable one, and a manual correction. */
function ProblemLine({row:r,busy,number,money,onFix,onPickForRow}:{row:ProblemRow;busy:boolean;number:(n:number|null|undefined,o?:string)=>string;money:(n:number|null|undefined,signed?:boolean)=>string;onFix:(fix:Fix,applyToSame:boolean)=>void;onPickForRow:()=>void}){
 const {t,language}=useLanguage(),[same,setSame]=useState(false),[values,setValues]=useState<Record<string,string>>({});
 const main=r.problems[0];
 const set=(k:string,v:string)=>setValues(x=>({...x,[k]:v}));
 const apply=(fix:Fix=values)=>{if(Object.keys(fix).length)onFix(fix,same);};
 // "Keep the file's value" adds to what the trader already kept on this row.
 const keep=(what:'pnl'|'sign')=>{const list=new Set((r.fix?.keep??'').split(',').filter(Boolean));list.add(what);apply({keep:[...list].join(',')});};
 const field=main?.field,suggested=main?.suggestion,detail=main?.detail??{};
 const month=(m:number)=>(language==='es'?MONTHS_ES:MONTHS_EN)[m-1]??String(m);
 const numberInput=(key:string)=><input type="number" step="any" inputMode="decimal" aria-label={t('jimport.th.fix')} value={values[key]??''} onChange={e=>set(key,e.target.value)}/>;
 const manual=(key:string)=><div className="review-fix-inputs">{numberInput(key)}<Button variant="secondary" disabled={busy||values[key]===undefined||values[key]===''} onClick={()=>apply({[key]:values[key]})}>{t('jimport.fix.apply')}</Button></div>;
 let editor:React.ReactNode=null,explain='';
 if(!main){editor=r.error?<span className="muted small">{r.error}</span>:null;}
 else if(main.issue==='stop_wrong_side'){explain=t('jimport.explain.stop_wrong_side');
  editor=<div className="review-fix-buttons">{suggested&&<Button variant="secondary" disabled={busy} onClick={()=>apply({target:suggested,stop:''})}>{t('jimport.fix.useAsTarget')}</Button>}<Button variant="secondary" disabled={busy} onClick={()=>apply({stop:''})}>{t('jimport.fix.removeStop')}</Button></div>;}
 else if(main.issue==='close_before_open'||field==='closeTime'){explain=main.issue==='close_before_open'?t('jimport.explain.close_before_open'):'';editor=<Button variant="secondary" disabled={busy} onClick={()=>apply({closeTime:''})}>{t('jimport.fix.removeClose')}</Button>;}
 else if(main.issue==='pnl_mismatch'){explain=fill(t('jimport.explain.pnl_mismatch'),{value:money(Number(suggested))});
  editor=<div className="review-fix-buttons"><Button disabled={busy} onClick={()=>apply({netPnl:suggested??''})}>{fill(t('jimport.fix.useCalculated'),{value:money(Number(suggested))})}</Button>
   <Button variant="secondary" disabled={busy} onClick={()=>keep('pnl')}>{fill(t('jimport.fix.keepFileValue'),{value:main.original??''})}</Button></div>;}
 else if(main.issue==='result_conflict'){explain=t('jimport.explain.result_conflict');
  editor=<div className="review-fix-buttons">{suggested&&<Button disabled={busy} onClick={()=>apply({netPnl:suggested})}>{fill(t('jimport.fix.useValue'),{value:money(Number(suggested))})}</Button>}
   <Button variant="secondary" disabled={busy} onClick={()=>keep('sign')}>{t('jimport.fix.keepFileSign')}</Button></div>;}
 else if(main.issue==='bad_date'&&field==='openTime'){
  explain=detail.reason==='day_out_of_month'?capitalize(fill(t('jimport.explain.dayOutOfMonth'),{month:month(Number(detail.month)),day:detail.day})):detail.reason==='no_month'?t('jimport.explain.noMonth'):t('jimport.explain.badDate');
  const time=/(\d{1,2}:\d{2})/.exec(main.original??'')?.[1]?.padStart(5,'0');
  editor=<div className="review-fix-inputs">{suggested&&<Button disabled={busy} onClick={()=>apply({date:suggested,...(time?{time}:{})})}>{fill(t('jimport.fix.useNeighborDate'),{date:new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${suggested}T12:00:00Z`))})}</Button>}
   <input type="date" aria-label={t('jimport.th.date')} value={values.date??''} onChange={e=>set('date',e.target.value)}/><input type="time" aria-label={t('jimport.fix.time')} value={values.time??time??''} onChange={e=>set('time',e.target.value)}/>
   <Button variant="secondary" disabled={busy||!values.date} onClick={()=>apply({date:values.date,...((values.time??time)?{time:values.time??time!}:{})})}>{t('jimport.fix.apply')}</Button></div>;}
 else if(field==='openTime'){editor=<div className="review-fix-inputs"><input type="date" aria-label={t('jimport.th.date')} value={values.date??''} onChange={e=>set('date',e.target.value)}/><input type="time" aria-label={t('jimport.fix.time')} value={values.time??''} onChange={e=>set('time',e.target.value)}/><Button variant="secondary" disabled={busy||!values.date} onClick={()=>apply()}>{t('jimport.fix.apply')}</Button></div>;}
 else if(main.issue==='missing_instrument'||main.issue==='unknown_instrument'){
  const symbol=String(detail.symbol??'');
  if(suggested&&symbol)explain=fill(t('jimport.explain.instrumentByPrice'),{symbol,entry:number(Number(detail.entry),Number(detail.entry).toFixed(2))});
  editor=<div className="review-fix-buttons">{suggested&&symbol&&<Button disabled={busy} onClick={()=>apply({symbol})}>{fill(t('jimport.fix.useInstrument'),{symbol})}</Button>}<Button variant="secondary" disabled={busy} onClick={onPickForRow}>{t('jimport.fix.pickInstrument')}</Button></div>;}
 else if(field==='direction')editor=<select aria-label={t('jimport.th.side')} value="" disabled={busy} onChange={e=>apply({direction:e.target.value})}><option value="" disabled>{t('jimport.th.side')}</option><option value="long">{t('jimport.card.long')}</option><option value="short">{t('jimport.card.short')}</option></select>;
 else if(main.issue==='bad_size'){explain=t('jimport.explain.badSize');
  editor=<div className="review-fix-inputs">{suggested&&<Button disabled={busy} onClick={()=>apply({size:suggested})}>{fill(t('jimport.fix.useSize'),{size:number(Number(suggested))})}</Button>}{numberInput('size')}<Button variant="secondary" disabled={busy||!values.size} onClick={()=>apply({size:values.size})}>{t('jimport.fix.apply')}</Button></div>;}
 else if(field&&['netPnl','grossPnl','outcome'].includes(field)){
  if(main.issue==='bad_number')explain=fill(t('jimport.explain.notNumber'),{value:main.original??''});
  editor=<div className="review-fix-inputs">{suggested&&<Button disabled={busy} onClick={()=>apply({netPnl:suggested})}>{fill(t('jimport.fix.useFromPrices'),{value:money(Number(suggested))})}</Button>}{numberInput('netPnl')}<Button variant="secondary" disabled={busy||!values.netPnl} onClick={()=>apply({netPnl:values.netPnl})}>{t('jimport.fix.apply')}</Button></div>;}
 else if(field&&['size','stop','target','entry','exit','commission'].includes(field))editor=manual(field);
 const canApplySame=main&&main.original!==undefined&&!['pnl_mismatch','stop_wrong_side','close_before_open','result_conflict','bad_size'].includes(main.issue);
 return <tr className={`state-${r.state}`}>
  <td className="num">{r.line}</td>
  <td><span className={`import-pill ${r.state==='warning'?'check':'needs'}`}>{t(`jimport.state.${r.state}` as MessageKey)}</span> {r.problems.map(x=>t(`jimport.problem.${x.issue}` as MessageKey)).join(' · ')||(r.error??'')}{explain&&<small className="muted review-explain">{explain}</small>}</td>
  <td>{main?.original!==undefined?<code>{main.original||'—'}</code>:<span className="muted">—</span>}</td>
  <td>{editor}{canApplySame&&<label className="review-same"><input type="checkbox" checked={same} onChange={e=>setSame(e.target.checked)}/>{t('jimport.fix.applySame')}</label>}</td>
  <td><Button variant="ghost" disabled={busy} onClick={()=>onFix({skip:true},false)}>{t('jimport.fix.skipRow')}</Button></td>
 </tr>;
}

/**
 * Rows that match a trade already in the destination account (or an earlier row of this file):
 * which trade, and "Importar de todos modos" as an explicit choice for that row only.
 */
function Duplicates({rows,busy,money,onFix}:{rows:ProblemRow[];busy:boolean;money:(n:number|null|undefined,signed?:boolean)=>string;onFix:(row:number,fix:Fix,applyToSame:boolean)=>void}){
 const {t,language}=useLanguage();
 if(!rows.length)return null;
 const day=(d:string|null)=>d?new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`)):'—';
 const keep=(r:ProblemRow,on:boolean)=>{const list=new Set((r.fix?.keep??'').split(',').filter(Boolean));if(on)list.add('duplicate');else list.delete('duplicate');onFix(r.row,{keep:[...list].join(',')},false);};
 return <section className="review-duplicates">
  <h3>{fill(t('jimport.dup.title'),{count:rows.length})}</h3>
  <ul>{rows.map(r=>{const m=r.duplicateOf,approved=r.issues.includes('duplicate_approved');
   const what=!m?t('jimport.dup.unknown'):'row' in m?fill(t('jimport.dup.inFile'),{row:m.row}):fill(t('jimport.dup.inAccount'),{account:m.accountName,match:[day(m.date),m.time,m.symbol,m.pnl===null?null:money(m.pnl)].filter(Boolean).join(' · ')});
   return <li key={r.row} className={approved?'approved':''}><span className="review-auto-row">{fill(t('jimport.auto.row'),{row:r.line})}</span><span>{what}</span>
    {approved?<><strong className="positive">{t('jimport.dup.approved')}</strong><Button variant="ghost" disabled={busy} onClick={()=>keep(r,false)}>{t('jimport.dup.undoApprove')}</Button></>
     :<Button variant="secondary" disabled={busy} onClick={()=>keep(r,true)}>{t('jimport.dup.importAnyway')}</Button>}</li>;})}</ul>
 </section>;
}
