import {z} from 'zod';
import {handle,requireUser} from '@/lib/server/http';
import {ideaExecutions} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
export const GET=(request:Request,context:Context)=>handle(async()=>{const user=await requireUser();const id=z.uuid().parse((await context.params).id);return Response.json({trades:await ideaExecutions(user.id,id)},{headers:{'Cache-Control':'private, no-store'}});});
