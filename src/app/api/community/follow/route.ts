import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {follow} from '@/lib/server/community';
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await follow(await readJson(request)));});
