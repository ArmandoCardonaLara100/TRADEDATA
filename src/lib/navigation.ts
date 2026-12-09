import {LayoutDashboard,BookOpen,ChartNoAxesCombined,CalendarDays,MessageSquareQuote,Shuffle,Landmark,Activity,Users,ClipboardList} from 'lucide-react';
import type {MessageKey} from '@/lib/i18n';

/**
 * Sidebar order, shared by the desktop sidebar and the mobile menu.
 * Admin (admins only) is appended after Review; Settings stays at the bottom.
 */
export const navigation=[
 {href:'/dashboard',label:'app.overview',icon:LayoutDashboard},
 {href:'/journal',label:'app.journal',icon:BookOpen},
 {href:'/statistics',label:'app.statistics',icon:ChartNoAxesCombined},
 {href:'/calendar',label:'app.calendar',icon:CalendarDays},
 {href:'/friends',label:'friends.nav',icon:Users,badge:'friends'},
 {href:'/monte-carlo',label:'app.monteCarlo',icon:Shuffle},
 {href:'/funded-accounts',label:'app.funded',icon:Landmark},
 {href:'/sessions',label:'sessions.nav',icon:ClipboardList},
 {href:'/news',label:'agenda.nav',icon:Activity,dot:true},
 {href:'/review',label:'app.review',icon:MessageSquareQuote},
] as const satisfies readonly {href:string;label:MessageKey;icon:unknown;badge?:'friends';dot?:boolean}[];
