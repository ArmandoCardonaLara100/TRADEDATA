'use client';
import {useState} from 'react';
import {useTemplateText} from './use-template-text';
import {Check,ImagePlus,LoaderCircle,X} from 'lucide-react';
import {InstrumentLabel} from '@/components/instrument-icon';
import {api,message} from '@/lib/client';
import {MAX_EVIDENCE_BYTES} from '@/lib/evidence';
import {signedMoney} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import type {AnswerValue,Answers,Block} from '@/lib/session-templates';
import type {Market,SessionInstrument,Trade} from '@/types/trading';
import {fill} from '@/features/workspace/account-scope';
import {SessionInstrumentsEditor} from './session-instruments';

export type StateValue={rest:number|null;focus:number|null;emotional:number|null};
/** Answers of built-in blocks, which live in session columns. */
export interface Columns{markets?:Market[];state?:StateValue;instruments?:SessionInstrument[];notes?:string;scenarios?:string;screenshot?:File|null;hasScreenshot?:boolean;
 followed_plan?:'yes'|'partially'|'no'|null;execution?:number|null;went_well?:string;to_improve?:string;lesson?:string}
export interface AutoData{performance?:{trades:number;wins:number;losses:number;netUsd:number;totalR:number|null;open:number}|null;violations?:{rule:string;detail:string}[];trades?:Trade[];currency?:string;
 startedAt?:string;endedAt?:string|null}
type Mode='fill'|'read'|'preview';
const MARKETS:Market[]=['asia','london','new_york'];

/** Groups blocks under their section headings. */
function sections(blocks:Block[]){const out:{section:Block|null;items:Block[]}[]=[];for(const b of blocks){if(b.kind==='section')out.push({section:b,items:[]});else{if(!out.length)out.push({section:null,items:[]});out.at(-1)!.items.push(b);}}return out;}

export function BlockForm({blocks,answers,columns,mode,onAnswer,onColumn,auto,biasInstruments,screenshotSrc}:{blocks:Block[];answers:Answers;columns:Columns;mode:Mode;
 onAnswer?:(id:string,v:AnswerValue)=>void;onColumn?:<K extends keyof Columns>(k:K,v:Columns[K])=>void;auto?:AutoData;biasInstruments?:SessionInstrument[];screenshotSrc?:string}){
 const groups=sections(blocks),tx=useTemplateText();
 return <div className={`block-form ${mode}`}>{groups.map((g,i)=><section key={g.section?.id??`s${i}`} className={g.section?'block-section':'block-section bare'}>
  {g.section&&<h3>{tx(g.section.label)}</h3>}
  {g.items.map(b=><BlockView key={b.id} block={b} value={answers[b.id]??null} columns={columns} mode={mode} onAnswer={v=>onAnswer?.(b.id,v)} onColumn={onColumn} auto={auto} biasInstruments={biasInstruments} screenshotSrc={screenshotSrc}/>)}
 </section>)}</div>;
}

function Label({block}:{block:Block}){const tx=useTemplateText(),{t}=useLanguage();return <div className="block-label"><span>{tx(block.label)}{block.required&&<b aria-label={t('templates.required')}> *</b>}</span>{block.help&&<small>{tx(block.help)}</small>}</div>;}

