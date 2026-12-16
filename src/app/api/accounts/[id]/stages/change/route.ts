import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {changePhase} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
/** Previews a phase change ({confirm:false}) or saves the previewed one ({confirm:true,token}). */
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await changePhase(user.id,z.uuid().parse((await context.params).id),await readJson(request)));});
