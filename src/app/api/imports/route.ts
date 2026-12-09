import {after} from 'next/server';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {createImportJob,listImports} from '@/lib/server/repository';
import {recordAnalyticsEvent} from '@/lib/server/analytics';
export const runtime='nodejs';
/** Import history (Settings → Import & Export). */
export const GET=()=>handle(async()=>{const user=await requireUser();return Response.json(await listImports(user.id));});
/** Step 1: a new import with a one-time upload link. */
export const POST=(request:Request)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser(),created=await createImportJob(user.id,await readJson(request));
 after(()=>recordAnalyticsEvent('trading_journal','import_started'));
 return Response.json(created,{status:201});
});