function BlockView({block,value,columns,mode,onAnswer,onColumn,auto,biasInstruments,screenshotSrc}:{block:Block;value:AnswerValue;columns:Columns;mode:Mode;onAnswer:(v:AnswerValue)=>void;
 onColumn?:<K extends keyof Columns>(k:K,v:Columns[K])=>void;auto?:AutoData;biasInstruments?:SessionInstrument[];screenshotSrc?:string}){
 const {t}=useLanguage(),tx=useTemplateText(),read=mode==='read',dis=mode==='preview';
 const col=<K extends keyof Columns>(k:K,v:Columns[K])=>onColumn?.(k,v);
 const choice=(options:readonly string[],selected:string[],toggle:(o:string)=>void,labels?:(o:string)=>string)=><div className="choice-row">{options.map(o=><button type="button" key={o} disabled={dis} aria-pressed={selected.includes(o)} className={`choice ${selected.includes(o)?'selected':''}`} onClick={()=>!read&&toggle(o)}>{labels?labels(o):o}</button>)}</div>;
 const scale=(v:number|null|undefined,set:(n:number)=>void,label:string)=><div className="state-scale" role="radiogroup" aria-label={label}>{[1,2,3,4,5].map(n=><button type="button" key={n} role="radio" disabled={dis} aria-checked={v===n} aria-label={fill(t('session.scale'),{label,value:n})} className={(v??0)>=n?'on':''} onClick={()=>!read&&set(n)}>{n}</button>)}</div>;
 const text=(v:string|undefined,set:(s:string)=>void,long=true,max=5000)=>read?<p className="block-answer">{v||'—'}</p>:long?<textarea rows={3} maxLength={max} disabled={dis} value={v||''} onChange={e=>set(e.target.value)}/>:<input maxLength={max} disabled={dis} value={v||''} onChange={e=>set(e.target.value)}/>;
 const wrap=(body:React.ReactNode,cls='')=><div className={`block ${cls}`}><Label block={block}/>{body}</div>;
 switch(block.kind){
  case 'markets':{const v=columns.markets||[];return wrap(read?<p className="block-answer">{v.map(m=>t(`session.market.${m}` as MessageKey)).join(' · ')||'—'}</p>:choice(MARKETS,v,m=>col('markets',v.includes(m as Market)?v.filter(x=>x!==m):[...v,m as Market]),m=>t(`session.market.${m}` as MessageKey)));}
  case 'state':{const st=columns.state||{rest:null,focus:null,emotional:null};return wrap(<div className="state-grid">{(['rest','focus','emotional'] as const).map(k=><div className="state-card" key={k}><div><span>{t(`session.${k}` as MessageKey)}</span><strong>{st[k]??'–'}/5</strong></div>{!read&&scale(st[k],n=>col('state',{...st,[k]:n}),t(`session.${k}` as MessageKey))}</div>)}</div>);}
  case 'instruments':{const v=columns.instruments||[];return read?wrap(v.length?<ul className="premarket-instruments">{v.map(i=><li key={i.symbol}><InstrumentLabel instrumentId={i.instrumentId} symbol={i.symbol} size={22}/><span className={`bias-chip ${i.bias}`}>{t(`session.bias.${i.bias}` as MessageKey)}</span>{i.levels&&<small>{i.levels}</small>}</li>)}</ul>:<p className="block-answer">—</p>)
   :dis?wrap(<div className="block-placeholder">+ {t('session.addInstrument')}</div>):<div className="block"><SessionInstrumentsEditor value={v} onChange={next=>col('instruments',next)} legend={tx(block.label)+(block.required?' *':'')}/></div>;}
  case 'notes':return wrap(text(columns.notes,v=>col('notes',v)));
  case 'scenarios':return wrap(text(columns.scenarios,v=>col('scenarios',v),true,3000));
  case 'screenshot':return wrap(read?(columns.hasScreenshot&&screenshotSrc?<img className="premarket-image" src={screenshotSrc} alt={tx(block.label)} loading="lazy"/>:<p className="block-answer">—</p>)
   :<label className={`premarket-upload ${columns.screenshot?'chosen':''}`}><ImagePlus size={18}/><span>{columns.screenshot?t('session.screenshotChosen'):t('session.screenshot')}</span>{columns.screenshot&&<small>{columns.screenshot.name}</small>}
    <input type="file" disabled={dis} accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{const file=e.target.files?.[0];if(file&&file.size<=MAX_EVIDENCE_BYTES)col('screenshot',file);e.target.value='';}}/></label>);
  case 'followed_plan':{const v=columns.followed_plan??null;return wrap(read?<p className="block-answer">{v?t(`session.followed.${v}` as MessageKey):'—'}</p>:choice(['yes','partially','no'],v?[v]:[],o=>col('followed_plan',o as 'yes'),o=>t(`session.followed.${o}` as MessageKey)));}
  case 'execution':return wrap(read?<p className="block-answer">{columns.execution?`${columns.execution}/5`:'—'}</p>:scale(columns.execution,n=>col('execution',n),tx(block.label)));
  case 'went_well':return wrap(text(columns.went_well,v=>col('went_well',v),true,3000));
  case 'to_improve':return wrap(text(columns.to_improve,v=>col('to_improve',v),true,3000));
  case 'lesson':return wrap(<>{text(columns.lesson,v=>col('lesson',v),true,1000)}{!read&&<small className="block-hint">{t('templates.lessonHint')}</small>}</>,'lesson-block');
  case 'summary':return wrap(<SessionSummaryCard auto={auto} preview={dis}/>,'auto');
  case 'rules_broken':{const list=auto?.violations;return wrap(dis||!list?<div className="block-placeholder">{t('templates.autoFilled')}</div>:list.length?<ul className="rules-broken">{list.map((v,i)=><li key={i}>{fill(t(`session.ruleWarning.${v.rule}` as MessageKey),{value:v.detail})}</li>)}</ul>:<p className="block-answer ok"><Check size={14}/>{t('templates.noRulesBroken')}</p>,'auto');}
  case 'bias_review':{const list=biasInstruments||[],v=(value&&typeof value==='object'&&!Array.isArray(value)?value:{}) as Record<string,string>;
   return wrap(!list.length?<p className="block-answer muted">{dis?t('templates.autoFilled'):t('templates.noBias')}</p>:<div className="bias-review">{list.map(i=><div key={i.symbol} className="bias-review-row"><InstrumentLabel instrumentId={i.instrumentId} symbol={i.symbol} size={22}/><span className={`bias-chip ${i.bias}`}>{t(`session.bias.${i.bias}` as MessageKey)}</span>
    <div className="choice-row">{(['yes','no','not_traded'] as const).map(o=><button type="button" key={o} disabled={dis} aria-pressed={v[i.symbol]===o} className={`choice ${v[i.symbol]===o?'selected':''}`} onClick={()=>!read&&onAnswer({...v,[i.symbol]:o})}>{t(`templates.bias.${o}` as MessageKey)}</button>)}</div></div>)}</div>);}
  case 'field':return wrap(<FieldInput block={block} value={value} mode={mode} onChange={onAnswer}/>);
  default:return null;
 }
}

