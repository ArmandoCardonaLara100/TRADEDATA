import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {moveTradeToPhase} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
/** One trade: {stageId} places or confirms its phase, {excluded} takes it out of (or back into) the funded record, {accountId} moves it to another account. */
export const PATCH=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await moveTradeToPhase(user.id,z.uuid().parse((await context.params).id),await readJson(request)));});
