import {after} from 'next/server';
import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {reviewImportJob} from '@/lib/server/repository';
import {recordAnalyticsEvent} from '@/lib/server/analytics';
export const runtime='nodejs';
export const maxDuration=120;
type Context={params:Promise<{id:string}>};
export const POST=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser(),result=await reviewImportJob(user.id,z.uuid().parse((await context.params).id),await readJson(request));
 after(()=>recordAnalyticsEvent('trading_journal','import_mapped'));return Response.json(result);
});
