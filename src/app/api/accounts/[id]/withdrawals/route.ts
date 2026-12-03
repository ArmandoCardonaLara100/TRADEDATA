import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {recordWithdrawal} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await recordWithdrawal(user.id,z.uuid().parse((await context.params).id),await readJson(request)),{status:201});});
