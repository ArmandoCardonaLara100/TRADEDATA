'use client';
import {useState} from 'react';
import {useTemplateText} from './use-template-text';
import {Check,ImagePlus,Link2,LoaderCircle,X} from 'lucide-react';
import {InstrumentLabel} from '@/components/instrument-icon';
import {message} from '@/lib/client';
import {MAX_EVIDENCE_BYTES} from '@/lib/evidence';
import {signedMoney,formatR,formatLocale} from '@/lib/format';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import type {AnswerValue,Answers,Block,InstrumentAnswer,PlanItem} from '@/lib/session-templates';
import {RULE_BOUNDS,ruleOption,ruleParts,ruleText} from '@/lib/session-plan';
import {SESSION_IMAGE_ACCEPT,sessionImageSrc} from '@/lib/session-images';
import type {DraftInstrument,Market,SessionInstrument,Trade} from '@/types/trading';
import {fill} from '@/features/workspace/account-scope';
import {InstrumentsReadView,SessionInstrumentsEditor} from './session-instruments';
import {imageProblem,uploadSessionImage} from './upload-image';

export type StateValue={rest:number|null;focus:number|null;emotional:number|null};
/** Answers of built-in blocks, which live in session columns. */
export interface Columns{markets?:Market[];state?:StateValue;instruments?:DraftInstrument[];notes?:string;scenarios?:string;screenshot?:File|null;hasScreenshot?:boolean;
 followed_plan?:'yes'|'partially'|'no'|null;execution?:number|null;went_well?:string;to_improve?:string;lesson?:string}
export interface AutoData{confirm?:string[];performance?:{trades:number;wins:number;losses:number;netUsd:number;totalR:number|null;open:number}|null;violations?:{rule:string;detail:string}[];trades?:Trade[];currency?:string;
 startedAt?:string;endedAt?:string|null}
type Mode='fill'|'read'|'preview';
const MARKETS:Market[]=['asia','london','new_york'];

/** Groups blocks under their section headings. */
function sections(blocks:Block[]){const out:{section:Block|null;items:Block[]}[]=[];for(const b of blocks){if(b.kind==='section')out.push({section:b,items:[]});else{if(!out.length)out.push({section:null,items:[]});out.at(-1)!.items.push(b);}}return out;}

/** `previewOnly`: a real form that never uploads (format preview). */
export function BlockForm({blocks,answers,columns,mode,onAnswer,onColumn,auto,biasInstruments,screenshotSrc,previewOnly=false,accountNames={}}:{blocks:Block[];answers:Answers;columns:Columns;mode:Mode;previewOnly?:boolean;
 onAnswer?:(id:string,v:AnswerValue)=>void;onColumn?:<K extends keyof Columns>(k:K,v:Columns[K])=>void;auto?:AutoData;biasInstruments?:SessionInstrument[];screenshotSrc?:string;accountNames?:Record<string,string>}){
 const groups=sections(blocks),tx=useTemplateText();
 return <div className={`block-form ${mode}`}>{groups.map((g,i)=><section key={g.section?.id??`s${i}`} className={g.section?'block-section':'block-section bare'}>
  {g.section&&<h3 className="block-section-title"><span>{tx(g.section.label)}</span></h3>}
  {g.items.map(b=><BlockView key={b.id} block={b} value={answers[b.id]??null} columns={columns} mode={mode} onAnswer={v=>onAnswer?.(b.id,v)} onColumn={onColumn} auto={auto} biasInstruments={biasInstruments} screenshotSrc={screenshotSrc} previewOnly={previewOnly} accountNames={accountNames}/>)}
 </section>)}</div>;
}

function Label({block}:{block:Block}){const tx=useTemplateText(),{t}=useLanguage();return <div className="block-label"><span>{tx(block.label)}{block.required&&<b aria-label={t('templates.required')}> *</b>}</span>{block.help&&<small>{tx(block.help)}</small>}</div>;}

