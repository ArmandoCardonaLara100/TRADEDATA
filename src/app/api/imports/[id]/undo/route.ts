import {after} from 'next/server';
import {z} from 'zod';
import {handle,requireUser,verifyOrigin} from '@/lib/server/http';
import {undoImport} from '@/lib/server/repository';
import {recordAnalyticsEvent} from '@/lib/server/analytics';
export const runtime='nodejs';
export const maxDuration=60;
type Context={params:Promise<{id:string}>};
/** Undoes the next batches; call again while `remaining` > 0. */
export const POST=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser(),result=await undoImport(user.id,z.uuid().parse((await context.params).id));
 if(result.remaining===0)after(()=>recordAnalyticsEvent('trading_journal','import_undone'));return Response.json(result);
});
