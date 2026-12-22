/**
 * The 12-step "Guíame" tour. It stays on Resumen and points at elements that
 * exist with no accounts and no trades: the start cards, the top bar and the
 * menu. A step lists target ids in order of preference; `all` highlights every
 * listed target together (Statistics + Calendar).
 */
export const FULL_TOUR_VERSION=1;
export const FULL_TOUR_KEY='full';
export interface FullTourStep{n:number;targets:string[];all?:boolean;link?:{href:string}}
export const FULL_TOUR:FullTourStep[]=[
 {n:1,targets:['start-import','import-menu'],link:{href:'/journal/import'}},
 {n:2,targets:['start-account','account-picker']},
 {n:3,targets:['account-picker']},
 {n:4,targets:['session-start']},
 {n:5,targets:['nav-journal']},
 {n:6,targets:['nav-statistics','nav-calendar'],all:true},
 {n:7,targets:['nav-friends']},
 {n:8,targets:['nav-funding-simulator']},
 {n:9,targets:['nav-funded-accounts']},
 {n:10,targets:['nav-sessions']},
 {n:11,targets:['nav-news']},
 {n:12,targets:['help-button']},
];
/**
 * Sent before a step is measured, with its target ids: the shell opens a folded menu section, or the
 * phone drawer, so a menu item is on screen (and closes the drawer again when a step has no menu item).
 */
export const TOUR_REVEAL='tradedata:tour-reveal';
export const revealTour=(targets:string[])=>{if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(TOUR_REVEAL,{detail:{targets}}));};
/** Tour target id of a menu link: "/funded-accounts" → "nav-funded-accounts". */
export const navTarget=(href:string)=>`nav-${href.replace(/^\//,'').replace(/\//g,'-')}`;

/** The first element of a target that is actually on screen (the mobile menu and the sidebar repeat links). */
export function visibleTarget(id:string,root:ParentNode=document):Element|null{
 for(const el of root.querySelectorAll(`[data-tour="${id}"]`)){const r=el.getBoundingClientRect();if(r.width>0&&r.height>0)return el;}
 return null;
}
/** The area to highlight for a step, or null when none of its targets is on screen (centered card). */
export function stepBox(targets:string[],all:boolean,root:ParentNode=document):{top:number;left:number;right:number;bottom:number;width:number;height:number;first:Element}|null{
 const found=(all?targets.map(id=>visibleTarget(id,root)):[targets.map(id=>visibleTarget(id,root)).find(Boolean)??null]).filter((x):x is Element=>Boolean(x));
 if(!found.length)return null;
 const rects=found.map(el=>el.getBoundingClientRect());
 const top=Math.min(...rects.map(r=>r.top)),left=Math.min(...rects.map(r=>r.left)),right=Math.max(...rects.map(r=>r.right)),bottom=Math.max(...rects.map(r=>r.bottom));
 return {top,left,right,bottom,width:right-left,height:bottom-top,first:found[0]};
}
