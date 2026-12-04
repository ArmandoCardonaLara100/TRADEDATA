import {handle,requireUser} from '@/lib/server/http';
import {listInsightUnits} from '@/lib/server/repository';
export const GET=(request:Request)=>handle(async()=>{const user=await requireUser();return Response.json(await listInsightUnits(user.id,new URL(request.url).searchParams),{headers:{'Cache-Control':'private, no-store'}});});
