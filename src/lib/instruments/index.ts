import {CATALOG} from './catalog.generated';
import type {CatalogInstrument,InstrumentCategory} from './types';
export type {CatalogInstrument,InstrumentCategory} from './types';
export {CATALOG};

export const CATEGORIES:InstrumentCategory[]=['forex','indices','crypto','metals','currency_futures','energy','agriculture','rates'];
const byId=new Map(CATALOG.map(i=>[i.id,i]));
const bySymbol=new Map(CATALOG.map(i=>[i.symbol,i]));
/** Same aliases as public.catalog_instrument_id in SQL. */
const ALIASES:Record<string,string>={NAS100:'US100',USTEC:'US100',SPX500:'US500',SPX:'US500',DE40:'GER40',GER30:'GER40',DJ30:'US30',GOLD:'XAUUSD',SILVER:'XAGUSD',WTI:'USOIL',BRENT:'UKOIL'};

export function instrumentById(id?:string|null){return id?byId.get(id)??null:null;}
/** Catalog match for a free-text symbol (historical trades), or null. */
export function instrumentForSymbol(symbol?:string|null){
 const v=(symbol||'').split('.')[0].replace(/[^A-Za-z0-9]/g,'').toUpperCase();
 return v?bySymbol.get(ALIASES[v]??v)??null:null;
}
export function resolveInstrument(id?:string|null,symbol?:string|null):CatalogInstrument|null{return instrumentById(id)??instrumentForSymbol(symbol);}

const fold=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
/** Search by ticker or name; favorites first, then catalog order. Ticker prefix matches rank above name matches. */
export function searchInstruments(query:string,favorites:readonly string[]=[],category?:InstrumentCategory|null):CatalogInstrument[]{
 const q=fold(query.trim()),compact=q.replace(/[^a-z0-9]/g,''),fav=new Set(favorites);
 const rank=(i:CatalogInstrument)=>{
  if(!q)return 0;
  const sym=i.symbol.toLowerCase(),name=fold(i.name);
  if(compact&&sym===compact)return 0;
  if(compact&&sym.startsWith(compact))return 1;
  if(name.startsWith(q)||name.replace(/[^a-z0-9]/g,'').startsWith(compact))return 2;
  if((compact&&sym.includes(compact))||name.includes(q))return 3;
  return -1;
 };
 return CATALOG.filter(i=>!category||i.category===category).map(i=>({i,r:rank(i)})).filter(x=>x.r>=0)
  .sort((x,y)=>Number(fav.has(y.i.id))-Number(fav.has(x.i.id))||x.r-y.r||x.i.sort-y.i.sort).map(x=>x.i);
}