function BlockView({block,value,columns,mode,onAnswer,onColumn,auto,biasInstruments,screenshotSrc,previewOnly,accountNames}:{block:Block;value:AnswerValue;columns:Columns;mode:Mode;onAnswer:(v:AnswerValue)=>void;previewOnly:boolean;
 onColumn?:<K extends keyof Columns>(k:K,v:Columns[K])=>void;auto?:AutoData;biasInstruments?:SessionInstrument[];screenshotSrc?:string;accountNames:Record<string,string>}){
 const {t}=useLanguage(),tx=useTemplateText(),read=mode==='read',dis=mode==='preview';
 const col=<K extends keyof Columns>(k:K,v:Columns[K])=>onColumn?.(k,v);
 const choice=(options:readonly string[],selected:string[],toggle:(o:string)=>void,labels?:(o:string)=>string)=><div className="choice-row">{options.map(o=><button type="button" key={o} disabled={dis} aria-pressed={selected.includes(o)} className={`choice ${selected.includes(o)?'selected':''}`} onClick={()=>!read&&toggle(o)}>{labels?labels(o):o}</button>)}</div>;
 const scale=(v:number|null|undefined,set:(n:number)=>void,label:string)=><div className="state-scale" role="radiogroup" aria-label={label}>{[1,2,3,4,5].map(n=><button type="button" key={n} role="radio" disabled={dis} aria-checked={v===n} aria-label={fill(t('session.scale'),{label,value:n})} className={(v??0)>=n?'on':''} onClick={()=>!read&&set(n)}>{n}</button>)}</div>;
 const text=(v:string|undefined,set:(s:string)=>void,long=true,max=5000)=>read?<p className="block-answer">{v||'—'}</p>:long?<textarea rows={3} maxLength={max} disabled={dis} value={v||''} onChange={e=>set(e.target.value)}/>:<input maxLength={max} disabled={dis} value={v||''} onChange={e=>set(e.target.value)}/>;
 const wrap=(body:React.ReactNode,cls='')=><div className={`block ${cls}`}><Label block={block}/>{body}</div>;
 switch(block.kind){
  case 'markets':{const v=columns.markets||[];return wrap(read?<p className="block-answer">{v.map(m=>t(`session.market.${m}` as MessageKey)).join(' · ')||'—'}</p>:choice(MARKETS,v,m=>col('markets',v.includes(m as Market)?v.filter(x=>x!==m):[...v,m as Market]),m=>t(`session.market.${m}` as MessageKey)));}
  case 'state':{const st=columns.state||{rest:null,focus:null,emotional:null};return wrap(<div className="state-grid">{(['rest','focus','emotional'] as const).map(k=><div className="state-card" key={k}><div><span>{t(`session.${k}` as MessageKey)}</span><strong>{st[k]??'–'}/5</strong></div>{!read&&scale(st[k],n=>col('state',{...st,[k]:n}),t(`session.${k}` as MessageKey))}</div>)}</div>);}
  case 'instruments':{const v=columns.instruments||[];return read?wrap(<InstrumentsReadView value={v}/>)
   :dis?wrap(<div className="block-placeholder">+ {t('session.addInstrument')}</div>):<div className="block"><SessionInstrumentsEditor value={v} onChange={next=>col('instruments',next)} legend={tx(block.label)} help={block.help?tx(block.help):undefined} required={block.required} preview={previewOnly}/></div>;}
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
  case 'rules_broken':{const list=auto?.violations,confirm=auto?.confirm||[],v=(value&&typeof value==='object'&&!Array.isArray(value)?value:{}) as Record<string,string>;
   // Rules the journal can't check are asked; the answers are kept with the block.
   const asked=confirm.length>0&&<div className="rules-confirm">{confirm.map((text,i)=><div key={i} className="rules-confirm-row"><span>{fill(t('templates.respected'),{rule:text})}</span>
    {read?<strong>{v[`r${i}`]==='yes'?t('templates.yes'):v[`r${i}`]==='no'?t('templates.no'):'—'}</strong>:<div className="choice-row">{(['yes','no'] as const).map(o=><button type="button" key={o} disabled={dis} aria-pressed={v[`r${i}`]===o} className={`choice ${v[`r${i}`]===o?'selected':''}`} onClick={()=>onAnswer({...v,[`r${i}`]:o})}>{t(o==='yes'?'templates.yes':'templates.no')}</button>)}</div>}</div>)}</div>;
   return wrap(dis||!list?<div className="block-placeholder">{t('templates.autoFilled')}</div>:<>{list.length?<ul className="rules-broken">{list.map((x,i)=><li key={i}>{fill(t(`session.ruleWarning.${x.rule}` as MessageKey),{value:x.detail})}</li>)}</ul>:<p className="block-answer ok"><Check size={14}/>{t('templates.noRulesBroken')}</p>}{asked}</>,'auto');}
  case 'bias_review':{const list=biasInstruments||[],v=(value&&typeof value==='object'&&!Array.isArray(value)?value:{}) as Record<string,string>;
   return wrap(!list.length?<p className="block-answer muted">{dis?t('templates.autoFilled'):t('templates.noBias')}</p>:<div className="bias-review">{list.map(i=><div key={i.symbol} className="bias-review-row"><InstrumentLabel instrumentId={i.instrumentId} symbol={i.symbol} size={22}/><span className={`bias-chip ${i.bias}`}>{t(`session.bias.${i.bias}` as MessageKey)}</span>
    <div className="choice-row">{(['yes','no','not_traded'] as const).map(o=><button type="button" key={o} disabled={dis} aria-pressed={v[i.symbol]===o} className={`choice ${v[i.symbol]===o?'selected':''}`} onClick={()=>!read&&onAnswer({...v,[i.symbol]:o})}>{t(`templates.bias.${o}` as MessageKey)}</button>)}</div></div>)}</div>);}
  case 'field':if(block.type==='checklist'&&isPlanItems(value))return wrap(<PlanChecklist items={value} mode={mode} onChange={onAnswer} accountNames={accountNames}/>);
   return block.type==='instruments'&&mode==='fill'?<div className="block"><FieldInput block={block} value={value} mode={mode} onChange={onAnswer} previewOnly={previewOnly}/></div>:wrap(<FieldInput block={block} value={value} mode={mode} onChange={onAnswer} previewOnly={previewOnly}/>);
  default:return null;
 }
}

