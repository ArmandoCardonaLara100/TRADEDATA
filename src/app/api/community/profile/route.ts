import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {ownCommunityProfile,saveCommunityProfile} from '@/lib/server/community';
export const GET=()=>handle(async()=>{const user=await requireUser();return Response.json(await ownCommunityProfile(user.id),{headers:{'Cache-Control':'private, no-store'}});});
export const PUT=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await saveCommunityProfile(user.id,await readJson(request)));});
