import {describe,expect,test} from 'vitest';
import {HELP,moduleForPath} from '@/lib/help-content';

describe('help content',()=>{
 test('Spanish and English cover the same modules, tour steps and questions',()=>{
  expect(HELP.es.map(t=>t.module)).toEqual(HELP.en.map(t=>t.module));
  HELP.en.forEach((topic,i)=>{
   const es=HELP.es[i];
   expect(es.tour.map(s=>s.target),topic.module).toEqual(topic.tour.map(s=>s.target));
   expect(es.faq.length,topic.module).toBe(topic.faq.length);
   expect(topic.tour.length).toBeLessThanOrEqual(4); // short tours only
  });
 });
 test('routes map to their module',()=>{
  expect(['/dashboard','/journal','/sessions/templates/x','/sessions','/session','/help'].map(moduleForPath)).toEqual(['overview','journal','templates','sessions','sessions',null]);
 });
});
