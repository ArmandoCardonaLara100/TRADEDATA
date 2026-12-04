import {handle,requireUser} from '@/lib/server/http';
import {getCurrentSession} from '@/lib/server/repository';
export const GET=(request:Request)=>handle(async()=>{const user=await requireUser();return Response.json(await getCurrentSession(user.id,new URL(request.url).searchParams.get('today')),{headers:{'Cache-Control':'private, no-store'}});});
