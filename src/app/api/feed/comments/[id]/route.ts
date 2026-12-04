import {z} from 'zod';
import {handle,requireUser,verifyOrigin} from '@/lib/server/http';
import {deleteComment} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
export const DELETE=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);await requireUser();await deleteComment(z.uuid().parse((await context.params).id));return Response.json({ok:true});});
