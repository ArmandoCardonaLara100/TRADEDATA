import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {moveTradeToPhase} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
/** Places one trade in a phase of its account, or confirms the one it is in. */
export const PATCH=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await moveTradeToPhase(user.id,z.uuid().parse((await context.params).id),await readJson(request)));});
