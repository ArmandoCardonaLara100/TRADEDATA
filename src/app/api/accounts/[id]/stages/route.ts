import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {getAccountStages,startStages,transitionStage} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
const accountId=async(context:Context)=>z.uuid().parse((await context.params).id);
export const GET=(request:Request,context:Context)=>handle(async()=>{const user=await requireUser();return Response.json(await getAccountStages(user.id,await accountId(context),new URL(request.url).searchParams.get('today')),{headers:{'Cache-Control':'private, no-store'}});});
/** {start:true,...} begins stage tracking; otherwise moves to the next stage. */
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();const id=await accountId(context),body=await readJson(request) as {start?:boolean};return Response.json(body?.start?await startStages(user.id,id,body):await transitionStage(user.id,id,body),{status:201});});
