import {after} from 'next/server';
import {z} from 'zod';
import {handle,requireUser,verifyOrigin,HttpError} from '@/lib/server/http';
import {parseImportJob} from '@/lib/server/repository';
import {recordAnalyticsEvent} from '@/lib/server/analytics';
export const runtime='nodejs';
export const maxDuration=120;
type Context={params:Promise<{id:string}>};
export const POST=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser(),id=z.uuid().parse((await context.params).id);
 try{return Response.json(await parseImportJob(user.id,id,await request.json().catch(()=>({}))));}
 catch(e){if(e instanceof HttpError&&e.status===422)after(()=>recordAnalyticsEvent('trading_journal','import_failed'));throw e;}
});
