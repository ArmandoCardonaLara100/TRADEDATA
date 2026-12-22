import {readFileSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
import {describe,expect,test} from 'vitest';
import {FULL_TOUR,navTarget} from '@/lib/full-tour';
import {tourMessages} from '@/lib/tour-messages';
import {navigation} from '@/lib/navigation';
import {HELP} from '@/lib/help-content';

/** Every data-tour id written in the app's source. */
function sourceTargets(){
 const ids=new Set<string>(),walk=(dir:string)=>{for(const name of readdirSync(dir)){const file=path.join(dir,name);
  if(statSync(file).isDirectory()){if(name!=='dev-preview')walk(file);continue;}
  if(!/\.tsx?$/.test(name))continue;const text=readFileSync(file,'utf8');
  for(const m of text.matchAll(/data-tour="([a-z-]+)"/g))ids.add(m[1]);
  for(const m of text.matchAll(/tour="([a-z-]+)"/g))ids.add(m[1]);
  for(const m of text.matchAll(/\?'([a-z-]+)':undefined/g))ids.add(m[1]);}};
 walk(path.join(process.cwd(),'src'));
 if(readFileSync('src/components/sidebar.tsx','utf8').includes('data-tour={navTarget(item.href!)}'))for(const link of navigation)if(link.href)ids.add(navTarget(link.href));
 return ids;
}

describe('the 12-step tour',()=>{
 test('has 12 steps in the approved order, each with a title and a text in both languages',()=>{
  expect(FULL_TOUR.map(s=>s.n)).toEqual([1,2,3,4,5,6,7,8,9,10,11,12]);
  for(const lang of ['es','en'] as const)for(const s of FULL_TOUR){
   const m=tourMessages[lang] as Record<string,string>;
   expect(m[`tour.s${s.n}.title`]?.trim()).toBeTruthy();expect(m[`tour.s${s.n}.text`]?.trim()).toBeTruthy();
  }
 });
 test('uses the approved Spanish copy',()=>{
  const es=tourMessages.es;
  expect(es['tour.s1.title']).toBe('Empieza trayendo tu historial');
  expect(es['tour.s1.link']).toBe('Importar mi journal ahora');
  expect(es['tour.s6.title']).toBe('Estadísticas y calendario');
  expect(es['tour.s12.text']).toBe('Este botón explica la pantalla en la que estás y te deja repetir este recorrido. Listo, ya conoces TradeData.');
  expect(es['tour.step']).toBe('RECORRIDO · PASO {n} DE {total}');
  expect(es['tour.done.title']).toBe('Recorrido terminado.');
  expect(es['tour.banner.text']).toBe('Te mostramos toda la página en 12 pasos. Unos 2 minutos.');
 });
 test('points at elements that exist without accounts or trades (start cards, top bar, menu)',()=>{
  const ids=sourceTargets();
  for(const s of FULL_TOUR)expect(s.targets.some(t=>ids.has(t)),`step ${s.n}: ${s.targets.join(', ')}`).toBe(true);
  // No step depends on KPI cards or charts.
  expect(FULL_TOUR.flatMap(s=>s.targets).some(t=>/metric|curve|chart|breakdown|stats/.test(t))).toBe(false);
  expect(FULL_TOUR[5].all).toBe(true);expect(FULL_TOUR[5].targets).toEqual(['nav-statistics','nav-calendar']);
  expect(FULL_TOUR[0].link?.href).toBe('/journal/import');
 });
 test('every page tour target exists somewhere in the app (missing ones show the centered card)',()=>{
  const ids=sourceTargets(),missing=[...new Set(Object.values(HELP).flat().flatMap(topic=>topic.tour.flatMap(s=>Array.isArray(s.target)?s.target:[s.target])))].filter(t=>!ids.has(t));
  expect(missing).toEqual([]);
 });
});

describe('page tours with no data (spec 2.3)',()=>{
 test('every step of the five page tours has a target that exists with zero data or a menu item',()=>{
  // Present with no accounts and no trades: page-empty (Estadísticas, Calendario, Cuentas fondeadas), the Resumen start
  // cards, the account picker, the journal filters/record button, and the menu items (always rendered).
  const always=new Set(['page-empty','start-account','start-import','account-picker','stages-picker','nav-journal','nav-statistics','nav-calendar','nav-funded-accounts','nav-funding-simulator','sim-inputs']);
  for(const lang of ['en','es'] as const)for(const module of ['overview','journal','statistics','calendar','funded','simulator'] as const){
   const topic=HELP[lang].find(t=>t.module===module)!;expect(topic.tour.length).toBeGreaterThan(0);
   for(const step of topic.tour){const targets=Array.isArray(step.target)?step.target:[step.target];expect(targets.some(t=>always.has(t)),`${lang} ${module}: ${step.title}`).toBe(true);}
  }
 });
});
