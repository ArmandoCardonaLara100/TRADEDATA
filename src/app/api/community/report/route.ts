import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {report} from '@/lib/server/community';
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await report(await readJson(request)));});
