import {z} from 'zod';
import {handle,requireUser} from '@/lib/server/http';
import {getAccountStages} from '@/lib/server/repository';
import {serverTimer} from '@/lib/server/timing';
type Context={params:Promise<{id:string}>};
const accountId=async(context:Context)=>z.uuid().parse((await context.params).id);
/** The account page. Server-Timing says how long sign-in and each read took (spec 1.1: find slow loads). */
export const GET=(request:Request,context:Context)=>handle(async()=>{
 const timer=serverTimer(),user=await timer.step('auth',requireUser());
 const data=await getAccountStages(user.id,await accountId(context),new URL(request.url).searchParams.get('today'),timer);
 return Response.json(data,{headers:{'Cache-Control':'private, no-store','Server-Timing':timer.header()}});
});