function FieldInput({block,value,mode,onChange}:{block:Block;value:AnswerValue;mode:Mode;onChange:(v:AnswerValue)=>void}){
 const {t}=useLanguage(),tx=useTemplateText(),read=mode==='read',dis=mode==='preview',[busy,setBusy]=useState(false),[error,setError]=useState('');
 const str=typeof value==='string'?value:typeof value==='number'?String(value):'';
 const list=Array.isArray(value)?(value as string[]):[];
 const toggle=(o:string,single=false)=>onChange(single?(str===o?null:o):list.includes(o)?list.filter(x=>x!==o):[...list,o]);
 const opts=block.options||[];
 if(read){
  if(block.type==='image')return str?<img className="premarket-image" src={`/api/session-files?path=${encodeURIComponent(str)}`} alt={tx(block.label)} loading="lazy"/>:<p className="block-answer">—</p>;
  if(block.type==='link')return str?<a className="text-link" href={str} target="_blank" rel="noopener noreferrer">{str}</a>:<p className="block-answer">—</p>;
  if(block.type==='instruments'){const v=Array.isArray(value)?value as {symbol:string;instrumentId:string;bias:string}[]:[];return v.length?<div className="bias-chips">{v.map(i=><InstrumentLabel key={i.symbol} instrumentId={i.instrumentId} symbol={i.symbol} size={20}/>)}</div>:<p className="block-answer">—</p>;}
  const shown=block.type==='yes_no'?(value===true?t('templates.yes'):value===false?t('templates.no'):''):block.type==='rating'?(str?`${str}/5`:''):Array.isArray(value)?list.map(tx).join(' · '):block.type==='select'?tx(str):str;
  return <p className="block-answer">{shown||'—'}</p>;
 }
 switch(block.type){
  case 'short_text':return <input maxLength={300} disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'long_text':return <textarea rows={3} maxLength={5000} disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'number':return <input type="number" inputMode="decimal" step="any" disabled={dis} value={str} onChange={e=>onChange(e.target.value===''?null:Number(e.target.value))}/>;
  case 'datetime':return <input type="datetime-local" disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'link':return <input type="url" maxLength={2000} placeholder="https://" disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'select':return <div className="choice-row">{opts.map(o=><button type="button" key={o} disabled={dis} aria-pressed={str===o} className={`choice ${str===o?'selected':''}`} onClick={()=>toggle(o,true)}>{tx(o)}</button>)}</div>;
  case 'multi':return <div className="choice-row">{opts.map(o=><button type="button" key={o} disabled={dis} aria-pressed={list.includes(o)} className={`choice ${list.includes(o)?'selected':''}`} onClick={()=>toggle(o)}>{tx(o)}</button>)}</div>;
  case 'checklist':return <div className="checklist">{opts.map(o=><label key={o}><input type="checkbox" disabled={dis} checked={list.includes(o)} onChange={()=>toggle(o)}/>{tx(o)}</label>)}</div>;
  case 'rating':return <div className="state-scale" role="radiogroup" aria-label={tx(block.label)}>{[1,2,3,4,5].map(n=><button type="button" key={n} role="radio" disabled={dis} aria-checked={str===String(n)} aria-label={fill(t('session.scale'),{label:tx(block.label),value:n})} className={Number(str)>=n?'on':''} onClick={()=>onChange(n)}>{n}</button>)}</div>;
  case 'yes_no':return <div className="choice-row">{([true,false] as const).map(o=><button type="button" key={String(o)} disabled={dis} aria-pressed={value===o} className={`choice ${value===o?'selected':''}`} onClick={()=>onChange(value===o?null:o)}>{t(o?'templates.yes':'templates.no')}</button>)}</div>;
  case 'instruments':{const v=Array.isArray(value)?value as {instrumentId:string;symbol:string;bias:string;levels:string}[]:[];
   return dis?<div className="block-placeholder">+ {t('session.addInstrument')}</div>:<SessionInstrumentsEditor bare value={v.map(i=>({...i,bias:(i.bias as SessionInstrument['bias'])||'neutral'}))} onChange={next=>onChange(next.map(i=>({instrumentId:i.instrumentId||'',symbol:i.symbol,bias:i.bias,levels:i.levels})))}/>;}
  case 'image':return <div className="image-answer">{str&&<img className="premarket-image" src={`/api/session-files?path=${encodeURIComponent(str)}`} alt={tx(block.label)}/>}
   <label className="premarket-upload">{busy?<LoaderCircle size={18} className="spin"/>:<ImagePlus size={18}/>}<span>{t(str?'journal.replaceImage':'journal.chooseImage')}</span>
    <input type="file" disabled={dis||busy} accept="image/png,image/jpeg,image/webp,image/gif" onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;if(file.size>MAX_EVIDENCE_BYTES){setError(t('journal.evidenceSizeError'));return;}
     setBusy(true);setError('');try{const form=new FormData();form.set('image',file);const r=await api<{path:string}>('/api/session-files',{method:'POST',body:form});onChange(r.path);}catch(err){setError(message(err));}finally{setBusy(false);}}}/></label>
   {str&&<button type="button" className="icon-button" aria-label={t('journal.removeImage')} onClick={()=>onChange(null)}><X size={15}/></button>}
   {error&&<p className="evidence-slot-error" role="alert">{error}</p>}</div>;
  default:return null;
 }
}

