import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {describe,expect,it} from 'vitest';
import {NAV_SECTIONS,OVERVIEW,locate,navigation,sectionsFor} from '@/lib/navigation';
import {navMessages} from '@/lib/nav-messages';
import {descriptionsOn,sectionOpen} from '@/components/sidebar';
import {overviewVisible} from '@/features/dashboard/overview-card';
import {FULL_TOUR,navTarget} from '@/lib/full-tour';

const es=navMessages.es as Record<string,string>,en=navMessages.en as Record<string,string>;
const page=(href:string)=>existsSync(path.join('src/app/(workspace)',href.split('?')[0],'page.tsx'));
const DAY=86_400_000,NOW=Date.parse('2026-12-14T12:00:00Z');

describe('menu (redesign step 2)',()=>{
 it('groups the pages into Resumen + Mi trading, Herramientas, Comunidad and Cuenta, in the approved order',()=>{
  expect(OVERVIEW.href).toBe('/dashboard');
  expect(NAV_SECTIONS.map(s=>[s.id,s.items.map(i=>i.href??i.action)])).toEqual([
   ['trading',['/journal','/statistics','/calendar','/sessions']],
   ['tools',['/funding-simulator','/funded-accounts','/news','/import-export']],
   ['community',['/comunidad','/friends']],
   ['account',['/settings','help','/review','/admin']],
  ]);
  expect(NAV_SECTIONS.map(s=>es[s.label])).toEqual(['Mi trading','Herramientas','Comunidad','Cuenta']);
  expect(NAV_SECTIONS.map(s=>en[s.label])).toEqual(['My trading','Tools','Community','Account']);
 });
 it('keeps every existing page at its URL (each menu link has a page); Importar y exportar and the Simulador de fondeo (Part 3, replaces Monte Carlo) are new',()=>{
  for(const item of navigation)if(item.href)expect(page(item.href),item.href).toBe(true);
  const before=['/dashboard','/journal','/statistics','/calendar','/friends','/monte-carlo','/funded-accounts','/sessions','/news','/review','/settings','/admin'];
  expect(navigation.filter(i=>i.href&&!before.includes(i.href)).map(i=>i.href)).toEqual(['/funding-simulator','/import-export','/comunidad']);
  // Comunidades (Dec 23, closed beta) is listed only for users with the beta; the pages and API refuse everyone else anyway.
  const community=(beta:boolean)=>sectionsFor(false,beta).find(s=>s.id==='community')!.items.map(i=>i.href);
  expect(community(false)).toEqual(['/friends']);expect(community(true)).toEqual(['/comunidad','/friends']);
  // /monte-carlo still has a page: it redirects to the simulator.
  expect(page('/monte-carlo')).toBe(true);
 });
 it('has the approved descriptions in both languages',()=>{
  const d=(id:string)=>navigation.find(i=>i.id===id)!.description;
  expect(es[d('overview')]).toBe('Tu cuenta de un vistazo');expect(en[d('overview')]).toBe('Your account at a glance');
  expect(es[d('journal')]).toBe('Tus trades con notas y capturas');expect(es[d('statistics')]).toBe('Qué te funciona y qué no');
  expect(es[d('calendar')]).toBe('Tu P&L de cada día');expect(es[d('sessions')]).toBe('Tu plan antes de operar y tu cierre');
  expect(es[d('funding-simulator')]).toBe('¿Qué tan probable es pasar tu challenge?');expect(es[d('funded')]).toBe('Fases, límites, retiros y costos');
  expect(es[d('news')]).toBe('Noticias que mueven el mercado');expect(es[d('import-export')]).toBe('Trae tu journal o descarga tu PDF');
  expect(es[d('friends')]).toBe('Comparte con quien tú elijas');expect(es[d('settings')]).toBe('Avisos, idioma y cuentas');
  expect(es[d('help')]).toBe('Recorrido y respuestas');expect(es[d('review')]).toBe('Cuéntanos tu experiencia');
  expect(en[d('funded')]).toBe('Phases, limits, payouts and costs');expect(en[d('funding-simulator')]).toBe('How likely are you to pass your challenge?');
  expect([es['menu.soon'],en['menu.soon']]).toEqual(['Pronto','Soon']);
  expect([es['menu.reviews'],en['menu.reviews'],es['menu.help'],en['menu.help']]).toEqual(['Reseñas','Reviews','Ayuda y Guíame','Help and tour']);
 });
 it('ES and EN have the same keys',()=>{expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());});
 it('shows Admin only to admins, keeps the friends badge and marks the economic calendar "Pronto"',()=>{
  expect(sectionsFor(false).flatMap(s=>s.items).some(i=>i.href==='/admin')).toBe(false);
  expect(sectionsFor(true).flatMap(s=>s.items).some(i=>i.href==='/admin')).toBe(true);
  expect(navigation.find(i=>i.href==='/friends')).toMatchObject({badge:'friends'});
  expect(navigation.find(i=>i.href==='/news')).toMatchObject({soon:true});
 });
 it('breadcrumb: section and page from the URL; sub-pages and the live session belong to their entry',()=>{
  const crumb=(p:string)=>{const l=locate(p);return l?[l.section?es[l.section.label]:null,l.item.href]:null;};
  expect(crumb('/dashboard')).toEqual([null,'/dashboard']);
  expect(crumb('/journal')).toEqual(['Mi trading','/journal']);
  expect(crumb('/journal/import')).toEqual(['Mi trading','/journal']);
  expect(crumb('/funding-simulator')).toEqual(['Herramientas','/funding-simulator']);
  expect(crumb('/friends/abc')).toEqual(['Comunidad','/friends']);
  expect(crumb('/settings')).toEqual(['Cuenta','/settings']);
  expect(crumb('/session')).toEqual(['Mi trading','/sessions']);
  expect(crumb('/sessions/templates/x')).toEqual(['Mi trading','/sessions']);
  expect(locate('/admin',false)).toBeNull();
 });
 it('the section of the page being shown stays open; others keep the saved choice or a tour opens them',()=>{
  expect(sectionOpen('tools',['tools'],'tools')).toBe(true);
  expect(sectionOpen('tools',['tools'],'trading')).toBe(false);
  expect(sectionOpen('tools',['tools'],'trading',['tools'])).toBe(true);
  expect(sectionOpen('community',[],null)).toBe(true);
 });
 it('descriptions: on for the first 14 days of the account, off after, and the user’s choice always wins',()=>{
  expect(descriptionsOn(null,new Date(NOW-3*DAY).toISOString(),NOW)).toBe(true);
  expect(descriptionsOn(null,new Date(NOW-15*DAY).toISOString(),NOW)).toBe(false);
  expect(descriptionsOn(false,new Date(NOW-1*DAY).toISOString(),NOW)).toBe(false);
  expect(descriptionsOn(true,new Date(NOW-400*DAY).toISOString(),NOW)).toBe(true);
  expect(descriptionsOn(null,null,NOW)).toBe(false);
 });
 it('the tour still points at menu items that exist (steps 5–11)',()=>{
  const ids=new Set(navigation.filter(i=>i.href).map(i=>navTarget(i.href!)));
  for(const s of FULL_TOUR.filter(s=>s.n>=5&&s.n<=11))for(const t of s.targets)expect(ids.has(t),t).toBe(true);
  expect(FULL_TOUR).toHaveLength(12);
 });
 it('the old sidebar block "UNA PERSPECTIVA MÁS CLARA" is gone from the shell',()=>{
  const shell=readFileSync('src/components/app-shell.tsx','utf8')+readFileSync('src/components/sidebar.tsx','utf8');
  expect(shell).not.toMatch(/app\.perspective|app\.dataEmotion|app\.recordReview/);
 });
});

