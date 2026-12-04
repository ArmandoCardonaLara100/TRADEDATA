import {expect,test} from 'vitest';
import {multiAccountMessages} from '@/lib/multi-account-messages';

test('every multi-account string exists in Spanish and English',()=>{
 const en=Object.keys(multiAccountMessages.en).sort(),es=Object.keys(multiAccountMessages.es).sort();
 expect(es).toEqual(en);
 for(const language of [multiAccountMessages.en,multiAccountMessages.es])for(const value of Object.values(language))expect(value.trim()).not.toBe('');
 // Placeholders must match so substitutions work in both languages.
 for(const key of en){
  const holes=(text:string)=>(text.match(/\{\w+\}/g)||[]).sort();
  expect(holes(multiAccountMessages.es[key as keyof typeof multiAccountMessages.es]),key).toEqual(holes(multiAccountMessages.en[key as keyof typeof multiAccountMessages.en]));
 }
});
