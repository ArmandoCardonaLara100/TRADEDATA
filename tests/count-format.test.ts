import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {describe,expect,test} from 'vitest';
import {number,setFormatLanguage} from '@/lib/format';
import {fill} from '@/lib/message-format';
import {simulatorMessages as MESSAGES} from '@/lib/simulator-messages';

/** Part 0 (Dec 23): counts read "10,000" in both languages (comma thousands, point decimals), never the browser's locale. */
describe('counts in the simulator',()=>{
 test('the shared formatter writes 10,000 and 1,234.56 in Spanish and English',()=>{
  for(const language of ['es','en'] as const){setFormatLanguage(language);
   expect(number(10000,0)).toBe('10,000');expect(number(20000,0)).toBe('20,000');expect(number(1234.56,2,2)).toBe('1,234.56');expect(number(-1500,0)).toBe('−1,500');}
  setFormatLanguage('es');
 });
 test('the footer and the left column read "10,000 intentos"',()=>{
  setFormatLanguage('es');
  expect(fill(MESSAGES.es['sim.timing'],{paths:number(10000,0),seconds:number(0.42,2,2),seed:7})).toBe('10,000 intentos en 0.42 s · semilla 7');
  expect(fill(MESSAGES.es['sim.simulationText'],{paths:number(10000,0),months:number(3,0)})).toBe('10,000 intentos · 3 meses fondeada');
  expect(fill(MESSAGES.en['sim.simulationText'],{paths:number(10000,0),months:number(3,0)})).toBe('10,000 attempts · 3 months funded');
 });
 test('no simulator text has a hard-coded "10 000" or "10.000", and no component formats with the browser locale',()=>{
  for(const lang of ['es','en'] as const)for(const v of Object.values(MESSAGES[lang]))expect(v).not.toMatch(/\d[ .\u00a0]000\b/);
  const files:string[]=[];const walk=(d:string)=>{for(const f of readdirSync(d)){const p=join(d,f);if(statSync(p).isDirectory())walk(p);else if(/\.tsx?$/.test(f))files.push(p);}};
  walk('src/features');walk('src/lib/simulation');
  for(const f of files)expect(readFileSync(f,'utf8'),f).not.toMatch(/toLocaleString\(\)/);
 });
});
