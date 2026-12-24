import {LayoutDashboard,BookOpen,ChartNoAxesColumn,CalendarDays,ClipboardList,Landmark,Activity,Download,Users,Settings,CircleHelp,MessageSquare,ShieldCheck,type LucideIcon,Gauge,MessagesSquare} from 'lucide-react';
import type {MessageKey} from '@/lib/i18n';

/**
 * The menu, in one place: the sidebar, the icon rail, the phone drawer, the breadcrumb and the tour
 * all read it. Every page keeps its URL; "/import-export" is the only new one. "Ayuda y Guíame" has
 * no page: it opens the existing help drawer.
 */
export type NavSectionId='trading'|'tools'|'community'|'account';
export interface NavItem{
 id:string;label:MessageKey;description:MessageKey;icon:LucideIcon;
 href?:string;action?:'help';
 /** Pending friend requests next to Amigos. */
 badge?:'friends';
 /** "Pronto": shown while the economic calendar has no live data. */
 soon?:boolean;
 /** Only for users who are already full admins (checked on the server). */
 admin?:boolean;
 /** Only for users with the community closed beta (the pages and API also refuse everyone else). */
 beta?:boolean;
}
export interface NavSection{id:NavSectionId;label:MessageKey;items:NavItem[]}

export const OVERVIEW:NavItem={id:'overview',href:'/dashboard',label:'app.overview',description:'menu.d.overview',icon:LayoutDashboard};

/** While the economic calendar shows no live data, its menu entry says "Pronto". */
export const AGENDA_LIVE=false;

export const NAV_SECTIONS:NavSection[]=[
 {id:'trading',label:'menu.s.trading',items:[
  {id:'journal',href:'/journal',label:'app.journal',description:'menu.d.journal',icon:BookOpen},
  {id:'statistics',href:'/statistics',label:'app.statistics',description:'menu.d.statistics',icon:ChartNoAxesColumn},
  {id:'calendar',href:'/calendar',label:'app.calendar',description:'menu.d.calendar',icon:CalendarDays},
  {id:'sessions',href:'/sessions',label:'sessions.nav',description:'menu.d.sessions',icon:ClipboardList},
 ]},
 {id:'tools',label:'menu.s.tools',items:[
  {id:'funding-simulator',href:'/funding-simulator',label:'app.fundingSimulator',description:'menu.d.fundingSimulator',icon:Gauge},
  {id:'funded',href:'/funded-accounts',label:'app.funded',description:'menu.d.funded',icon:Landmark},
  {id:'news',href:'/news',label:'agenda.nav',description:'menu.d.news',icon:Activity,soon:!AGENDA_LIVE},
  {id:'import-export',href:'/import-export',label:'menu.importExport',description:'menu.d.importExport',icon:Download},
 ]},
 {id:'community',label:'menu.s.community',items:[
  {id:'communities',href:'/comunidad',label:'ch.nav',description:'ch.navHint',icon:MessagesSquare,beta:true},
  {id:'friends',href:'/friends',label:'friends.nav',description:'menu.d.friends',icon:Users,badge:'friends'},
 ]},
 {id:'account',label:'menu.s.account',items:[
  {id:'settings',href:'/settings',label:'app.settings',description:'menu.d.settings',icon:Settings},
  {id:'help',action:'help',label:'menu.help',description:'menu.d.help',icon:CircleHelp},
  {id:'review',href:'/review',label:'menu.reviews',description:'menu.d.review',icon:MessageSquare},
  {id:'admin',href:'/admin',label:'app.admin',description:'menu.d.admin',icon:ShieldCheck,admin:true},
 ]},
];

/** The sections this user sees (Admin only for full admins; Comunidades only with the closed beta). */
export const sectionsFor=(admin:boolean,beta=false)=>NAV_SECTIONS.map(s=>({...s,items:s.items.filter(i=>(!i.admin||admin)&&(!i.beta||beta))}));

/** Every page in the menu, in menu order (Resumen first). */
export const navigation:NavItem[]=[OVERVIEW,...NAV_SECTIONS.flatMap(s=>s.items)];

/** Whether a menu entry is the page being shown (its sub-pages count: /friends/x is Amigos). */
export const isActive=(item:NavItem,pathname:string)=>Boolean(item.href)&&(pathname===item.href||pathname.startsWith(`${item.href}/`));

/** The entry and section of a URL: "/journal/import" → Diario de trading in Mi trading. */
export function locate(pathname:string,admin=true,beta=true):{item:NavItem;section:NavSection|null}|null{
 if(isActive(OVERVIEW,pathname))return {item:OVERVIEW,section:null};
 // /session (the live session) belongs to Sesiones operativas.
 const path=pathname==='/session'?'/sessions':pathname;
 for(const section of sectionsFor(admin,beta))for(const item of section.items)if(isActive(item,path))return {item,section};
 return null;
}
