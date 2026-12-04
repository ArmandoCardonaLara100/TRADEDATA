import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {shareToFeed} from '@/lib/server/repository';
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await shareToFeed(await readJson(request)),{status:201});});
