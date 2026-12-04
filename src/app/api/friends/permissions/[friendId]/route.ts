import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {setFriendPermissions} from '@/lib/server/repository';
type Context={params:Promise<{friendId:string}>};
export const PUT=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await setFriendPermissions(z.uuid().parse((await context.params).friendId),await readJson(request)));});
