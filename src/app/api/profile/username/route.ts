import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {setUsername} from '@/lib/server/repository';
export const PUT=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await setUsername(await readJson(request)));});
