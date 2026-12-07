export type InstrumentCategory='forex'|'indices'|'crypto'|'metals'|'currency_futures'|'agriculture'|'energy'|'rates';
export type InstrumentIconSpec=
 |{type:'pair';base:string;quote:string}
 |{type:'flag';code:string}
 |{type:'crypto';coin:string}
 |{type:'glyph';text:string;color:string;flag?:string}
 |{type:'symbol';glyph:'droplet'|'flame'|'heater'|'fuel'|'bean'|'coffee'|'popcorn'|'sprout'|'wheat'|'shirt'|'candy'|'piggy'|'beef';color:string;label?:string};
/** One entry of the centralized catalog (generated from the provided CSV). */
export interface CatalogInstrument {id:string;symbol:string;name:string;kind:'cfd'|'futures';category:InstrumentCategory;sort:number;icon:InstrumentIconSpec;currencies:string[]}
