import {handle,requireUser,HttpError} from '@/lib/server/http';
import {simulatorSample} from '@/lib/server/repository';
import {z} from 'zod';
/** The signed-in user's own account only (ownership checked in simulatorSample). */
export const GET=(request:Request)=>handle(async()=>{
 const user=await requireUser(),id=new URL(request.url).searchParams.get('account');
 if(id&&!z.uuid().safeParse(id).success)throw new HttpError(422,'Choose one of your accounts.');
 // No account: the firm templates only.
 return Response.json(await simulatorSample(user.id,id||null),{headers:{'Cache-Control':'private, no-store'}});
});
