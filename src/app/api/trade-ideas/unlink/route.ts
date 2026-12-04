import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {unlinkExecution} from '@/lib/server/repository';
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await unlinkExecution(user.id,await readJson(request)));});