describe('"¿Qué incluye TradeData?"',()=>{
 const created=(days:number)=>new Date(NOW-days*DAY).toISOString();
 it('shows during the first 30 days OR with fewer than 10 saved trades',()=>{
  expect(overviewVisible({hidden:null,createdAt:created(5),trades:200,now:NOW})).toBe(true);
  expect(overviewVisible({hidden:null,createdAt:created(90),trades:3,now:NOW})).toBe(true);
  expect(overviewVisible({hidden:null,createdAt:created(90),trades:10,now:NOW})).toBe(false);
 });
 it('stays hidden once dismissed, even while it applies; shown again from Help it stays visible',()=>{
  expect(overviewVisible({hidden:true,createdAt:created(1),trades:0,now:NOW})).toBe(false);
  expect(overviewVisible({hidden:false,createdAt:created(400),trades:500,now:NOW})).toBe(true);
 });
 it('uses the approved copy',()=>{
  expect(es['overviewCard.title']).toBe('¿Qué incluye TradeData?');
  expect(es['overviewCard.text']).toBe('Todo lo que necesitas para registrar, entender y mejorar tu trading. Elige por dónde empezar.');
  expect(en['overviewCard.text']).toBe('Everything you need to record, understand and improve your trading. Pick where to start.');
  expect([es['overviewCard.tour'],en['overviewCard.tour']]).toEqual(['Ver recorrido de 2 min','View the 2-minute tour']);
  expect(es['overviewCard.restore']).toBe('Volver a mostrar "¿Qué incluye TradeData?"');
  expect([es['overviewCard.journal.text'],es['overviewCard.statistics.text'],es['overviewCard.monte.text'],es['overviewCard.friends.text']]).toEqual(['Registra o importa cada trade.','Descubre qué setups y horas te funcionan.','Qué tan probable es que pases un challenge, con tus propios trades.','Comparte tu proceso con quien elijas.']);
 });
});
