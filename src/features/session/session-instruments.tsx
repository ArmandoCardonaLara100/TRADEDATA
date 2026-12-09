'use client';
import {useRef,useState,type ClipboardEvent,type DragEvent} from 'react';
import {ArrowDownRight,ArrowUpRight,ImageIcon,LoaderCircle,Minus,X} from 'lucide-react';
import {Button,Modal} from '@/components/ui';
import {InstrumentLabel} from '@/components/instrument-icon';
import {InstrumentBrowser} from '@/features/instruments/instrument-picker';
import {resolveInstrument} from '@/lib/instruments';
import {message} from '@/lib/client';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {SESSION_IMAGE_ACCEPT,sessionImageSrc} from '@/lib/session-images';
import {fill} from '@/features/workspace/account-scope';
import type {Bias,DraftInstrument} from '@/types/trading';
import {imageProblem,uploadSessionImage} from './upload-image';

const BIASES:{bias:Bias;icon:typeof ArrowUpRight}[]=[{bias:'bullish',icon:ArrowUpRight},{bias:'bearish',icon:ArrowDownRight},{bias:'neutral',icon:Minus}];
const MAX=20;
const keyOf=(i:Pick<DraftInstrument,'instrumentId'|'symbol'>)=>i.instrumentId||resolveInstrument(null,i.symbol)?.id||i.symbol;

/**
 * Instruments the trader watches. Each card has only a bias, one chart photo and a note.
 * In preview mode nothing is uploaded: a chosen photo stays in the browser.
 */
export function SessionInstrumentsEditor({value,onChange,legend,help,required=false,bare=false,preview=false}:{value:DraftInstrument[];onChange:(next:DraftInstrument[])=>void;legend?:string;help?:string;required?:boolean;bare?:boolean;preview?:boolean}){
 const {t}=useLanguage(),[picking,setPicking]=useState<'add'|number|null>(null);
 const [local,setLocal]=useState<Record<string,string>>({});
 const update=(index:number,patch:Partial<DraftInstrument>)=>onChange(value.map((x,i)=>i===index?{...x,...patch}:x));
 const chosen=value.map(keyOf);
 return <fieldset className="session-fieldset instrument-cards">
  {!bare&&<legend className="block-label"><span>{legend??t('session.instruments')}{required&&<b aria-label={t('templates.required')}> *</b>}</span>{help&&<small>{help}</small>}</legend>}
  {value.map((item,index)=><InstrumentCard key={keyOf(item)} item={item} localSrc={local[keyOf(item)]} preview={preview}
   onPatch={patch=>update(index,patch)} onChange={()=>setPicking(index)} onRemove={()=>onChange(value.filter((_,i)=>i!==index))}
   onLocal={src=>setLocal(l=>({...l,[keyOf(item)]:src}))}/>)}
  {value.length<MAX&&<button type="button" className="add-instrument-wide" onClick={()=>setPicking('add')}>+ {t('session.addInstrument')}</button>}
  <Modal open={picking!==null} onOpenChange={open=>{if(!open)setPicking(null);}} title={t(picking==='add'?'session.addInstrument':'builder.inst.changeTitle')} description={t('sessions.pickerHint')} wide>
   <InstrumentBrowser selected={picking==='add'?chosen:[]} onPick={i=>{
    if(typeof picking==='number'){
     // Change keeps the bias, photo and note; picking an instrument already in the list does nothing.
     if(!chosen.includes(i.id))update(picking,{instrumentId:i.id,symbol:i.symbol});
     setPicking(null);return;
    }
    const at=chosen.indexOf(i.id);
    if(at>=0)onChange(value.filter((_,n)=>n!==at));
    else if(value.length<MAX)onChange([...value,{instrumentId:i.id,symbol:i.symbol,bias:null,levels:'',note:'',imagePath:null}]);
   }}/>
   {picking==='add'&&<div className="dialog-actions"><span className="muted picker-count">{fill(t('sessions.selectedCount'),{count:value.length})}</span><Button type="button" onClick={()=>setPicking(null)}>{t('instruments.done')}</Button></div>}
  </Modal>
 </fieldset>;
}