function FieldInput({block,value,mode,onChange,previewOnly=false}:{block:Block;value:AnswerValue;mode:Mode;onChange:(v:AnswerValue)=>void;previewOnly?:boolean}){
 const {t}=useLanguage(),tx=useTemplateText(),read=mode==='read',dis=mode==='preview',[busy,setBusy]=useState(false),[error,setError]=useState(''),[local,setLocal]=useState('');
 // Image answers go straight to storage; in a preview they stay in the browser.
 async function takeImage(file:File|undefined){
  if(!file)return;const problem=imageProblem(file);if(problem){setError(t(problem==='type'?'builder.inst.photoType':'builder.inst.photoSize'));return;}
  setError('');if(previewOnly){setLocal(URL.createObjectURL(file));return;}
  setBusy(true);try{onChange(await uploadSessionImage(file));}catch(err){setError(message(err));}finally{setBusy(false);}
 }
 const str=typeof value==='string'?value:typeof value==='number'?String(value):'';
 const list=Array.isArray(value)?(value as string[]):[];
 const toggle=(o:string,single=false)=>onChange(single?(str===o?null:o):list.includes(o)?list.filter(x=>x!==o):[...list,o]);
 const opts=block.options||[];
 if(read){
  if(block.type==='image'||(block.type==='media'&&str&&!str.startsWith('https://')))return str?<img className="premarket-image" src={sessionImageSrc(str)} alt={tx(block.label)} loading="lazy"/>:<p className="block-answer">—</p>;
  if(block.type==='media')return str?<a className="text-link" href={str} target="_blank" rel="noopener noreferrer">{str}</a>:<p className="block-answer">—</p>;
  if(block.type==='markets')return <p className="block-answer">{list.map(m=>t(`session.market.${m}` as MessageKey)).join(' · ')||'—'}</p>;
  if(block.type==='link')return str?<a className="text-link" href={str} target="_blank" rel="noopener noreferrer">{str}</a>:<p className="block-answer">—</p>;
  if(block.type==='instruments')return <InstrumentsReadView value={Array.isArray(value)?value as InstrumentAnswer[]:[]}/>;
  const shown=block.type==='yes_no'?(value===true?t('templates.yes'):value===false?t('templates.no'):''):block.type==='rating'?(str?`${str}/5`:''):Array.isArray(value)?list.map(tx).join(' · '):block.type==='select'?tx(str):str;
  return <p className="block-answer">{shown||'—'}</p>;
 }
 switch(block.type){
  case 'short_text':return <input maxLength={300} disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'long_text':return <textarea rows={3} maxLength={5000} disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'number':return <input type="number" inputMode="decimal" step="any" disabled={dis} value={str} onChange={e=>onChange(e.target.value===''?null:Number(e.target.value))}/>;
  case 'datetime':return <input type="datetime-local" disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'time':return <input type="time" disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'link':return <input type="url" maxLength={2000} placeholder="https://" disabled={dis} value={str} onChange={e=>onChange(e.target.value)}/>;
  case 'select':return <div className="choice-row">{opts.map(o=><button type="button" key={o} disabled={dis} aria-pressed={str===o} className={`choice ${str===o?'selected':''}`} onClick={()=>toggle(o,true)}>{tx(o)}</button>)}</div>;
  case 'multi':return <div className="choice-row">{opts.map(o=><button type="button" key={o} disabled={dis} aria-pressed={list.includes(o)} className={`choice ${list.includes(o)?'selected':''}`} onClick={()=>toggle(o)}>{tx(o)}</button>)}</div>;
  case 'checklist':return <div className="checklist">{opts.map(o=><label key={o}><input type="checkbox" disabled={dis} checked={list.includes(o)} onChange={()=>toggle(o)}/>{tx(o)}</label>)}</div>;
  case 'rating':return <div className="state-scale" role="radiogroup" aria-label={tx(block.label)}>{[1,2,3,4,5].map(n=><button type="button" key={n} role="radio" disabled={dis} aria-checked={str===String(n)} aria-label={fill(t('session.scale'),{label:tx(block.label),value:n})} className={Number(str)>=n?'on':''} onClick={()=>onChange(n)}>{n}</button>)}</div>;
  case 'yes_no':return <div className="choice-row">{([true,false] as const).map(o=><button type="button" key={String(o)} disabled={dis} aria-pressed={value===o} className={`choice ${value===o?'selected':''}`} onClick={()=>onChange(value===o?null:o)}>{t(o?'templates.yes':'templates.no')}</button>)}</div>;
  case 'instruments':{const v=Array.isArray(value)?value as InstrumentAnswer[]:[];
   return dis?<div className="block-placeholder">+ {t('session.addInstrument')}</div>:<SessionInstrumentsEditor value={v.map(i=>({...i,bias:(i.bias as SessionInstrument['bias']|null)||null}))} legend={tx(block.label)} help={block.help?tx(block.help):undefined} required={block.required} preview={previewOnly}
    onChange={next=>onChange(next.map(i=>({instrumentId:i.instrumentId||'',symbol:i.symbol,bias:i.bias,levels:i.levels,note:i.note||'',imagePath:i.imagePath??null})))}/>;}
  case 'markets':return <div className="choice-row">{MARKETS.map(m=><button type="button" key={m} disabled={dis} aria-pressed={list.includes(m)} className={`choice ${list.includes(m)?'selected':''}`} onClick={()=>toggle(m)}>{t(`session.market.${m}` as MessageKey)}</button>)}</div>;
  case 'media':{const isLink=str.startsWith('https://'),shown=local||(str&&!isLink?sessionImageSrc(str):'');
   return <div className="image-answer media-answer">{shown&&<img className="premarket-image" src={shown} alt={tx(block.label)}/>}
    <label className="premarket-upload">{busy?<LoaderCircle size={18} className="spin"/>:<ImagePlus size={18}/>}<span>{t(shown?'journal.replaceImage':'builder.media.upload')}</span>
     <input type="file" disabled={dis||busy} accept={SESSION_IMAGE_ACCEPT} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void takeImage(file);}}/></label>
    {shown&&<button type="button" className="icon-button" aria-label={t('journal.removeImage')} onClick={()=>{setLocal('');onChange(null);}}><X size={15}/></button>}
    <div className="media-link"><Link2 size={14} aria-hidden="true"/><input type="url" maxLength={2000} placeholder={`${t('builder.media.or')} · https://`} aria-label={t('builder.media.or')} disabled={dis} value={isLink?str:''} onChange={e=>{setLocal('');onChange(e.target.value||null);}}/></div>
    {isLink&&!/^https:\/\/[^\s]+$/.test(str)&&<p className="evidence-slot-error">{t('builder.media.linkInvalid')}</p>}
    {error&&<p className="evidence-slot-error" role="alert">{error}</p>}</div>;}
  case 'image':{const shown=local||(str?sessionImageSrc(str):'');return <div className="image-answer">{shown&&<img className="premarket-image" src={shown} alt={tx(block.label)}/>}
   <label className="premarket-upload">{busy?<LoaderCircle size={18} className="spin"/>:<ImagePlus size={18}/>}<span>{t(shown?'journal.replaceImage':'journal.chooseImage')}</span>
    <input type="file" disabled={dis||busy} accept={SESSION_IMAGE_ACCEPT} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void takeImage(file);}}/></label>
   {shown&&<button type="button" className="icon-button" aria-label={t('journal.removeImage')} onClick={()=>{setLocal('');onChange(null);}}><X size={15}/></button>}
   {error&&<p className="evidence-slot-error" role="alert">{error}</p>}</div>;}
  default:return null;
 }
}

