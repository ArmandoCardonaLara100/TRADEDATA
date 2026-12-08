'use client';
import {useState} from 'react';
import {Plus,X} from 'lucide-react';
import {Button,Modal} from '@/components/ui';
import {InstrumentLabel} from '@/components/instrument-icon';
import {InstrumentBrowser} from '@/features/instruments/instrument-picker';
import {resolveInstrument} from '@/lib/instruments';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {fill} from '@/features/workspace/account-scope';
import type {Bias,SessionInstrument} from '@/types/trading';

const BIASES:Bias[]=['bullish','neutral','bearish'];
const MAX=20;
const keyOf=(i:SessionInstrument)=>i.instrumentId||resolveInstrument(null,i.symbol)?.id||i.symbol;

/**
 * Instruments to watch with a bias and key levels. Starts empty; instruments
 * are added only from the catalog (several at once), then edited or removed.
 */
export function SessionInstrumentsEditor({value,onChange,legend,bare=false}:{value:SessionInstrument[];onChange:(next:SessionInstrument[])=>void;legend?:string;bare?:boolean}){
 const {t}=useLanguage(),[picking,setPicking]=useState(false);
 const update=(index:number,patch:Partial<SessionInstrument>)=>onChange(value.map((x,i)=>i===index?{...x,...patch}:x));
 const chosen=value.map(keyOf);
 return <fieldset className="session-fieldset">
  {!bare&&<legend className="legend-row"><span>{legend??t('session.instruments')}</span></legend>}
  {value.length>0&&<div className="instrument-rows">{value.map((item,index)=><div className="instrument-row" key={keyOf(item)}>
   <InstrumentLabel instrumentId={item.instrumentId} symbol={item.symbol} size={26}/>
   <div className="segmented bias-toggle" role="radiogroup" aria-label={fill(t('sessions.biasFor'),{symbol:item.symbol})}>{BIASES.map(b=><button type="button" role="radio" aria-checked={item.bias===b} key={b} className={`${item.bias===b?`selected ${b}`:''}`} onClick={()=>update(index,{bias:b})}>{t(`session.bias.${b}` as MessageKey)}</button>)}</div>
   <input className="instrument-levels" aria-label={t('session.levelsPlaceholder')} placeholder={t('session.levelsPlaceholder')} maxLength={300} value={item.levels} onChange={e=>update(index,{levels:e.target.value})}/>
   <button type="button" className="icon-button" aria-label={fill(t('session.removeInstrument'),{symbol:item.symbol})} onClick={()=>onChange(value.filter((_,i)=>i!==index))}><X size={15}/></button>
  </div>)}</div>}
  {!value.length&&<p className="muted session-instruments-empty">{t('sessions.instrumentsEmpty')}</p>}
  <Button type="button" variant="secondary" className="add-instrument" disabled={value.length>=MAX} onClick={()=>setPicking(true)}><Plus size={15}/>{t('session.addInstrument')}</Button>
  <Modal open={picking} onOpenChange={setPicking} title={t('session.addInstrument')} description={t('sessions.pickerHint')} wide>
   <InstrumentBrowser selected={chosen} onPick={i=>{
    const at=chosen.indexOf(i.id);
    if(at>=0)onChange(value.filter((_,n)=>n!==at));
    else if(value.length<MAX)onChange([...value,{instrumentId:i.id,symbol:i.symbol,bias:'neutral',levels:''}]);
   }}/>
   <div className="dialog-actions"><span className="muted picker-count">{fill(t('sessions.selectedCount'),{count:value.length})}</span><Button type="button" onClick={()=>setPicking(false)}>{t('instruments.done')}</Button></div>
  </Modal>
 </fieldset>;
}
