import {handle,requireUser} from '@/lib/server/http';
import {getAgenda} from '@/lib/server/repository';
export const runtime='nodejs';
export const GET=(request:Request)=>handle(async()=>{const user=await requireUser();return Response.json(await getAgenda(user.id,new URL(request.url).searchParams),{headers:{'Cache-Control':'private, no-store'}});});
