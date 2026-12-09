import {z} from 'zod';
import {handle,requireUser,verifyOrigin} from '@/lib/server/http';
import {deleteImport} from '@/lib/server/repository';
export const runtime='nodejs';
type Context={params:Promise<{id:string}>};
export const DELETE=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();await deleteImport(user.id,z.uuid().parse((await context.params).id));return Response.json({ok:true});});