function InstrumentCard({item,localSrc,preview,onPatch,onChange,onRemove,onLocal}:{item:DraftInstrument;localSrc?:string;preview:boolean;onPatch:(p:Partial<DraftInstrument>)=>void;onChange:()=>void;onRemove:()=>void;onLocal:(src:string)=>void}){
 const {t}=useLanguage(),input=useRef<HTMLInputElement>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[over,setOver]=useState(false);
 const src=localSrc||(item.imagePath?sessionImageSrc(item.imagePath):'');
 async function take(file:File|undefined|null){
  if(!file||busy)return;
  const problem=imageProblem(file);if(problem){setError(t(problem==='type'?'builder.inst.photoType':'builder.inst.photoSize'));return;}
  setError('');
  if(preview){onLocal(URL.createObjectURL(file));return;}
  setBusy(true);
  try{onPatch({imagePath:await uploadSessionImage(file)});}catch(e){setError(message(e));}finally{setBusy(false);}
 }
 const onPaste=(e:ClipboardEvent)=>{const file=[...e.clipboardData.files].find(f=>f.type.startsWith('image/'));if(file){e.preventDefault();void take(file);}};
 const onDrop=(e:DragEvent)=>{e.preventDefault();setOver(false);void take(e.dataTransfer.files[0]);};
 const removePhoto=()=>{if(localSrc)onLocal('');onPatch({imagePath:null});};
 return <div className="instrument-card" onPaste={onPaste}>
  <div className="instrument-card-head"><InstrumentLabel instrumentId={item.instrumentId} symbol={item.symbol} name size={32}/>
   <button type="button" className="text-link" onClick={onChange}>{t('builder.inst.change')}</button>
   <button type="button" className="icon-button" aria-label={fill(t('session.removeInstrument'),{symbol:item.symbol})} onClick={onRemove}><X size={15}/></button></div>
  <span className="instrument-card-label">{t('builder.inst.bias')}</span>
  <div className="bias-buttons" role="radiogroup" aria-label={fill(t('sessions.biasFor'),{symbol:item.symbol})}>{BIASES.map(({bias,icon:Icon})=><button type="button" role="radio" key={bias} aria-checked={item.bias===bias} className={`bias-button ${bias} ${item.bias===bias?'selected':''}`} onClick={()=>onPatch({bias})}><Icon size={15}/>{t(`session.bias.${bias}` as MessageKey)}</button>)}</div>
  <span className="instrument-card-label">{t('builder.inst.photo')}</span>
  {src?<div className="chart-photo"><img src={src} alt={fill(t('builder.inst.photoAlt'),{symbol:item.symbol})}/>
    <div className="chart-photo-actions"><button type="button" onClick={()=>input.current?.click()} disabled={busy}>{busy?<LoaderCircle size={13} className="spin"/>:null}{t('builder.inst.replace')}</button><button type="button" onClick={removePhoto} disabled={busy}>{t('builder.inst.removePhoto')}</button></div></div>
   :<div role="button" tabIndex={0} className={`chart-drop ${over?'over':''}`} onClick={()=>input.current?.click()} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();input.current?.click();}}}
     onDragOver={e=>{e.preventDefault();setOver(true);}} onDragLeave={()=>setOver(false)} onDrop={onDrop} aria-busy={busy}>
    {busy?<LoaderCircle size={22} className="spin"/>:<ImageIcon size={22}/>}<strong>{t('builder.inst.attach')}</strong><small>{t('builder.inst.attachHint')}</small></div>}
  <input ref={input} type="file" hidden accept={SESSION_IMAGE_ACCEPT} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void take(file);}}/>
  {error&&<p className="evidence-slot-error" role="alert">{error}</p>}
  <label className="instrument-card-label" htmlFor={`note-${keyOf(item)}`}>{t('builder.inst.note')}</label>
  <textarea id={`note-${keyOf(item)}`} rows={3} maxLength={1000} value={item.note||''} placeholder={fill(t('builder.inst.notePlaceholder'),{symbol:item.symbol})} onChange={e=>onPatch({note:e.target.value})}/>
  {item.levels&&!item.note&&<small className="muted">{t('session.levelsPlaceholder')}: {item.levels}</small>}
 </div>;
}

/** Read-only view of watched instruments: bias, chart photo, note, and legacy key levels. */
export function InstrumentsReadView({value,showPhotos=true}:{value:{symbol:string;instrumentId?:string|null;bias:string|null;levels?:string;note?:string;imagePath?:string|null}[];showPhotos?:boolean}){
 const {t}=useLanguage();
 if(!value.length)return <p className="block-answer">—</p>;
 return <ul className="premarket-instruments">{value.map(i=><li key={i.symbol} className={i.note||i.imagePath?'rich':''}>
  <div className="premarket-instrument-line"><InstrumentLabel instrumentId={i.instrumentId} symbol={i.symbol} size={22}/>{i.bias&&<span className={`bias-chip ${i.bias}`}>{t(`session.bias.${i.bias}` as MessageKey)}</span>}{i.levels&&<small>{i.levels}</small>}</div>
  {i.note&&<p className="block-answer">{i.note}</p>}
  {showPhotos&&i.imagePath&&<img className="premarket-image" src={sessionImageSrc(i.imagePath)} alt={fill(t('builder.inst.photoAlt'),{symbol:i.symbol})} loading="lazy"/>}
 </li>)}</ul>;
}
