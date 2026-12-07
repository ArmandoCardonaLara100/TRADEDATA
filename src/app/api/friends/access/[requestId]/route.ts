import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {respondAccessRequest} from '@/lib/server/repository';
type Context={params:Promise<{requestId:string}>};
export const PATCH=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await respondAccessRequest(z.uuid().parse((await context.params).requestId),await readJson(request)));});
