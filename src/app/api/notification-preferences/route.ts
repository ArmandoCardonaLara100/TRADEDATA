import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {getNotificationPreferences,saveNotificationPreferences} from '@/lib/server/repository';
export const GET=()=>handle(async()=>{const user=await requireUser();return Response.json({preferences:await getNotificationPreferences(user.id)},{headers:{'Cache-Control':'private, no-store'}});});
export const PUT=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json({preferences:await saveNotificationPreferences(user.id,await readJson(request))});});
