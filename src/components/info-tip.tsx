'use client';
import {useCallback,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Info} from 'lucide-react';

/**
 * The (i) next to a metric: a definition (optionally under a short title; line breaks are kept) and, optionally, a short example. Opens on hover, keyboard
 * focus and tap (tap again, Esc or a tap outside closes it). Rendered at the end of <body>, placed
 * inside the viewport, so a card or panel never clips it.
 */
export function InfoTip({label,text,example,title,trigger,className='info-tip'}:{label:string;text:string;example?:string;title?:string;trigger?:ReactNode;className?:string}){
 const id=useId(),button=useRef<HTMLButtonElement>(null);
 const [open,setOpen]=useState(false),[pinned,setPinned]=useState(false),[pos,setPos]=useState<{top:number;left:number;above:boolean;width:number}|null>(null);
 const place=useCallback(()=>{const r=button.current?.getBoundingClientRect();if(!r)return;
  const width=Math.min(300,window.innerWidth-24),left=Math.max(12,Math.min(window.innerWidth-width-12,r.left+r.width/2-width/2));
  const above=r.bottom+160>window.innerHeight&&r.top>180;setPos({top:above?r.top-8:r.bottom+8,left,above,width});},[]);
 const show=()=>{place();setOpen(true);};
 const hide=useCallback(()=>{setOpen(false);setPinned(false);},[]);
 useEffect(()=>{if(!open)return;
  const away=(e:Event)=>{const target=e.target as Node;if(!button.current?.contains(target)&&!document.getElementById(id)?.contains(target))hide();};
  const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){hide();button.current?.focus();}};
  window.addEventListener('pointerdown',away);window.addEventListener('keydown',esc);window.addEventListener('scroll',place,true);window.addEventListener('resize',place);
  return ()=>{window.removeEventListener('pointerdown',away);window.removeEventListener('keydown',esc);window.removeEventListener('scroll',place,true);window.removeEventListener('resize',place);};
 },[open,hide,place,id]);
 return <>
  <button ref={button} type="button" className={className} aria-label={label} aria-describedby={open?id:undefined} aria-expanded={open}
   onMouseEnter={show} onMouseLeave={()=>{if(!pinned)setOpen(false);}} onFocus={show} onBlur={()=>{if(!pinned)setOpen(false);}}
   onClick={e=>{e.preventDefault();e.stopPropagation();if(pinned){hide();}else{show();setPinned(true);}}}>{trigger??<Info size={13} aria-hidden="true"/>}</button>
  {open&&pos&&typeof document!=='undefined'&&createPortal(<span id={id} role="tooltip" className={`info-pop${pos.above?' above':''}`} style={{top:pos.top,left:pos.left,width:pos.width}}>
   {title&&<strong className="info-pop-title">{title}</strong>}<span className="info-pop-text">{text}</span>{example&&<span className="info-pop-example">{example}</span>}</span>,document.body)}
 </>;
}
