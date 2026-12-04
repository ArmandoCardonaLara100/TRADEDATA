import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {saveAccountGroup,removeAccountGroup} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
export const PATCH=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();const id=z.uuid().parse((await context.params).id);return Response.json(await saveAccountGroup(user.id,await readJson(request),id));});
export const DELETE=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();const id=z.uuid().parse((await context.params).id);await removeAccountGroup(user.id,id);return Response.json({ok:true});});
