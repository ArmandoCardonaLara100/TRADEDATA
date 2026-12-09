import {describe,expect,test} from 'vitest';
import {BASIC_TILES,TRADING_TILES,blockForSuggestion,blockForTile,minutesFor,tileOf,untitled} from '@/lib/builder-library';
import {legacyTemplate,missingRequired,preset,PRESET_KEYS,suggestions,withAutoTop,type Block} from '@/lib/session-templates';
import {answersSchema,sessionStartSchema,templateSchema} from '@/lib/validation/schemas';
import {localizeTemplateText} from '@/lib/template-i18n';

const opt=(n:number)=>`Option ${n}`;
const blk=(x:Partial<Block>):Block=>({id:Math.random().toString(36).slice(2),kind:'field',label:'Q',...x}) as Block;
const own='11111111-1111-4111-8111-111111111111/answers/33333333-3333-4333-8333-333333333333.png';

describe('block library',()=>{
 test('groups list the tiles of the design',()=>{
  expect(BASIC_TILES).toEqual(['text','title','media','checklist']);
  expect(TRADING_TILES).toEqual(['instruments','scale','choice','datetime','markets','notes']);
 });
 test('column built-ins are used once and only before trading; otherwise a template question',()=>{
  expect(blockForTile('instruments','pre',[],'Instruments',opt)).toEqual({kind:'instruments',label:'Instruments'});
  expect(blockForTile('instruments','pre',[blk({kind:'instruments'})],'Instruments',opt)).toEqual({kind:'field',type:'instruments',label:'Instruments'});
  expect(blockForTile('instruments','post',[],'Instruments',opt)).toEqual({kind:'field',type:'instruments',label:'Instruments'});
  expect(blockForTile('markets','pre',[],'Today',opt).kind).toBe('markets');
  expect(blockForTile('markets','post',[],'Today',opt)).toMatchObject({kind:'field',type:'markets'});
  expect(blockForTile('notes','post',[],'Notes',opt)).toMatchObject({kind:'field',type:'long_text'});
 });
 test('choice starts with two options, checklist with two items, title is a section',()=>{
  expect(blockForTile('choice','pre',[],'Pick',opt)).toEqual({kind:'field',type:'select',label:'Pick',options:['Option 1','Option 2']});
  expect(blockForTile('checklist','pre',[],'Rules',opt).options).toHaveLength(2);
  expect(blockForTile('title','pre',[],'Section',opt)).toEqual({kind:'section',label:'Section'});
  expect(blockForTile('media','pre',[],'Chart',opt)).toEqual({kind:'field',type:'media',label:'Chart'});
 });
 test('every block a tile creates is a valid template block',()=>{
  const pre=[...BASIC_TILES,...TRADING_TILES].map((k,i)=>({...blockForTile(k,'pre',[],`Q${i}`,opt),id:`p${i}`}));
  const post=[...BASIC_TILES,...TRADING_TILES].map((k,i)=>({...blockForTile(k,'post',[],`Q${i}`,opt),id:`q${i}`}));
  expect(templateSchema.safeParse({name:'Mine',pre,post}).success).toBe(true);
  expect(templateSchema.safeParse({name:'Empty',pre:[],post:[]}).success).toBe(true);
 });
 test('every block maps back to its tile; older types keep their own tag',()=>{
  for(const k of [...BASIC_TILES,...TRADING_TILES])expect(tileOf({...blockForTile(k,'pre',[],'x',opt),id:'1'} as Block)).toBe(k);
  expect(tileOf(blk({type:'multi'}))).toBe('choice');
  expect(tileOf(blk({type:'yes_no'}))).toBeNull();
  expect(tileOf(blk({kind:'followed_plan'}))).toBeNull();
 });
 test('about half a minute per question; titles and automatic blocks are free',()=>{
  const title=blk({kind:'section'}),q=blk({type:'long_text'});
  expect(minutesFor([])).toBe(0);
  expect(minutesFor([title,q,q,q,q,q])).toBe(3);
  expect(minutesFor([title,q,q,q])).toBe(2);
  expect(minutesFor([blk({kind:'summary'}),q])).toBe(1);
 });
 test('blocks without a title are reported',()=>{expect(untitled([blk({label:'  '}),blk({label:'ok'})])).toHaveLength(1);});
});

