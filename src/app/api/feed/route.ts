import {handle,requireUser} from '@/lib/server/http';
import {friendFeed} from '@/lib/server/repository';
export const GET=(request:Request)=>handle(async()=>{await requireUser();return Response.json(await friendFeed(new URL(request.url).searchParams),{headers:{'Cache-Control':'private, no-store'}});});
