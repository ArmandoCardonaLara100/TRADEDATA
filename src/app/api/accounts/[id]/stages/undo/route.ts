import {z} from 'zod';
import {handle,requireUser,verifyOrigin} from '@/lib/server/http';
import {undoLastStage} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await undoLastStage(user.id,z.uuid().parse((await context.params).id)));});
