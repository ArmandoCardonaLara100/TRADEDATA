import {Bean,Beef,Candy,Coffee,Droplet,Flame,Fuel,Heater,PiggyBank,Popcorn,Shirt,Sprout,Wheat,type LucideIcon} from 'lucide-react';
import {resolveInstrument,type CatalogInstrument} from '@/lib/instruments';

const SYMBOLS:Record<string,LucideIcon>={droplet:Droplet,flame:Flame,heater:Heater,fuel:Fuel,bean:Bean,coffee:Coffee,popcorn:Popcorn,sprout:Sprout,wheat:Wheat,shirt:Shirt,candy:Candy,piggy:PiggyBank,beef:Beef};
const flagSrc=(code:string)=>`/instruments/flags/${code}.svg`;

/**
 * Icon of a catalog instrument. Pass `instrument`, or an `instrumentId`/`symbol`
 * to resolve it; historical symbols outside the catalog show their initial.
 */
export function InstrumentIcon({instrument,instrumentId,symbol,size=27}:{instrument?:CatalogInstrument|null;instrumentId?:string|null;symbol?:string|null;size?:number}){
 const item=instrument??resolveInstrument(instrumentId,symbol),style={width:size,height:size,fontSize:Math.round(size*.36)};
 if(!item)return <span className="instrument-icon" style={style} aria-hidden="true">{(symbol||'—').slice(0,1).toUpperCase()}</span>;
 const icon=item.icon;
 if(icon.type==='pair')return <span className="instrument-icon catalog pair" style={style} aria-hidden="true"><img src={flagSrc(icon.base)} alt=""/><img src={flagSrc(icon.quote)} alt=""/></span>;
 if(icon.type==='flag')return <span className="instrument-icon catalog round" style={style} aria-hidden="true"><img src={flagSrc(icon.code)} alt=""/></span>;
 if(icon.type==='crypto')return <span className="instrument-icon catalog round" style={style} aria-hidden="true"><img src={`/instruments/crypto/${icon.coin}.svg`} alt=""/></span>;
 if(icon.type==='glyph'){
  const scale=icon.text.length>3?.27:icon.text.length>2?.31:.4;
  return <span className="instrument-icon catalog glyph" style={{...style,background:icon.color,fontSize:Math.max(8,Math.round(size*scale))}} aria-hidden="true">{icon.text}{icon.flag&&<img className="corner-flag" src={flagSrc(icon.flag)} alt=""/>}</span>;
 }
 const Symbol=SYMBOLS[icon.glyph];
 return <span className="instrument-icon catalog symbol" style={{...style,background:icon.color}} aria-hidden="true"><Symbol size={Math.round(size*.55)} strokeWidth={1.8}/>{icon.label&&<span className="symbol-label">{icon.label}</span>}</span>;
}

/** Icon + ticker; `name` adds the instrument name underneath. */
export function InstrumentLabel({instrumentId,symbol,name=false,size=27,fallback='—'}:{instrumentId?:string|null;symbol?:string|null;name?:boolean;size?:number;fallback?:string}){
 const item=resolveInstrument(instrumentId,symbol);
 return <span className="instrument-label"><InstrumentIcon instrument={item} symbol={symbol} size={size}/><span><strong>{symbol||item?.symbol||fallback}</strong>{name&&item&&<small>{item.name}</small>}</span></span>;
}
