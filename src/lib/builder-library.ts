/**
 * The block library of the simplified session builder: which block each tile adds,
 * how a block is named in the editor, and how long a part takes to answer.
 * Every tile maps onto the existing block model, so old formats keep working.
 */
import {AUTO_BLOCKS,type Block,type BlockKind,type Stage} from './session-templates';

export type TileKey='text'|'title'|'media'|'checklist'|'instruments'|'scale'|'choice'|'datetime'|'markets'|'notes'|'number';
export const BASIC_TILES:TileKey[]=['text','title','media','checklist'];
export const TRADING_TILES:TileKey[]=['instruments','scale','choice','datetime','markets','notes'];
/** "Plan y reglas": blocks for your plan and your limits. */
export const PLAN_TRADING_TILES:TileKey[]=['number','choice','scale','datetime','instruments','markets'];
export const tradingTiles=(stage:Stage)=>stage==='plan'?PLAN_TRADING_TILES:TRADING_TILES;

/** Built-ins whose answer lives in a session column: one each, and only before trading. */
const COLUMN_TILE:Partial<Record<TileKey,BlockKind>>={instruments:'instruments',markets:'markets',notes:'notes'};

/** The block a tile adds. `label` is the default title; `option(n)` names default options. */
export function blockForTile(tile:TileKey,stage:Stage,existing:Block[],label:string,option:(n:number)=>string):Omit<Block,'id'>{
 const column=COLUMN_TILE[tile];
 if(column&&stage==='pre'&&!existing.some(b=>b.kind===column))return {kind:column,label};
 switch(tile){
  case 'title':return {kind:'section',label};
  case 'text':return {kind:'field',type:'long_text',label};
  case 'media':return {kind:'field',type:'media',label};
  case 'checklist':return {kind:'field',type:'checklist',label,options:[option(1),option(2)]};
  case 'instruments':return {kind:'field',type:'instruments',label};
  case 'scale':return {kind:'field',type:'rating',label};
  case 'choice':return {kind:'field',type:'select',label,options:[option(1),option(2)]};
  case 'datetime':return {kind:'field',type:'datetime',label};
  case 'markets':return {kind:'field',type:'markets',label};
  case 'notes':return {kind:'field',type:'long_text',label};
  case 'number':return {kind:'field',type:'number',label};
 }
}

/** A suggested question as it is added: a built-in already in this part becomes a free-text question. */
export function blockForSuggestion(s:Block,existing:Block[]):Omit<Block,'id'>{
 const {id:_ignored,...rest}=s;void _ignored;
 if(s.kind!=='field'&&s.kind!=='section'&&existing.some(b=>b.kind===s.kind))return {kind:'field',type:'long_text',label:s.label};
 return rest;
}

/** The tile a block belongs to, or null for older block types (shown with their own tag). */
export function tileOf(b:Block):TileKey|null{
 if(b.kind==='section')return 'title';
 if(b.kind==='instruments')return 'instruments';
 if(b.kind==='markets')return 'markets';
 if(b.kind==='notes')return 'notes';
 if(b.kind!=='field')return null;
 return ({long_text:'text',media:'media',checklist:'checklist',instruments:'instruments',rating:'scale',select:'choice',multi:'choice',datetime:'datetime',markets:'markets',number:'number'} as Partial<Record<string,TileKey>>)[b.type||'']??null;
}

/** About half a minute per question; titles and automatic blocks take no time. */
export function minutesFor(blocks:Block[]){
 const questions=blocks.filter(b=>b.kind!=='section'&&!AUTO_BLOCKS.includes(b.kind)).length;
 return questions?Math.max(1,Math.ceil(questions*0.5)):0;
}

/** Blocks that need a title before the format can be saved. */
export const untitled=(blocks:Block[])=>blocks.filter(b=>!b.label.trim());