const isPlanItems=(v:AnswerValue):v is PlanItem[]=>Array.isArray(v)&&v.length>0&&v.every(i=>typeof i==='object'&&i!==null&&'on' in i);

/**
 * Today's rules: loaded from the plan, ticked by default. Unticking or changing
 * a value only changes this session's answer, never the saved format.
 */
function PlanChecklist({items,mode,onChange,accountNames}:{items:PlanItem[];mode:Mode;onChange:(v:AnswerValue)=>void;accountNames:Record<string,string>}){
 const {t,language}=useLanguage(),tx=useTemplateText(),lang=language==='es'?'es':'en',read=mode==='read',dis=mode==='preview';
 const name=(i:PlanItem)=>i.rule?.accountId?accountNames[i.rule.accountId]??'':'';
 const set=(k:number,next:PlanItem)=>onChange(items.map((x,n)=>n===k?next:x));
 if(read)return <ul className="plan-checklist read">{items.map((i,k)=><li key={k} className={i.on?'on':'off'}>{i.on?<Check size={13}/>:<X size={13}/>}<span>{i.rule?ruleText(i.rule,lang,name(i))||i.text:tx(i.text)}</span></li>)}</ul>;
 return <div className="plan-checklist">{items.map((i,k)=>{const r=i.rule;
  let label:React.ReactNode=tx(i.text);
  if(r&&r.key!=='allowedSetups'){const [before,after]=ruleParts(r.key,lang,name(i)),b=RULE_BOUNDS[r.key];
   label=<>{before}<input type="number" className="rule-value" aria-label={ruleText(r,lang,name(i))} disabled={dis||!i.on} min={b.min} max={b.max} step={b.step} value={Number(r.value)}
    onChange={e=>{const n=Number(e.target.value);if(Number.isFinite(n)&&n>=b.min&&n<=b.max){const rule={...r,value:n};set(k,{...i,rule,text:ruleOption(rule,lang,name(i))});}}}/>{after}</>;}
  else if(r)label=ruleText(r,lang,name(i));
  return <label key={k} className={`rule-row ${i.on?'':'off'}`}><input type="checkbox" disabled={dis} checked={i.on} onChange={e=>set(k,{...i,on:e.target.checked})}/><span>{label}</span></label>;})}
  <small className="block-hint">{t('session.planHint')}</small></div>;
}

