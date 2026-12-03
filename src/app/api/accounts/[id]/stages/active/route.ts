import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {updateActiveStage} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
export const PATCH=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await updateActiveStage(user.id,z.uuid().parse((await context.params).id),await readJson(request)));});
