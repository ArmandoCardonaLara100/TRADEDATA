import {after} from 'next/server';
import {z} from 'zod';
import {handle,HttpError,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {createReportExport,finishReportExport,journalReportData,ownEvidenceImage} from '@/lib/server/repository';
import {recordAnalyticsEvent} from '@/lib/server/analytics';
import {buildUnits} from '@/lib/analytics/multi-account';
import {allEvidencePaths} from '@/lib/evidence';
import {estimatePages,monthsBetween,reportFileName,reportOptionsSchema,runsInBackground,type ReportCounts} from '@/lib/report/journal-model';
import {renderJournalPdf} from '@/lib/report/journal-pdf';
export const runtime='nodejs';
export const maxDuration=300;

const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Counts for the export window's preview: pages and size are estimated from these. */
export const GET=(request:Request)=>handle(async()=>{
 const user=await requireUser(),p=new URL(request.url).searchParams;
 const q=z.object({scope:z.string().min(1).max(120),from:day,to:day,countBy:z.enum(['idea','execution']).default('idea')}).safeParse(Object.fromEntries(p));
 if(!q.success||q.data.from>q.data.to)throw new HttpError(422,'Choose a valid period.');
 const d=await journalReportData(user.id,{...q.data,sessions:true,funded:false});
 const units=buildUnits(d.trades,new Map(d.accounts.map(a=>[a.id,a])),d.countBy);
 const counts:ReportCounts={units:units.length,trades:units.length,months:monthsBetween(q.data.from,q.data.to),sessions:d.sessions.length,
  screenshots:new Set(d.trades.flatMap(t=>allEvidencePaths(t))).size,fundedAccounts:d.fundedCount,hasSimulation:false};
 return Response.json({counts,accounts:d.accounts.map(a=>({id:a.id,name:a.name})),undated:d.undated});
});

/** Builds the PDF. Small reports come back right away; big ones are built in the background. */
export const POST=(request:Request)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser();
 const parsed=reportOptionsSchema.safeParse(await readJson(request));
 if(!parsed.success)throw new HttpError(422,parsed.error.issues[0]?.message||'Check the export options.');
 const o=parsed.data;
 const data=await journalReportData(user.id,{scope:o.scope,from:o.from,to:o.to,countBy:o.countBy,sessions:o.sections.includes('sessions'),funded:o.sections.includes('funded')});
 const units=buildUnits(data.trades,new Map(data.accounts.map(a=>[a.id,a])),data.countBy);
 const counts:ReportCounts={units:units.length,trades:units.length,months:monthsBetween(o.from,o.to),sessions:data.sessions.length,screenshots:0,fundedAccounts:data.funded.length,hasSimulation:Boolean(o.simulation)};
 const fileName=reportFileName(o.from,o.to),images=(path:string)=>ownEvidenceImage(user.id,path);
 if(runsInBackground(estimatePages(o.sections,counts),o.sections,o.screenshots)){
  const id=await createReportExport(user.id,fileName);
  after(async()=>{
   try{const {pdf,pages}=await renderJournalPdf({options:o,data,images});if(await finishReportExport(user.id,id,pdf,pages))await recordAnalyticsEvent('overview','pdf_exported');}
   catch{await finishReportExport(user.id,id,null,0).catch(()=>{});}
  });
  return Response.json({exportId:id,status:'pending'},{status:202});
 }
 const {pdf,pages}=await renderJournalPdf({options:o,data,images});
 after(()=>recordAnalyticsEvent('overview','pdf_exported'));
 return new Response(new Uint8Array(pdf),{headers:{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${fileName}"`,'Content-Length':String(pdf.length),
  'X-Report-Pages':String(pages),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
});
