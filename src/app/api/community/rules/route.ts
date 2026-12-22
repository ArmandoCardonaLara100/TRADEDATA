import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {acceptRules} from '@/lib/server/community';
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await acceptRules(await readJson(request)));});
