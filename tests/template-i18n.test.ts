import {describe,expect,test} from 'vitest';
import {PRESET_KEYS,preset,suggestTemplate,suggestions,type Block} from '@/lib/session-templates';
import {localizeTemplateText as tx} from '@/lib/template-i18n';

const texts=(blocks:readonly Block[])=>blocks.flatMap(b=>[b.label,...(b.options??[])]);

describe('template translation',()=>{
 test('every preset question, section, option and name switches fully between languages',()=>{
  for(const key of PRESET_KEYS){
   const en=preset(key,'en'),es=preset(key,'es');
   for(const stage of ['pre','post'] as const){
    expect(texts(en[stage]).map(t=>tx(t,'es')),`${key} ${stage}`).toEqual(texts(es[stage]));
    expect(texts(es[stage]).map(t=>tx(t,'en')),`${key} ${stage}`).toEqual(texts(en[stage]));
   }
   expect([tx(en.name,'es'),tx(es.name,'en')]).toEqual([es.name,en.name]);
  }
 });
 test('the 3-question builder and suggested questions translate too',()=>{
  for(const style of ['scalping','intraday','swing'] as const)for(const analysis of ['price_action','smart_money','indicators','news'] as const)for(const focus of ['discipline','patience','risk','emotions'] as const){
   const en=suggestTemplate(style,analysis,focus,'en'),es=suggestTemplate(style,analysis,focus,'es');
   expect(tx(en.name,'es'),en.name).toBe(es.name);
   expect(texts([...en.pre,...en.post]).map(t=>tx(t,'es'))).toEqual(texts([...es.pre,...es.post]));
  }
  for(const stage of ['pre','post'] as const)expect(texts(suggestions(stage,'en')).map(t=>tx(t,'es'))).toEqual(texts(suggestions(stage,'es')));
 });
 test('the questions in the reported screen are translated',()=>{
  expect(['Market review','Did the market behave as you expected?','Did your main scenario play out?','What changed during the session?','Execution review','Did you follow your plan?','Rules broken','Any impulsive trades?','Intraday · Price action · Patience'].map(t=>tx(t,'es'))).toEqual(
   ['Revisión del mercado','¿El mercado se comportó como esperabas?','¿Se cumplió tu escenario principal?','¿Qué cambió durante la sesión?','Revisión de la ejecución','¿Seguiste tu plan?','Reglas rotas','¿Hubo operaciones impulsivas?','Intradía · Price action · Paciencia']);
 });
 test('copies, default options and new blocks translate; what the user wrote is untouched',()=>{
  expect(tx('Standard trading session (copy)','es')).toBe('Sesión estándar (copia)');
  expect(tx('Option 2','es')).toBe('Opción 2');
  expect(tx('New section','es')).toBe('Nueva sección');
  for(const own of ['Mi premarket NY','Did I chase the move?','London · my way','¿Revisé el DXY?']){expect(tx(own,'es')).toBe(own);expect(tx(own,'en')).toBe(own);}
 });
});
