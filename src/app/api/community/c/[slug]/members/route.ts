import {handle,requireUser} from '@/lib/server/http';
import {members} from '@/lib/server/community-hub';
type Context={params:Promise<{slug:string}>};
export const GET=(request:Request,context:Context)=>handle(async()=>{await requireUser();return Response.json(await members((await context.params).slug,new URL(request.url).searchParams.get('offset')),{headers:{'Cache-Control':'private, no-store'}});});