describe('suggested questions',()=>{
 test('five per part, with the types of the design',()=>{
  for(const lang of ['en','es'] as const){
   const pre=suggestions('pre',lang),post=suggestions('post',lang);
   expect(pre.map(s=>s.type)).toEqual(['long_text','long_text','short_text','rating','short_text']);
   expect(post.map(s=>s.type??s.kind)).toEqual(['yes_no','yes_no','yes_no','went_well','to_improve']);
  }
  expect(suggestions('pre','en').map(s=>s.label)).toEqual(['What has to happen for you to enter?','What would make you not trade today?','Higher-timeframe bias (H4 / D1)','How did you sleep?','News to avoid today']);
  expect(suggestions('post','en').map(s=>s.label)).toEqual(['Did your scenario play out?','Did you revenge trade?','Did you respect your stop?','What did you do well?','What will you improve?']);
 });
 test('a built-in already in the part is added as a free-text question',()=>{
  const wentWell=suggestions('post','en')[3];
  expect(blockForSuggestion(wentWell,[]).kind).toBe('went_well');
  expect(blockForSuggestion(wentWell,[blk({kind:'went_well'})])).toEqual({kind:'field',type:'long_text',label:'What did you do well?'});
 });
 test('suggestions and tile names translate both ways',()=>{
  expect(localizeTemplateText('What would make you not trade today?','es')).toBe('¿Qué haría que no operes hoy?');
  expect(localizeTemplateText('¿Hiciste trading de revancha?','en')).toBe('Did you revenge trade?');
  expect(localizeTemplateText('Text note','es')).toBe('Nota de texto');
  expect(localizeTemplateText('Sesión de hoy','en')).toBe('Today’s session');
  // Older wording still translates (saved formats are never rewritten).
  expect(localizeTemplateText('What would keep you from trading today?','es')).toBe('¿Qué te haría no operar hoy?');
 });
});

describe('answers',()=>{
 test('required instruments need at least one instrument with a bias',()=>{
  const req=blk({kind:'instruments',required:true});
  expect(missingRequired([req],{},{instruments:[]})).toHaveLength(1);
  expect(missingRequired([req],{},{instruments:[{symbol:'XAUUSD',bias:null}]})).toHaveLength(1);
  expect(missingRequired([req],{},{instruments:[{symbol:'XAUUSD',bias:null},{symbol:'EURUSD',bias:'bearish'}]})).toHaveLength(0);
  const field=blk({type:'instruments',required:true});
  expect(missingRequired([field],{[field.id]:[{instrumentId:'xauusd',symbol:'XAUUSD',bias:null,levels:''}]},{})).toHaveLength(1);
  expect(missingRequired([field],{[field.id]:[{instrumentId:'xauusd',symbol:'XAUUSD',bias:'neutral',levels:''}]},{})).toHaveLength(0);
 });
 test('the new instrument shape is accepted and the photo path must be an answers path',()=>{
  const base={localDate:'2026-12-08',rules:{maxTrades:{enabled:false,value:2},riskPct:{enabled:false,value:1},newsBufferMin:{enabled:false,value:30},stopAfterLosses:{enabled:false,value:2},allowedSetups:{enabled:false,value:[]}},accounts:[{accountId:'11111111-1111-4111-8111-111111111111'}]};
  const ok=sessionStartSchema.safeParse({...base,instruments:[{instrumentId:'xauusd',symbol:'XAUUSD',bias:'bullish',note:'Asia low',imagePath:own},{symbol:'EURUSD',bias:null}]});
  expect(ok.success).toBe(true);
  expect(ok.data?.instruments[0]).toMatchObject({note:'Asia low',imagePath:own,levels:''});
  expect(sessionStartSchema.safeParse({...base,instruments:[{symbol:'XAUUSD',bias:'bullish',imagePath:'https://evil.example/x.png'}]}).success).toBe(false);
  // Legacy shape (bias + key levels) is still valid.
  expect(sessionStartSchema.safeParse({...base,instruments:[{symbol:'XAUUSD',bias:'bullish',levels:'2,655'}]}).success).toBe(true);
 });
 test('instrument answers keep the note and photo (not stripped)',()=>{
  const parsed=answersSchema.parse({b1:[{instrumentId:'xauusd',symbol:'XAUUSD',bias:'bullish',levels:'',note:'n',imagePath:own}],b2:'https://example.com/chart',b3:['asia','london']});
  expect(parsed.b1).toEqual([{instrumentId:'xauusd',symbol:'XAUUSD',bias:'bullish',levels:'',note:'n',imagePath:own}]);
  expect(answersSchema.parse({b1:[{instrumentId:'eurusd',symbol:'EURUSD',bias:'bearish',levels:'1.08'}]}).b1).toEqual([{instrumentId:'eurusd',symbol:'EURUSD',bias:'bearish',levels:'1.08'}]);
 });
});

describe('compatibility',()=>{
 test('every preset and the legacy format still validate',()=>{
  for(const lang of ['en','es'] as const){
   for(const k of PRESET_KEYS){const p=preset(k,lang);expect(templateSchema.safeParse({name:p.name,pre:p.pre,post:p.post}).success,k).toBe(true);}
   const legacy=legacyTemplate(lang);expect(templateSchema.safeParse({name:legacy.name,pre:legacy.pre,post:legacy.post}).success).toBe(true);
  }
 });
 test('the post-market shows the automatic blocks first, once',()=>{
  const q=blk({type:'yes_no'});
  expect(withAutoTop([q],'en').map(b=>b.kind)).toEqual(['summary','rules_broken','field']);
  expect(withAutoTop([blk({kind:'summary'}),q],'en').map(b=>b.kind)).toEqual(['rules_broken','summary','field']);
 });
});
