'use client';
import {useMemo,useState} from 'react';
import {Check,ChevronDown,Search,Star} from 'lucide-react';
import {Button,Modal} from '@/components/ui';
import {InstrumentIcon} from '@/components/instrument-icon';
import {CATEGORIES,resolveInstrument,searchInstruments,type CatalogInstrument,type InstrumentCategory} from '@/lib/instruments';
import {useLanguage,type MessageKey} from '@/lib/i18n';
import {useWorkspace} from '@/features/workspace/context';
import {fill} from '@/features/workspace/account-scope';

/**
 * Catalog browser: search by ticker or name, filter by category, favorites first.
 * `selected` marks rows; `onPick` receives the chosen instrument.
 */
export function InstrumentBrowser({selected=[],onPick,autoFocus=true}:{selected?:string[];onPick:(i:CatalogInstrument)=>void;autoFocus?:boolean}){
 const {t}=useLanguage(),{favorites=[],toggleFavorite}=useWorkspace();
 const [query,setQuery]=useState(''),[category,setCategory]=useState<InstrumentCategory|null>(null);
 const results=useMemo(()=>searchInstruments(query,favorites,category),[query,favorites,category]);
 const fav=new Set(favorites),chosen=new Set(selected);
 const firstOther=results.findIndex(i=>!fav.has(i.id));
 return <div className="instrument-browser">
  <label className="search-box"><Search size={16}/><span className="sr-only">{t('instruments.search')}</span><input className="filter-control" autoFocus={autoFocus} placeholder={t('instruments.search')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
  <div className="chip-group instrument-categories" role="group" aria-label={t('instruments.all')}>
   <button type="button" className={`choice ${category===null?'selected':''}`} aria-pressed={category===null} onClick={()=>setCategory(null)}>{t('instruments.all')}</button>
   {CATEGORIES.map(c=><button type="button" key={c} className={`choice ${category===c?'selected':''}`} aria-pressed={category===c} onClick={()=>setCategory(c)}>{t(`instruments.category.${c}` as MessageKey)}</button>)}
  </div>
  <ul className="instrument-results" role="listbox" aria-label={t('instruments.all')}>
   {results.map((i,n)=><li key={i.id} role="option" aria-selected={chosen.has(i.id)}>
    {n===0&&fav.has(i.id)&&<span className="instrument-group-label">{t('instruments.favorites')}</span>}
    {n===firstOther&&firstOther>0&&<span className="instrument-group-label">{t('instruments.all')}</span>}
    <div className={`instrument-row ${chosen.has(i.id)?'selected':''}`}>
     <button type="button" className="instrument-row-pick" onClick={()=>onPick(i)}>
      <InstrumentIcon instrument={i} size={30}/>
      <span><strong>{i.symbol}</strong><small>{i.name}</small></span>
      <span className="instrument-kind">{t(`instruments.kind.${i.kind}` as MessageKey)}</span>
      {chosen.has(i.id)&&<Check size={16} className="instrument-check" aria-label={t('instruments.selected')}/>}
     </button>
     <button type="button" className={`icon-button favorite-toggle ${fav.has(i.id)?'on':''}`} aria-pressed={fav.has(i.id)} aria-label={fill(t(fav.has(i.id)?'instruments.removeFavorite':'instruments.addFavorite'),{symbol:i.symbol})} onClick={()=>void toggleFavorite(i.id)}><Star size={16}/></button>
    </div>
   </li>)}
  </ul>
  {!results.length&&<p className="table-status">{fill(t('instruments.none'),{query})}</p>}
 </div>;
}

/**
 * Form field for one instrument. Posts `instrumentId` and `symbol`.
 * Historical symbols outside the catalog are kept until the user picks one.
 */
export function InstrumentField({label,initialId,initialSymbol,hint,onChange}:{label:string;initialId?:string|null;initialSymbol?:string|null;hint?:string;onChange?:(i:CatalogInstrument)=>void}){
 const {t}=useLanguage();
 const [instrument,setInstrument]=useState(()=>resolveInstrument(initialId,initialSymbol)),[open,setOpen]=useState(false);
 const legacy=!instrument&&initialSymbol?initialSymbol:'';
 return <div className="field instrument-field">
  <span>{label}</span>
  <input type="hidden" name="instrumentId" value={instrument?.id||''}/>
  <input type="hidden" name="symbol" value={instrument?.symbol||legacy}/>
  <button type="button" className="instrument-field-button" onClick={()=>setOpen(true)} aria-haspopup="dialog">
   {instrument?<><InstrumentIcon instrument={instrument} size={26}/><span><strong>{instrument.symbol}</strong><small>{instrument.name}</small></span></>:legacy?<><InstrumentIcon symbol={legacy} size={26}/><span><strong>{legacy}</strong></span></>:<span className="muted">{t('instruments.choose')}</span>}
   <ChevronDown size={16}/>
  </button>
  {legacy&&<small>{fill(t('instruments.legacy'),{symbol:legacy})}</small>}
  {hint&&!legacy&&<small>{hint}</small>}
  <Modal open={open} onOpenChange={setOpen} title={t('instruments.choose')} wide>
   <InstrumentBrowser selected={instrument?[instrument.id]:[]} onPick={i=>{setInstrument(i);onChange?.(i);setOpen(false);}}/>
   <div className="dialog-actions"><Button type="button" variant="secondary" onClick={()=>setOpen(false)}>{t('app.cancel')}</Button></div>
  </Modal>
 </div>;
}