/** Filled from the journal: time, trades, result and rules. */
export function SessionSummaryCard({auto,preview}:{auto?:AutoData;preview?:boolean}){
 const {t}=useLanguage(),p=auto?.performance;
 if(preview||!p)return <div className="block-placeholder">{t('templates.autoFilled')}</div>;
 const time=(iso?:string|null)=>iso?new Date(iso).toLocaleTimeString(formatLocale(), {hour:'2-digit',minute:'2-digit'}):'—';
 return <div className="session-summary-card">
  <div><span>{t('templates.schedule')}</span><strong>{time(auto?.startedAt)} – {time(auto?.endedAt)}</strong></div>
  <div><span>{t('friendView.trades')}</span><strong>{p.trades}</strong><small>{fill(t('templates.winsLosses'),{wins:p.wins,losses:p.losses})}</small></div>
  <div><span>{t('journal.result')}</span><strong className={(p.totalR??p.netUsd)>=0?'positive':'negative'}>{p.totalR===null?'—':`${formatR(p.totalR)}`}</strong><small>{signedMoney(p.netUsd,auto?.currency||'USD')}</small></div>
  <div><span>{t('templates.rules')}</span><strong className={auto?.violations?.length?'warning-text':''}>{auto?.violations?.length?fill(t('templates.broken'),{count:auto.violations.length}):t('templates.allKept')}</strong></div>
 </div>;
}
