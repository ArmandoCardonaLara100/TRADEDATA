import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {deleteTemplate,saveTemplate} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
const id=async(c:Context)=>z.uuid().parse((await c.params).id);
export const PATCH=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await saveTemplate(user.id,await readJson(request),await id(context)));});
export const DELETE=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();await deleteTemplate(user.id,await id(context));return Response.json({ok:true});});
