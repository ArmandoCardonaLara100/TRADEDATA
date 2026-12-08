import {describe,expect,test} from 'vitest';
import {LIMITS,PRESET_KEYS,legacyTemplate,missingRequired,preset,suggestTemplate} from '@/lib/session-templates';

describe('session templates',()=>{
 test('every preset exists in both languages with unique ids and the same structure',()=>{
  for(const key of PRESET_KEYS){
   const en=preset(key,'en'),es=preset(key,'es');
   for(const t of [en,es]){
    const ids=[...t.pre,...t.post].map(b=>b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(t.pre.length+t.post.length).toBeLessThanOrEqual(LIMITS.blocks*2);
    expect(t.name.length).toBeLessThanOrEqual(LIMITS.name);
   }
   expect(en.pre.map(b=>[b.id,b.kind,b.type])).toEqual(es.pre.map(b=>[b.id,b.kind,b.type]));
   expect(en.post.length).toBe(es.post.length);
  }
 });
 test('the standard post-market covers market, execution, performance, psychology and lessons',()=>{
  const post=preset('standard','en').post;
  expect(post.filter(b=>b.kind==='section').map(b=>b.label)).toEqual(['Market review','Execution review','Performance','Psychological review','Lessons learned']);
  expect(post.some(b=>b.kind==='summary')).toBe(true);
 });
 test('the 3-question builder adapts to style, analysis and focus',()=>{
  const t=suggestTemplate('intraday','smart_money','discipline','es');
  expect(t.name).toBe('Intradía · Smart Money · Disciplina');
  expect(t.pre.some(b=>b.type==='checklist')).toBe(true);
  expect(suggestTemplate('scalping','price_action','emotions','en').post.some(b=>b.type==='multi')).toBe(true);
  expect(t.post.at(-1)?.kind).toBe('lesson');
 });
 test('required fields are checked; auto blocks never block',()=>{
  const blocks=[{id:'a',kind:'field' as const,type:'short_text' as const,label:'A',required:true},{id:'s',kind:'summary' as const,label:'S',required:true},{id:'st',kind:'state' as const,label:'St',required:true},{id:'n',kind:'notes' as const,label:'N',required:true}];
  expect(missingRequired(blocks,{},{}).map(b=>b.id)).toEqual(['a','st','n']);
  expect(missingRequired(blocks,{a:'x'},{state:{rest:3,focus:4,emotional:2},notes:'ok'})).toEqual([]);
 });
 test('sessions saved before templates are shown with the original format',()=>{
  expect(legacyTemplate('en').pre.map(b=>b.kind)).toEqual(['markets','state','instruments','scenarios','notes','screenshot']);
 });
});
