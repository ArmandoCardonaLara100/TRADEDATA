import {handle,requireUser} from '@/lib/server/http';
import {postDetail} from '@/lib/server/community-hub';
type Context={params:Promise<{id:string}>};
export const GET=(_r:Request,context:Context)=>handle(async()=>{const user=await requireUser();return Response.json(await postDetail((await context.params).id,user.id),{headers:{'Cache-Control':'private, no-store'}});});
