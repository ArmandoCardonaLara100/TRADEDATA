import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {deletePost,reactToPost} from '@/lib/server/repository';
type Context={params:Promise<{postId:string}>};
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await reactToPost(z.uuid().parse((await context.params).postId),await readJson(request)));});
export const DELETE=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);await requireUser();await deletePost(z.uuid().parse((await context.params).postId));return Response.json({ok:true});});
