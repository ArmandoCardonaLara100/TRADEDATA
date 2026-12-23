import {fill} from '../message-format';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import {accountBreakdown,buildUnits,combinedCurve,summarizeScope,type Unit} from '@/lib/analytics/multi-account';
import {groupUnits,toInsightUnit,type GroupBy,type GroupStats} from '@/lib/analytics/what-works';
import {rSource} from '@/lib/analytics/r-multiple';
import {axisPercent,money,number,percent,signedMoney} from '@/lib/format';
import {journalMessages} from '@/lib/journal-messages';
import {sessionMessages} from '@/lib/session-messages';
import {whatWorksMessages} from '@/lib/what-works-messages';
import {guideMessages} from '@/lib/guide-messages';
import {tradeUpdateMessages} from '@/lib/trade-update-messages';
import {reportMessages} from '@/lib/report-messages';
import {stageMessages} from '@/lib/stage-messages';
import {stagePhase} from '@/lib/analytics/stages';
import {localizeTemplateText} from '@/lib/template-i18n';
import {allEvidencePaths} from '@/lib/evidence';
import type {AccountStage,SessionSummary,Trade,TradingAccount,Withdrawal} from '@/types/trading';
import {JOURNAL_ROWS_PER_PAGE,MAX_DETAIL_TRADES,MAX_SCREENSHOTS,type ReportOptions,type SectionKey} from './journal-model';
import {sessionLines} from './session-text';

export interface JournalReportData{
 accounts:TradingAccount[];trades:Trade[];lifetime:Trade[];sessions:SessionSummary[];
 funded:{account:TradingAccount;stages:AccountStage[];withdrawals:Withdrawal[]}[];countBy:'idea'|'execution';
}
type Images=(path:string)=>Promise<Uint8Array|null>;

const PALETTES={
 light:{bg:'#FFFFFF',ink:'#182131',muted:'#66748C',faint:'#93A0B4',line:'#DCE4F0',soft:'#F4F7FB',accent:'#3677F5',accentSoft:'#E6EEFE',green:'#0A8866',greenSoft:'#E6F5EF',red:'#C34657',redSoft:'#FBEBEE'},
 dark:{bg:'#0B0F17',ink:'#E8EDF5',muted:'#9AA6B8',faint:'#6F7B8F',line:'#263042',soft:'#131A26',accent:'#5B8DFF',accentSoft:'#18233A',green:'#2FBF8A',greenSoft:'#10271F',red:'#F0606F',redSoft:'#2C1519'},
};

/** Standard PDF fonts only cover Western European text: map the few common symbols, drop the rest. */
export function pdfText(value:string){
 return value.replace(/−/g,'-').replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/→/g,'->').replace(/≈/g,'~').replace(/…/g,'...')
  .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF€•—–™]/g,'');
}

