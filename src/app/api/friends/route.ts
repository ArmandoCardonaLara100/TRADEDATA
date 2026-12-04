import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {friendsOverview,sendFriendRequest} from '@/lib/server/repository';
export const GET=()=>handle(async()=>{await requireUser();return Response.json(await friendsOverview(),{headers:{'Cache-Control':'private, no-store'}});});
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await sendFriendRequest(await readJson(request)),{status:201});});
