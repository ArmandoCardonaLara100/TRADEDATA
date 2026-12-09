/**
 * A trading session as plain text lines, for the PDF. Uses the format snapshot the
 * session was created with (or the original format for sessions saved before
 * formats existed), so old sessions keep their own questions.
 */
import {legacyTemplate,type AnswerValue,type Block,type InstrumentAnswer} from '@/lib/session-templates';
import {localizeTemplateText} from '@/lib/template-i18n';
import type {SessionInstrument,TradingSession} from '@/types/trading';

export type Line={kind:'heading';text:string}|{kind:'item';label:string;value:string};
type T=(key:string)=>string;

const instrumentLine=(i:Pick<SessionInstrument,'symbol'|'levels'|'note'|'imagePath'>&{bias:string|null},t:T)=>
 [i.symbol,i.bias?t(`session.bias.${i.bias}`):'',i.note||'',i.levels||'',i.imagePath?`(${t('report.pdf.photo')})`:''].filter(Boolean).join(' — ');

function fieldText(b:Block,v:AnswerValue,lang:'en'|'es',t:T):string{
 const tx=(s:string)=>localizeTemplateText(s,lang);
 if(v===null||v===undefined||v==='')return '';
 switch(b.type){
  case 'yes_no':return v===true?t('report.pdf.yes'):v===false?t('report.pdf.no'):'';
  case 'rating':return `${v}/5`;
  case 'select':return tx(String(v));
  case 'multi':case 'checklist':return Array.isArray(v)?(v as string[]).map(tx).join(' · '):'';
  case 'markets':return Array.isArray(v)?(v as string[]).map(m=>t(`session.market.${m}`)).join(' · '):'';
  case 'instruments':return Array.isArray(v)?(v as InstrumentAnswer[]).map(i=>instrumentLine(i,t)).join('\n'):'';
  case 'image':return t('report.pdf.photo');
  case 'media':return String(v).startsWith('https://')?String(v):t('report.pdf.photo');
  default:return typeof v==='object'?'':String(v);
 }
}

/** Lines for one part of a session ('pre' = before trading, 'post' = after closing). */
export function sessionLines(s:TradingSession,stage:'pre'|'post',lang:'en'|'es',t:T):Line[]{
 const blocks=(s.template??legacyTemplate(lang))[stage],answers=(stage==='pre'?s.preAnswers:s.postAnswers)||{},tx=(x:string)=>localizeTemplateText(x,lang);
 const out:Line[]=[];
 for(const b of blocks){
  if(b.kind==='section'){out.push({kind:'heading',text:tx(b.label)});continue;}
  let value='';
  switch(b.kind){
   case 'markets':value=s.markets.map(m=>t(`session.market.${m}`)).join(' · ');break;
   case 'state':value=(['rest','focus','emotional'] as const).filter(k=>s[k]!==null).map(k=>`${t(`session.${k}`)} ${s[k]}/5`).join(' · ');break;
   case 'instruments':value=s.instruments.map(i=>instrumentLine(i,t)).join('\n');break;
   case 'notes':value=s.notes;break;
   case 'scenarios':value=s.scenarios;break;
   case 'screenshot':value=s.hasScreenshot?t('report.pdf.photo'):'';break;
   case 'followed_plan':value=s.followedPlan?t(`session.followed.${s.followedPlan}`):'';break;
   case 'execution':value=s.executionRating?`${s.executionRating}/5`:'';break;
   case 'went_well':value=s.wentWell;break;
   case 'to_improve':value=s.toImprove;break;
   case 'lesson':value=s.lesson||'';break;
   case 'summary':case 'rules_broken':continue;
   case 'bias_review':{const v=(answers[b.id]&&typeof answers[b.id]==='object'&&!Array.isArray(answers[b.id])?answers[b.id]:{}) as Record<string,string>;
    value=Object.entries(v).map(([symbol,a])=>`${symbol}: ${t(`templates.bias.${a}`)}`).join(' · ');break;}
   case 'field':value=fieldText(b,answers[b.id]??null,lang,t);break;
  }
  out.push({kind:'item',label:tx(b.label),value:value.trim()||'—'});
 }
 return out;
}
