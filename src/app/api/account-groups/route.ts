import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {saveAccountGroup} from '@/lib/server/repository';
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await saveAccountGroup(user.id,await readJson(request)),{status:201});});
