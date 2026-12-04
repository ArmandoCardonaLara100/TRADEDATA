import {handle,requireUser} from '@/lib/server/http';
import {unreadNotifications} from '@/lib/server/repository';
export const GET=()=>handle(async()=>{const user=await requireUser();return Response.json(await unreadNotifications(user.id),{headers:{'Cache-Control':'private, no-store'}});});
