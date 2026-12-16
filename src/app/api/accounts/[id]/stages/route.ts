import {z} from 'zod';
import {handle,requireUser} from '@/lib/server/http';
import {getAccountStages} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
const accountId=async(context:Context)=>z.uuid().parse((await context.params).id);
export const GET=(request:Request,context:Context)=>handle(async()=>{const user=await requireUser();return Response.json(await getAccountStages(user.id,await accountId(context),new URL(request.url).searchParams.get('today')),{headers:{'Cache-Control':'private, no-store'}});});