/** Filled from the journal: time, trades, result and rules. */
export function SessionSummaryCard({auto,preview}:{auto?:AutoData;preview?:boolean}){
 const {t}=useLanguage(),p=auto?.performance;
 if(preview||!p)return <div className="block-placeholder">{t('templates.autoFilled')}</div>;
 const time=(iso?:string|null)=>iso?new Date(iso).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):'—';
 return <div className="session-summary-card">
  <div><span>{t('templates.schedule')}</span><strong>{time(auto?.startedAt)} – {time(auto?.endedAt)}</strong></div>
  <div><span>{t('friendView.trades')}</span><strong>{p.trades}</strong><small>{fill(t('templates.winsLosses'),{wins:p.wins,losses:p.losses})}</small></div>
  <div><span>{t('journal.result')}</span><strong className={(p.totalR??p.netUsd)>=0?'positive':'negative'}>{p.totalR===null?'—':`${p.totalR>0?'+':''}${p.totalR.toFixed(2)}R`}</strong><small>{signedMoney(p.netUsd,auto?.currency||'USD')}</small></div>
  <div><span>{t('templates.rules')}</span><strong className={auto?.violations?.length?'warning-text':''}>{auto?.violations?.length?fill(t('templates.broken'),{count:auto.violations.length}):t('templates.allKept')}</strong></div>
 </div>;
}
