import Link from 'next/link';
import {Fragment,type ReactNode} from 'react';

/**
 * A small Markdown renderer for TradeData's legal documents. It builds React elements only:
 * raw HTML in the source is shown as text (React escapes it), never injected. Links are limited
 * to http(s), mailto and site paths; links to tradingdata.tech become in-site links.
 */

export type Block=
 |{type:'heading';level:1|2|3|4|5|6;text:string}
 |{type:'paragraph';lines:string[]}
 |{type:'list';ordered:boolean;start:number;items:string[][]}
 |{type:'quote';blocks:Block[]}
 |{type:'table';header:string[];rows:string[][]}
 |{type:'rule'};

const HEADING=/^(#{1,6})\s+(.*?)\s*#*\s*$/,BULLET=/^\s{0,3}[-*+]\s+(.*)$/,NUMBERED=/^\s{0,3}(\d{1,9})[.)]\s+(.*)$/,RULE=/^\s{0,3}([-*_])(\s*\1){2,}\s*$/,QUOTE=/^\s{0,3}>\s?(.*)$/,TABLE_SEP=/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const cells=(line:string)=>line.trim().replace(/^\|/,'').replace(/(?<!\\)\|$/,'').split(/(?<!\\)\|/).map(c=>c.trim());

export function parseMarkdown(source:string):Block[]{
 const lines=source.replace(/\r\n?/g,'\n').split('\n'),blocks:Block[]=[];
 let i=0;
 const blank=(l:string)=>l.trim()==='';
 while(i<lines.length){
  const line=lines[i];
  if(blank(line)){i++;continue;}
  const h=HEADING.exec(line);
  if(h){blocks.push({type:'heading',level:h[1].length as 1,text:h[2]});i++;continue;}
  if(RULE.test(line)){blocks.push({type:'rule'});i++;continue;}
  if(QUOTE.test(line)){
   const inner:string[]=[];
   while(i<lines.length&&!blank(lines[i])&&(QUOTE.test(lines[i])||inner.length)){const q=QUOTE.exec(lines[i]);inner.push(q?q[1]:lines[i]);i++;}
   blocks.push({type:'quote',blocks:parseMarkdown(inner.join('\n'))});continue;
  }
  if(line.includes('|')&&i+1<lines.length&&TABLE_SEP.test(lines[i+1])){
   const header=cells(line),rows:string[][]=[];
   i+=2;
   while(i<lines.length&&!blank(lines[i])&&lines[i].includes('|')){rows.push(cells(lines[i]));i++;}
   blocks.push({type:'table',header,rows});continue;
  }
  const bullet=BULLET.exec(line),numbered=NUMBERED.exec(line);
  if(bullet||numbered){
   const ordered=!bullet,items:string[][]=[],start=numbered?Number(numbered[1]):1;
   while(i<lines.length){
    const l=lines[i],m=ordered?NUMBERED.exec(l):BULLET.exec(l);
    if(m){items.push([ordered?m[2]:m[1]]);i++;continue;}
    if(blank(l)){
     const next=lines[i+1]??'';
     if(ordered?NUMBERED.test(next):BULLET.test(next)){i++;continue;}
     if(/^\s{2,}\S/.test(next)&&items.length){items[items.length-1].push('');i++;continue;}
     break;
    }
    if(/^\s+\S/.test(l)||!(HEADING.test(l)||QUOTE.test(l)||RULE.test(l)||BULLET.test(l)||NUMBERED.test(l))){items[items.length-1].push(l.trim());i++;continue;}
    break;
   }
   blocks.push({type:'list',ordered,start,items});continue;
  }
  const para:string[]=[];
  while(i<lines.length&&!blank(lines[i])&&!HEADING.test(lines[i])&&!RULE.test(lines[i])&&!QUOTE.test(lines[i])&&!BULLET.test(lines[i])&&!NUMBERED.test(lines[i])){para.push(lines[i]);i++;}
  if(!para.length){para.push(line);i++;}
  blocks.push({type:'paragraph',lines:para});
 }
 return blocks;
}

const SITE=/^(?:https?:\/\/)?(?:www\.)?tradingdata\.tech(\/[^\s]*)?$/i;
/** Returns where a link goes, or null when it is not a safe destination. */
export function linkTarget(href:string):{internal:boolean;href:string}|null{
 const url=href.trim();
 const site=SITE.exec(url);
 if(site)return {internal:true,href:site[1]||'/'};
 if(/^\/(?!\/)/.test(url))return {internal:true,href:url};
 if(/^mailto:[^\s@]+@[^\s@]+$/i.test(url))return {internal:false,href:url};
 if(/^https?:\/\/[^\s]+$/i.test(url))return {internal:false,href:url};
 if(/^[^\s@/]+@[^\s@]+\.[a-z]{2,}$/i.test(url))return {internal:false,href:`mailto:${url}`};
 return null;
}

function LinkTo({href,children,origin}:{href:string;children:ReactNode;origin?:string}){
 const target=linkTarget(href);
 if(!target)return <>{children}</>;
 // With an origin, links to this site are full addresses (the registration notice).
 if(target.internal&&origin)return <a href={`${origin}${target.href==='/'?'':target.href}`}>{children}</a>;
 if(target.internal)return <Link href={target.href}>{children}</Link>;
 if(target.href.startsWith('mailto:'))return <a href={target.href}>{children}</a>;
 return <a href={target.href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

// Bare addresses: e-mail, http(s) URLs and tradingdata.tech paths. Trailing punctuation stays outside the link.
const AUTOLINK=/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})|(https?:\/\/[^\s<>()]+|(?:www\.)?tradingdata\.tech(?:\/[^\s<>()]*)?)/g;
function autolink(text:string,key:string,origin?:string):ReactNode[]{
 const out:ReactNode[]=[];let last=0,n=0;
 for(const m of text.matchAll(AUTOLINK)){
  let value=m[0];const trail=/[.,;:!?'"»)\]]+$/.exec(value)?.[0]??'';
  if(trail)value=value.slice(0,-trail.length);
  if(!value)continue;
  if(m.index>last)out.push(text.slice(last,m.index));
  out.push(<LinkTo key={`${key}a${n++}`} href={value} origin={origin}>{value}</LinkTo>);
  last=m.index+value.length;
 }
 if(last<text.length)out.push(text.slice(last));
 return out;
}

/** Inline Markdown: escapes, code, links, bold, italics and bare links. */
export function renderInline(text:string,key='i',origin?:string):ReactNode[]{
 const out:ReactNode[]=[];let buffer='',i=0,n=0;
 const flush=()=>{if(buffer){out.push(...autolink(buffer,`${key}t${n++}`,origin));buffer='';}};
 while(i<text.length){
  const ch=text[i],rest=text.slice(i);
  if(ch==='\\'&&i+1<text.length&&/[\\`*_{}[\]()#+\-.!|<>~]/.test(text[i+1])){buffer+=text[i+1];i+=2;continue;}
  if(ch==='`'){const end=text.indexOf('`',i+1);if(end>i){flush();out.push(<code key={`${key}c${n++}`}>{text.slice(i+1,end)}</code>);i=end+1;continue;}}
  if(ch==='['){
   const m=/^\[((?:\\.|[^\]\\])+)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/.exec(rest);
   if(m){flush();out.push(<LinkTo key={`${key}l${n++}`} href={m[2]} origin={origin}>{renderInline(m[1],`${key}l${n}`,origin)}</LinkTo>);i+=m[0].length;continue;}
  }
  if(ch==='<'){const m=/^<((?:https?:\/\/|mailto:)[^\s>]+|[^\s@>]+@[^\s>]+)>/.exec(rest);if(m){flush();out.push(<LinkTo key={`${key}u${n++}`} href={m[1]} origin={origin}>{m[1].replace(/^mailto:/,'')}</LinkTo>);i+=m[0].length;continue;}}
  if((ch==='*'||ch==='_')&&text[i+1]===ch){
   const end=text.indexOf(ch+ch,i+2);
   if(end>i+2&&!/\s/.test(text[i+2])){flush();out.push(<strong key={`${key}b${n++}`}>{renderInline(text.slice(i+2,end),`${key}b${n}`,origin)}</strong>);i=end+2;continue;}
  }
  if(ch==='*'||(ch==='_'&&!/\w/.test(text[i-1]??''))){
   let end=i+1;
   while(end<text.length&&!(text[end]===ch&&text[end+1]!==ch&&text[end-1]!=='\\'&&(ch==='*'||!/\w/.test(text[end+1]??''))))end++;
   if(end<text.length&&end>i+1&&!/\s/.test(text[i+1])){flush();out.push(<em key={`${key}e${n++}`}>{renderInline(text.slice(i+1,end),`${key}e${n}`,origin)}</em>);i=end+1;continue;}
  }
  buffer+=ch;i++;
 }
 flush();
 return out;
}

function renderLines(lines:string[],key:string,origin?:string){
 // A line ending in two spaces or a backslash is a hard break; other lines join with a space.
 return lines.map((line,index)=>{
  const hard=/( {2,}|\\)$/.test(line),text=line.replace(/( {2,}|\\)$/,'').trim();
  return <Fragment key={`${key}-${index}`}>{renderInline(text,`${key}-${index}`,origin)}{index<lines.length-1?(hard?<br/>:' '):null}</Fragment>;
 });
}

function renderBlock(block:Block,key:string):ReactNode{
 switch(block.type){
  case 'heading':{const H=`h${block.level}` as const;return <H key={key}>{renderInline(block.text,key)}</H>;}
  case 'paragraph':return <p key={key}>{renderLines(block.lines,key)}</p>;
  case 'rule':return <hr key={key}/>;
  case 'quote':return <blockquote key={key}>{block.blocks.map((b,i)=>renderBlock(b,`${key}.${i}`))}</blockquote>;
  case 'table':return <div key={key} className="legal-table"><table><thead><tr>{block.header.map((c,i)=><th key={i} scope="col">{renderInline(c,`${key}h${i}`)}</th>)}</tr></thead><tbody>{block.rows.map((row,r)=><tr key={r}>{block.header.map((_,c)=><td key={c}>{renderInline(row[c]??'',`${key}r${r}c${c}`)}</td>)}</tr>)}</tbody></table></div>;
  case 'list':{
   const items=block.items.map((lines,i)=>{
    const parts:string[][]=[[]];
    for(const l of lines){if(l==='')parts.push([]);else parts[parts.length-1].push(l);}
    const filled=parts.filter(p=>p.length);
    return <li key={i}>{filled.length>1?filled.map((p,j)=><p key={j}>{renderLines(p,`${key}i${i}p${j}`)}</p>):renderLines(filled[0]??[],`${key}i${i}`)}</li>;
   });
   return block.ordered?<ol key={key} start={block.start===1?undefined:block.start}>{items}</ol>:<ul key={key}>{items}</ul>;
  }
 }
}

/** With `promoteHeadings`, the document's top heading level becomes h1 (the source files start at ##); the text is untouched. */
export function Markdown({source,promoteHeadings=false}:{source:string;promoteHeadings?:boolean}){
 let blocks=parseMarkdown(source);
 if(promoteHeadings){
  const top=Math.min(...blocks.map(b=>b.type==='heading'?b.level:7));
  if(top>1&&top<7)blocks=blocks.map(b=>b.type==='heading'?{...b,level:(b.level-top+1) as 1}:b);
 }
 return <>{blocks.map((block,i)=>renderBlock(block,`b${i}`))}</>;
}

/** The first quoted paragraph of a document, rendered without the document's heading. */
export function QuotedParagraph({source,origin}:{source:string;origin?:string}){
 const blocks=parseMarkdown(source),quote=blocks.find(b=>b.type==='quote');
 // The quoted paragraph; a document without a quote uses its first paragraph (never its heading).
 const para=(quote&&quote.type==='quote'?quote.blocks:blocks).find(b=>b.type==='paragraph');
 if(!para||para.type!=='paragraph')throw new Error('The simplified notice has no quoted paragraph.');
 return <>{renderLines(para.lines,'notice',origin)}</>;
}
