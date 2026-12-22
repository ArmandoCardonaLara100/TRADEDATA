import {z} from 'zod';
import {handle,requireUser,verifyOrigin} from '@/lib/server/http';
import {confirmPhaseBoundary} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
/** Confirms a phase start that was read without the user's saved time zone. */
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await confirmPhaseBoundary(user.id,z.uuid().parse((await context.params).id)));});