/** Builds the PDF. Every figure comes from the same analytics the app uses. */
export async function renderJournalPdf({options:o,data,images,generatedAt=new Date(),compress=true}:{options:ReportOptions;data:JournalReportData;images:Images;generatedAt?:Date;compress?:boolean}):Promise<{pdf:Buffer;pages:number}>{
 const lang=o.language,locale=lang==='es'?'es-MX':'en-US',P=PALETTES[o.look];
 const dict:Record<string,string>={...journalMessages[lang],...sessionMessages[lang],...whatWorksMessages[lang],...guideMessages[lang],...tradeUpdateMessages[lang],...stageMessages[lang],...reportMessages[lang]};
 const t=(k:string)=>dict[k]??k,f=(k:string,v:Record<string,string|number>)=>fill(t(k),v);
 const {accounts,trades,lifetime,countBy}=data,byId=new Map(accounts.map(a=>[a.id,a]));
 const currency=accounts.length&&accounts.every(a=>a.currency===accounts[0].currency)?accounts[0].currency:'USD';
 const units=buildUnits(trades,byId,countBy),summary=summarizeScope(trades,accounts,countBy);
 const longDate=(d:string)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`));
 const periodText=`${longDate(o.from)} – ${longDate(o.to)}`,accountsText=accounts.map(a=>a.name).join(', ')||'—';

 const doc=new PDFDocument({size:o.pageSize==='a4'?'A4':'LETTER',margin:0,bufferPages:true,autoFirstPage:false,compress,
  info:{Title:pdfText(`TRADEDATA — ${t('report.pdf.journalTitle')} — ${periodText}`),Author:'TRADEDATA',Subject:pdfText(accountsText),Creator:'tradingdata.tech'}});
 const chunks:Buffer[]=[];doc.on('data',(c:Buffer)=>chunks.push(c));
 const done=new Promise<Buffer>((resolve,reject)=>{doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
 doc.on('pageAdded',()=>{if(o.look==='dark')doc.save().rect(0,0,doc.page.width,doc.page.height).fill(P.bg).restore();});
 doc.addPage();
 const X=42,W=doc.page.width-84,TOP=92,BOTTOM=doc.page.height-62;
 let y=TOP,first=true;

 // ---- Drawing helpers ----
 const font=(bold:boolean,size:number,color=P.ink)=>doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(size).fillColor(color);
 // Single-line text is cut with an ellipsis instead of wrapping (pdfkit needs a height for that).
 const text=(s:string,x:number,top:number,opts:PDFKit.Mixins.TextOptions={})=>doc.text(pdfText(s),x,top,opts.lineBreak===false?{ellipsis:true,...opts,height:doc.currentLineHeight(true)}:opts);
 const height=(s:string,w:number)=>doc.heightOfString(pdfText(s),{width:w});
 const newPage=()=>{doc.addPage();y=TOP;};
 const ensure=(h:number)=>{if(y+h>BOTTOM)newPage();};
 const section=(title:string,subtitle?:string)=>{if(!first)newPage();first=false;font(true,20).text(pdfText(title),X,y);y+=28;if(subtitle){font(false,9,P.muted);text(subtitle,X,y,{width:W});y+=height(subtitle,W)+6;}y+=8;};
 const noData=(hint?:string)=>{font(false,11,P.muted);text(t('report.pdf.noData'),X,y);y+=20;if(hint){font(false,9,P.faint);text(hint,X,y,{width:W});y+=height(hint,W)+6;}};
 const fmtUsd=(v:number|null,cur=currency)=>v===null?'—':signedMoney(v,cur);
 const fmtR=(r:number|null)=>r===null?'—':`${r>0?'+':''}${number(r,2,2)}R`;
 const result=(usd:number|null,r:number|null,cur=currency)=>o.units==='usd'?fmtUsd(usd,cur):o.units==='r'?fmtR(r):`${fmtUsd(usd,cur)} · ${fmtR(r)}`;
 const tone=(usd:number|null,r:number|null)=>{const v=o.units==='r'?r:usd;return v===null||v===0?P.ink:v>0?P.green:P.red;};
 const card=(label:string,value:string,detail:string,x:number,top:number,w:number,color=P.ink)=>{
  doc.roundedRect(x,top,w,70,8).fill(P.soft);font(false,8.5,P.muted);text(label,x+12,top+11,{width:w-24,lineBreak:false,ellipsis:true});
  // Long values shrink to fit on one line.
  let size=15;doc.font('Helvetica-Bold');while(size>9&&doc.fontSize(size).widthOfString(pdfText(value))>w-24)size-=.5;
  font(true,size,color);text(value,x+12,top+27+(15-size)/2,{width:w-24,lineBreak:false,ellipsis:true});
  if(detail){font(false,8,P.faint);text(detail,x+12,top+50,{width:w-24,lineBreak:false,ellipsis:true});}
 };
 /** A table with a header row, repeated on each new page. */
 const table=(cols:{label:string;w:number;align?:'left'|'right'}[],rows:{cells:string[];colors?:(string|undefined)[]}[],rowH=20)=>{
  const xs=cols.reduce<number[]>((acc,c,i)=>[...acc,(acc[i]??X)+c.w],[X]);
  const head=()=>{doc.rect(X,y,W,20).fill(P.soft);cols.forEach((c,i)=>{font(true,7.5,P.muted);text(c.label.toUpperCase(),xs[i]+5,y+7,{width:c.w-10,align:c.align,lineBreak:false,ellipsis:true});});y+=20;};
  ensure(20+rowH);head();
  for(const row of rows){
   if(y+rowH>BOTTOM){newPage();head();}
   row.cells.forEach((cell,i)=>{font(i===0&&cols[0].label!=='#',8,row.colors?.[i]??P.ink);text(cell,xs[i]+5,y+(rowH-9)/2,{width:cols[i].w-10,align:cols[i].align,lineBreak:false,ellipsis:true});});
   doc.moveTo(X,y+rowH).lineTo(X+W,y+rowH).lineWidth(.5).strokeColor(P.line).stroke();y+=rowH;
  }
  y+=12;
 };
 /** Vector line chart of cumulative values. */
 const lineChart=(title:string,values:number[],h=190,suffix:(v:number)=>string=v=>number(v,2))=>{
  ensure(h+26);font(true,10);text(title,X,y);y+=16;
  const top=y,left=X+44,w=W-48,min=Math.min(0,...values),max=Math.max(0,...values),span=max-min||1;
  const yOf=(v:number)=>top+h-((v-min)/span)*h;
  for(let i=0;i<=4;i++){const v=min+span*i/4,gy=yOf(v);doc.moveTo(left,gy).lineTo(left+w,gy).lineWidth(.5).strokeColor(P.line).stroke();font(false,7,P.faint);text(suffix(v),X,gy-4,{width:40,align:'right',lineBreak:false});}
  doc.moveTo(left,yOf(0)).lineTo(left+w,yOf(0)).lineWidth(.8).strokeColor(P.faint).stroke();
  if(values.length>1){doc.moveTo(left,yOf(values[0]));values.forEach((v,i)=>doc.lineTo(left+(i/(values.length-1))*w,yOf(v)));doc.lineWidth(1.6).strokeColor(P.accent).stroke();}
  y=top+h+16;
 };

 const sections=new Set<SectionKey>(o.sections);
 const accountName=(ids:string[])=>ids.map(id=>byId.get(id)?.name??'').filter(Boolean).join(', ');

 // ---- Cover and summary ----
 if(sections.has('cover')){
  first=false;
  font(true,9,P.accent);text(t('report.pdf.journalTitle').toUpperCase(),X,y,{characterSpacing:1.5});y+=18;
  font(true,26);text(periodText,X,y,{width:W});y+=36;
  font(false,10,P.muted);text(`${t('report.pdf.accounts')}: ${accountsText}`,X,y,{width:W});y+=height(accountsText,W)+18;
  const col=(W-24)/3,pos=sum(units.filter(u=>u.usd>0).map(u=>u.usd)),neg=Math.abs(sum(units.filter(u=>u.usd<0).map(u=>u.usd)));
  card(t('report.pdf.net'),result(summary.net.usd,summary.net.r),summary.net.pct===null?'':percent(summary.net.pct),X,y,col,tone(summary.net.usd,summary.net.r));
  card(t('report.pdf.trades'),String(summary.units),f('report.pdf.winsLosses',{wins:summary.wins,losses:summary.losses,be:summary.breakEven}),X+col+12,y,col);
  card(t('report.pdf.winRate'),summary.winRate===null?'—':percent(summary.winRate*100,1),'',X+2*(col+12),y,col);y+=82;
  card(t('report.pdf.expectancy'),result(summary.expectancy.usd,summary.expectancy.r),'',X,y,col);
  card(t('report.pdf.profitFactor'),neg>0?number(pos/neg,2,2):'—','',X+col+12,y,col);
  card(t('report.pdf.accounts'),String(accounts.length),'',X+2*(col+12),y,col);y+=92;
  if(!units.length)noData();
  font(true,12);text(t('report.pdf.byAccount'),X,y);y+=20;
  table([{label:t('report.pdf.account'),w:W*.34},{label:t('report.pdf.ops'),w:W*.1,align:'right'},{label:t('report.pdf.winRate'),w:W*.14,align:'right'},{label:t('report.pdf.result'),w:W*.24,align:'right'},{label:t('report.pdf.balance'),w:W*.18,align:'right'}],
   accounts.map(a=>{const b=accountBreakdown(trades,a,lifetime);return {cells:[a.name,String(b.ops),b.winRate===null?'—':percent(b.winRate*100,1),result(b.net.usd,b.net.r,a.currency),money(b.balance,a.currency)],colors:[undefined,undefined,undefined,tone(b.net.usd,b.net.r)]};}));
 }

 // ---- Overview: combined curve ----
 if(sections.has('overview')){
  section(t('report.section.overview'),t('report.section.overviewText'));
  const col=(W-36)/4;
  card(t('report.pdf.net'),fmtUsd(summary.net.usd),'',X,y,col,tone(summary.net.usd,null));
  card(t('report.pdf.curveR'),fmtR(summary.net.r),'',X+col+12,y,col,tone(null,summary.net.r));
  card(t('report.pdf.winRate'),summary.winRate===null?'—':percent(summary.winRate*100,1),'',X+2*(col+12),y,col);
  card(t('report.pdf.expectancy'),result(summary.expectancy.usd,summary.expectancy.r),'',X+3*(col+12),y,col);y+=90;
  if(!units.length)noData();
  else{
   const curve=combinedCurve(trades,accounts,countBy);
   if(o.units!=='r')lineChart(`${t('report.pdf.curve')} · ${t('report.pdf.curveUsd')}`,curve.map(p=>p.values.total.usd),o.units==='both'?170:260,v=>money(v,currency).replace(/\.\d+$/,''));
   if(o.units!=='usd')lineChart(`${t('report.pdf.curve')} · ${t('report.pdf.curveR')}`,curve.map(p=>p.values.total.r),o.units==='both'?170:260,v=>`${number(v,1)}R`);
  }
 }

 // ---- Trading journal: every trade in one table ----
 const unitLabel=(u:Unit)=>{const e=u.executions[0];return {date:`${u.date??''} ${u.tradeTime?.slice(0,5)??''}`.trim(),symbol:e.symbol||'—',side:e.direction==='long'?t('report.pdf.long'):e.direction==='short'?t('report.pdf.short'):'—'};};
 if(sections.has('journal')){
  section(t('report.section.journal'),t('report.section.journalText'));
  if(!units.length)noData();
  else table([{label:'#',w:W*.05},{label:t('report.pdf.date'),w:W*.14},{label:t('report.pdf.instrument'),w:W*.12},{label:t('report.pdf.side'),w:W*.08},{label:t('report.pdf.account'),w:W*.16},{label:t('report.pdf.result'),w:W*.2,align:'right'},{label:t('report.pdf.setup'),w:W*.25}],
   units.map((u,i)=>{const l=unitLabel(u),e=u.executions[0];return {cells:[String(i+1),l.date,l.symbol,l.side,accountName(u.accountIds),result(u.usd,u.r),[e.strategy,e.setupGrade].filter(Boolean).join(' · ')||'—'],colors:[P.muted,undefined,undefined,undefined,P.muted,tone(u.usd,u.r)]};}),
   Math.floor((BOTTOM-TOP-20)/(JOURNAL_ROWS_PER_PAGE+1)));
 }

 // ---- Trade details: one page per trade, with notes and screenshots ----
 if(sections.has('details')){
  let shots=0,skipped=0;
  if(!units.length){section(t('report.section.details'));noData();}
  for(const [i,u] of units.slice(0,MAX_DETAIL_TRADES).entries()){
   const l=unitLabel(u),e=u.executions[0];
   section(`${f('report.pdf.tradeN',{n:i+1})} · ${l.symbol} · ${l.side}`,`${l.date} · ${accountName(u.accountIds)}`);
   font(true,22,tone(u.usd,u.r));text(result(u.usd,u.r),X,y);y+=32;
   const sources=u.executions.map(x=>rSource(x,byId.get(x.accountId)!));
   if(o.units!=='usd'&&sources.includes('none')){font(false,8.5,P.muted);text(t('report.pdf.rMissing'),X,y);y+=14;}
   else if(o.units!=='usd'&&sources.includes('default')){font(false,8.5,P.muted);text(t('report.pdf.rEstimated'),X,y);y+=14;}
   y+=6;
   const fields:[string,string][]=[[t('report.pdf.entry'),e.entryPrice??''],[t('report.pdf.stop'),e.stopPrice??''],[t('report.pdf.target'),e.targetPrice??''],[t('report.pdf.exit'),e.exitPrice??''],
    [t('report.pdf.size'),u.executions.map(x=>x.lots).filter(Boolean).join(' / ')],[t('report.pdf.strategy'),e.strategy],[t('report.pdf.grade'),e.setupGrade],
    [t('report.pdf.mindset'),e.mindset?t(`journal.mindset.${e.mindset}`):''],[t('report.pdf.session'),e.session],[t('report.pdf.tags'),e.tags]];
   const shown=fields.filter(([,v])=>v&&String(v).trim()),cw=W/4;
   shown.forEach(([k,v],n)=>{const cx=X+(n%4)*cw,cy=y+Math.floor(n/4)*34;font(false,7.5,P.muted);text(k.toUpperCase(),cx,cy,{width:cw-8,lineBreak:false});font(true,10);text(String(v),cx,cy+11,{width:cw-8,lineBreak:false,ellipsis:true});});
   y+=Math.ceil(shown.length/4)*34+8;
   const notes=[...new Set(u.executions.map(x=>x.notes.trim()).filter(Boolean))],feelings=[...new Set(u.executions.map(x=>x.feelings.trim()).filter(Boolean))];
   for(const [label,list] of [[t('report.pdf.notes'),notes],[t('report.pdf.feelings'),feelings]] as const){
    if(!list.length)continue;ensure(40);font(true,10);text(label,X,y);y+=15;
    for(const n of list){font(false,10);const h=height(n,W);if(y+h>BOTTOM){newPage();}text(n,X,y,{width:W});y=doc.y+8;}
   }
   const links=[...new Set(u.executions.flatMap(x=>[x.evidenceUrl,...(x.additionalEvidenceUrls||[])]).filter(Boolean))];
   if(links.length){ensure(30);font(true,10);text(t('report.pdf.links'),X,y);y+=15;for(const url of links){font(false,9,P.accent);text(url,X,y,{width:W,link:url,underline:true,lineBreak:false,ellipsis:true});y+=14;}y+=4;}
   if(o.screenshots){
    const paths=[...new Set(u.executions.flatMap(x=>allEvidencePaths(x)))];
    if(paths.length){ensure(40);font(true,10);text(t('report.pdf.screenshots'),X,y);y+=16;}
    for(const path of paths){
     if(shots>=MAX_SCREENSHOTS){skipped++;continue;}
     const raw=await images(path).catch(()=>null);
     const jpeg=raw?await sharp(raw,{failOn:'none'}).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:80}).toBuffer().catch(()=>null):null;
     if(!jpeg){font(false,9,P.muted);text(t('report.pdf.imageMissing'),X,y);y+=16;continue;}
     const meta=await sharp(jpeg).metadata(),ratio=(meta.height||1)/(meta.width||1),maxH=BOTTOM-TOP-10,w=Math.min(W,maxH/ratio),h=w*ratio;
     if(y+h>BOTTOM)newPage();
     doc.image(jpeg,X,y,{width:w,height:h});y+=h+10;shots++;
    }
   }
  }
  if(skipped){ensure(20);font(false,9,P.muted);text(f('report.pdf.moreShots',{count:skipped}),X,y);y+=16;}
 }

 // ---- Calendar: daily result, month by month ----
 if(sections.has('calendar')){
  const days=new Map<string,{usd:number;r:number|null;n:number}>();
  for(const u of units){if(!u.date)continue;const d=days.get(u.date)??{usd:0,r:null,n:0};d.usd+=u.usd;if(u.r!==null)d.r=(d.r??0)+u.r;d.n++;days.set(u.date,d);}
  const weekNames=lang==='es'?['Dom','Lun','Mar','Mié','Jue','Vie','Sáb']:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  let [cy,cm]=o.from.split('-').map(Number);const [ty,tm]=o.to.split('-').map(Number);
  while(cy<ty||(cy===ty&&cm<=tm)){
   const key=`${cy}-${String(cm).padStart(2,'0')}`,title=new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${key}-01T12:00:00Z`));
   section(`${t('report.section.calendar')} · ${title}`,t('report.pdf.calendarNote'));
   const monthDays=[...days.entries()].filter(([d])=>d.startsWith(key));
   const tot={usd:monthDays.reduce((s,[,v])=>s+v.usd,0),r:monthDays.some(([,v])=>v.r!==null)?monthDays.reduce((s,[,v])=>s+(v.r??0),0):null};
   if(monthDays.length){font(true,11,tone(tot.usd,tot.r));text(result(tot.usd,tot.r),X,TOP,{width:W,align:'right'});}
   const gap=4,cw=(W-6*gap)/7,offset=new Date(Date.UTC(cy,cm-1,1)).getUTCDay(),count=new Date(Date.UTC(cy,cm,0)).getUTCDate(),rows=Math.ceil((offset+count)/7);
   weekNames.forEach((n,i)=>{font(true,8,P.muted);text(n,X+i*(cw+gap),y,{width:cw,align:'center'});});y+=16;
   const ch=Math.min(84,(BOTTOM-y-30)/rows-gap);
   for(let d=1;d<=count;d++){
    const p=offset+d-1,cx=X+(p%7)*(cw+gap),top=y+Math.floor(p/7)*(ch+gap),date=`${key}-${String(d).padStart(2,'0')}`,v=days.get(date);
    const sign=v?(o.units==='r'?v.r??0:v.usd):0;
    doc.roundedRect(cx,top,cw,ch,5).fillAndStroke(v?(sign>0?P.greenSoft:sign<0?P.redSoft:P.soft):P.bg,P.line);
    font(true,8,P.muted);text(String(d),cx+6,top+5);
    if(v){
     const c=tone(v.usd,v.r);
     if(o.units!=='r'){font(true,8,c);text(fmtUsd(v.usd),cx+3,top+ch-(o.units==='both'?30:20),{width:cw-6,align:'center',lineBreak:false,ellipsis:true});}
     if(o.units!=='usd'){font(o.units==='r',8,c);text(fmtR(v.r),cx+3,top+ch-18,{width:cw-6,align:'center',lineBreak:false});}
    }
   }
   y+=rows*(ch+gap)+10;
   if(!monthDays.length)noData();
   if(cm===12){cy++;cm=1;}else cm++;
  }
 }

 // ---- Statistics: by instrument, session, weekday and hour ----
 if(sections.has('statistics')){
  const insight=units.map(toInsightUnit);
  const statTable=(title:string,by:GroupBy,label:(k:string)=>string)=>{
   const groups:GroupStats[]=groupUnits(insight,by,1);
   ensure(60);font(true,12);text(title,X,y);y+=20;
   if(!groups.length){noData();return;}
   const cols=[{label:'',w:W*.26},{label:t('report.pdf.trades'),w:W*.12,align:'right' as const},{label:t('report.pdf.winRate'),w:W*.14,align:'right' as const},
    ...(o.units!=='usd'?[{label:t('report.pdf.netR'),w:W*.14,align:'right' as const},{label:`${t('report.pdf.expectancy')} R`,w:W*.16,align:'right' as const}]:[]),
    ...(o.units!=='r'?[{label:t('report.pdf.netUsd'),w:W*(o.units==='usd'?.48:.18),align:'right' as const}]:[])];
   table(cols,groups.map(g=>({cells:[label(g.key),String(g.count),g.winRate===null?'—':percent(g.winRate*100,1),...(o.units!=='usd'?[fmtR(g.netR),fmtR(g.expectancy)]:[]),...(o.units!=='r'?[fmtUsd(g.netUsd)]:[])],
    colors:[undefined,undefined,undefined,...(o.units!=='usd'?[tone(null,g.netR),undefined]:[]),...(o.units!=='r'?[tone(g.netUsd,null)]:[])]})));
  };
  section(t('report.section.statistics'),t('report.section.statisticsText'));
  if(!units.length)noData();
  else{
   statTable(t('report.pdf.byInstrument'),'instrument',k=>k);statTable(t('report.pdf.bySession'),'session',k=>k);
   statTable(t('report.pdf.byWeekday'),'weekday',k=>t(`works.day.${k}`));statTable(t('report.pdf.byHour'),'hour',k=>k);
  }
 }

 // ---- Trading sessions: each one in the format version it was created with ----
 if(sections.has('sessions')){
  const list=[...data.sessions].sort((a,b)=>a.localDate.localeCompare(b.localDate)||a.startedAt.localeCompare(b.startedAt));
  if(!list.length){section(t('report.section.sessions'));noData();}
  for(const s of list){
   section(f('report.pdf.sessionOf',{date:longDate(s.localDate)}),[s.template?.name?f('report.pdf.format',{name:localizeTemplateText(s.template.name,lang)}):'',s.executions?`${t('report.pdf.trades')}: ${s.executions}`:'',s.netUsd!==null?fmtUsd(s.netUsd):''].filter(Boolean).join(' · '));
   const parts:['pre'|'post',string][]=[['pre',t('report.pdf.before')],['post',t('report.pdf.after')]];
   for(const [stage,title] of parts){
    ensure(40);doc.rect(X,y,W,22).fill(P.accentSoft);font(true,10,P.accent);text(title,X+8,y+7);y+=30;
    if(stage==='post'&&!s.endedAt){font(false,10,P.muted);text(t('report.pdf.notClosed'),X,y);y+=20;continue;}
    for(const line of sessionLines(s,stage,lang,t)){
     if(line.kind==='heading'){ensure(30);font(true,11,P.ink);text(line.text,X,y+4);y+=22;continue;}
     const h=height(line.value,W)+16;ensure(Math.min(h,60));
     font(true,9,P.muted);text(line.label,X,y,{width:W});y=doc.y+2;
     font(false,10);if(y+height(line.value,W)>BOTTOM)newPage();text(line.value,X,y,{width:W});y=doc.y+10;
    }
   }
  }
 }

 // ---- Funded accounts: phases, limits and withdrawals ----
 if(sections.has('funded')){
  if(!data.funded.length){section(t('report.section.funded'));noData();}
  for(const {account,stages,withdrawals} of data.funded){
   section(account.name,t('report.section.fundedText'));
   const active=stages.find(s=>!s.endedAt)??stages.at(-1);
   if(active){
    font(true,12);text(t('report.pdf.limits'),X,y);y+=20;
    const col=(W-36)/4,pct=(v:string|null)=>v===null?'—':percent(Number(v));
    card(t('report.pdf.profitTarget'),pct(active.profitTargetPct),'',X,y,col);card(t('report.pdf.maxLoss'),pct(active.maxLossPct),'',X+col+12,y,col);
    card(t('report.pdf.dailyLoss'),pct(active.dailyLossPct),'',X+2*(col+12),y,col);card(t('report.pdf.drawdown'),t(active.drawdownType==='trailing'?'report.pdf.trailing':'report.pdf.static'),'',X+3*(col+12),y,col);y+=90;
   }
   font(true,12);text(t('report.pdf.stages'),X,y);y+=20;
   if(!stages.length)noData();
   else table([{label:t('report.pdf.stage'),w:W*.34},{label:t('report.pdf.started'),w:W*.22},{label:t('report.pdf.ended'),w:W*.22},{label:t('report.pdf.balance'),w:W*.22,align:'right'}],
    stages.map(s=>({cells:[stagePhase(s.stage)!==null?f('stages.phase',{phase:stagePhase(s.stage)!}):t(s.stage==='funded'?'stages.funded':'stages.breached'),s.startedAt.slice(0,10),s.endedAt?s.endedAt.slice(0,10):t('report.pdf.current'),money(Number(s.startingBalance),account.currency)]})));
   font(true,12);text(t('report.pdf.withdrawals'),X,y);y+=20;
   if(!withdrawals.length){font(false,10,P.muted);text(t('report.pdf.noWithdrawals'),X,y);y+=20;}
   else table([{label:t('report.pdf.date'),w:W*.3},{label:t('report.pdf.received'),w:W*.35,align:'right'},{label:t('report.pdf.balance'),w:W*.35,align:'right'}],
    withdrawals.map(w=>({cells:[w.date,money(Number(w.amountReceived),account.currency),money(Number(w.balanceAfter),account.currency)]})));
  }
 }

 // ---- Simulador de fondeo (section key 'montecarlo' kept for saved preferences): the latest run from this browser ----
 if(sections.has('montecarlo')){
  section(t('report.section.montecarlo'),t('report.section.montecarloText'));
  const sim=o.simulation;
  if(!sim)noData(t('report.noSimulation'));
  else if('kind' in sim&&sim.kind==='funding'){
   const pc=(v:number)=>percent(v),rate=(n:number)=>percent(n/sim.paths*100);
   const rows:[string,string][]=[[t('report.pdf.fundSource'),sim.source==='trades'?f('report.pdf.fundMine',{count:sim.sampleSize}):f('report.pdf.fundManual',{win:percent(sim.winRate*100),w:number(sim.avgWinR,2),l:number(sim.avgLossR,2)})],
    [t('report.pdf.riskPerTrade'),`${number(sim.riskPct,2)}\u00a0%`],[t('report.pdf.fundPace'),`${number(sim.tradesPerDayAvg,1)} / ${number(sim.tradesPerDayMax,0)}`],
    ...sim.phases.map((p,k)=>[f('report.pdf.fundPhase',{n:k+1}),f('report.pdf.fundRules',{target:pc(p.targetPct),max:pc(p.maxLossPct),daily:p.dailyLossPct===null?t('report.pdf.fundNoDaily'):pc(p.dailyLossPct),days:p.maxDays===null?t('report.pdf.fundNoMax'):f('report.pdf.fundMaxDays',{n:p.maxDays})})] as [string,string]),
    [t('report.pdf.fundPaths'),number(sim.paths,0)]];
   const res:[string,string][]=[[t('report.pdf.fundPass'),percent(sim.pPass*100)],[t('report.pdf.fundCi'),`${percent(sim.ci[0]*100)} – ${percent(sim.ci[1]*100)}`],
    [t('report.pdf.fundDaily'),rate(sim.reasons.daily)],[t('report.pdf.fundMax'),rate(sim.reasons.max)],[t('report.pdf.fundTimeout'),rate(sim.reasons.timeout)],[t('report.pdf.unresolved'),rate(sim.reasons.unresolved)],
    [t('report.pdf.fundMedian'),sim.medianDaysToPass===null?'—':number(Math.round(sim.medianDaysToPass),0)]];
   const half=(W-20)/2,start=y;
   const kv=(title:string,list:[string,string][],x:number)=>{let yy=start;font(true,11);text(title,x,yy);yy+=18;for(const [k,v] of list){font(false,9.5,P.muted);text(k,x,yy,{width:half*.42});font(true,9.5);text(v,x+half*.42,yy,{width:half*.58,align:'right'});const used=Math.max(doc.heightOfString(v,{width:half*.58}),12);doc.moveTo(x,yy+used+3).lineTo(x+half,yy+used+3).lineWidth(.5).strokeColor(P.line).stroke();yy+=used+9;}return yy;};
   y=Math.max(kv(t('report.pdf.simInputs'),rows,X),kv(t('report.pdf.simResults'),res,X+half+20))+14;
   if(sim.fan.length>1){
    const h=Math.min(200,BOTTOM-y-40);ensure(h+30);font(true,10);text(t('report.pdf.fundFan'),X,y);y+=16;
    const all=sim.fan.flatMap(r=>[r.p5,r.p95,0]),min=Math.min(...all),max=Math.max(...all),span=max-min||1,top=y,last=sim.fan[sim.fan.length-1].day||1;
    const px=(d:number)=>X+(d/last)*W,py=(v:number)=>top+h-((v-min)/span)*h;
    doc.rect(X,top,W,h).lineWidth(.5).strokeColor(P.line).stroke();
    doc.moveTo(X,py(0)).lineTo(X+W,py(0)).lineWidth(.5).strokeColor(P.line).stroke();
    for(const [key,width,opacity] of [['p5',.8,.5],['p95',.8,.5],['p50',1.4,1]] as const){doc.moveTo(px(sim.fan[0].day),py(sim.fan[0][key]));sim.fan.forEach(r=>doc.lineTo(px(r.day),py(r[key])));doc.lineWidth(width).strokeColor(P.accent).strokeOpacity(opacity).stroke().strokeOpacity(1);}
    font(false,8,P.faint);text(axisPercent(max),X+4,top+3);text(axisPercent(min),X+4,top+h-12);
    y=top+h+10;
   }
   if(sim.ranAt){font(false,8.5,P.faint);text(f('report.pdf.simNote',{date:new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(sim.ranAt))}),X,y,{width:W});}
  }
  else{const old=sim as Exclude<typeof sim,{kind:'funding'}>;
   const i=old.input,rows:[string,string][]=[[t('report.pdf.winProbability'),percent(i.winProbability*100,1)],[t('report.pdf.rewardRisk'),number(i.rewardRisk,2)],[t('report.pdf.riskPerTrade'),percent(i.riskPercent*100)],
    [t('report.pdf.profitTarget'),percent(i.target*100)],[t('report.pdf.maxLoss'),percent(i.maxDrawdown*100)],[t('report.pdf.simAccounts'),String(i.accounts)],[t('report.pdf.simTrades'),String(i.trades)]];
   const res:[string,string][]=[[t('report.pdf.passRate'),percent(old.passRate*100,1)],[t('report.pdf.failRate'),percent(old.failRate*100,1)],[t('report.pdf.unresolved'),percent(old.unresolvedRate*100,1)],
    [t('report.pdf.medianReturn'),percent(old.medianReturn*100)],[t('report.pdf.bestReturn'),percent(old.bestReturn*100)],[t('report.pdf.worstReturn'),percent(old.worstReturn*100)],[t('report.pdf.probabilityProfit'),percent(old.probabilityProfit*100,1)],[t('report.pdf.maxDrawdown'),percent(old.maxDrawdown*100)]];
   const half=(W-20)/2,start=y;
   const kv=(title:string,list:[string,string][],x:number)=>{let yy=start;font(true,11);text(title,x,yy);yy+=18;for(const [k,v] of list){font(false,9.5,P.muted);text(k,x,yy,{width:half*.6});font(true,9.5);text(v,x+half*.6,yy,{width:half*.4,align:'right'});doc.moveTo(x,yy+15).lineTo(x+half,yy+15).lineWidth(.5).strokeColor(P.line).stroke();yy+=21;}return yy;};
   y=Math.max(kv(t('report.pdf.simInputs'),rows,X),kv(t('report.pdf.simResults'),res,X+half+20))+14;
   if(old.paths.length){
    const h=Math.min(220,BOTTOM-y-40);ensure(h+30);font(true,10);text(t('report.pdf.simPaths'),X,y);y+=16;
    const all=old.paths.flat(),min=Math.min(...all),max=Math.max(...all),span=max-min||1,top=y;
    doc.rect(X,top,W,h).lineWidth(.5).strokeColor(P.line).stroke();
    for(const path of old.paths){if(path.length<2)continue;doc.moveTo(X,top+h-((path[0]-min)/span)*h);path.forEach((v,k)=>doc.lineTo(X+(k/(path.length-1))*W,top+h-((v-min)/span)*h));doc.lineWidth(.7).strokeColor(P.accent).strokeOpacity(.45).stroke().strokeOpacity(1);}
    y=top+h+10;
   }
   if(old.ranAt){font(false,8.5,P.faint);text(f('report.pdf.simNote',{date:new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(old.ranAt))}),X,y,{width:W});}
  }
 }

 // ---- Header and footer on every page ----
 const range=doc.bufferedPageRange(),generated=new Intl.DateTimeFormat(locale,{dateStyle:'medium'}).format(generatedAt);
 for(let i=range.start;i<range.start+range.count;i++){
  doc.switchToPage(i);
  // Logo: three rising bars and the wordmark.
  [[0,9],[6,13],[12,18]].forEach(([dx,h])=>doc.rect(X+dx,40-h,4.5,h).fill(P.accent));
  font(true,12);doc.text('TRADE',X+22,27,{continued:true,lineBreak:false}).font('Helvetica').fillColor(P.muted).text('DATA',{lineBreak:false});
  font(false,8,P.muted);text(periodText,X+W*.35,24,{width:W*.65,align:'right',lineBreak:false,ellipsis:true});
  text(accountsText,X+W*.35,36,{width:W*.65,align:'right',lineBreak:false,ellipsis:true});
  doc.moveTo(X,58).lineTo(X+W,58).lineWidth(.6).strokeColor(P.line).stroke();
  doc.moveTo(X,doc.page.height-44).lineTo(X+W,doc.page.height-44).lineWidth(.6).strokeColor(P.line).stroke();
  font(false,8,P.muted);text(`${f('report.pdf.page',{n:i+1,total:range.count})} · ${f('report.pdf.generated',{date:generated})} · tradingdata.tech`,X,doc.page.height-34,{width:W,align:'center',lineBreak:false});
 }
 const pages=range.count;doc.end();
 return {pdf:await done,pages};
}
const sum=(list:number[])=>list.reduce((a,b)=>a+b,0);
