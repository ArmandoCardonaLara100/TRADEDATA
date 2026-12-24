import {handle,requireUser} from '@/lib/server/http';
import {detail} from '@/lib/server/community-hub';
type Context={params:Promise<{slug:string}>};
export const GET=(_r:Request,context:Context)=>handle(async()=>{await requireUser();return Response.json(await detail((await context.params).slug),{headers:{'Cache-Control':'private, no-store'}});});
