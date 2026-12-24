import {handle,requireUser} from '@/lib/server/http';
import {feed} from '@/lib/server/community-hub';
/** A page of posts or threads (scope=community&slug=… or scope=home), paginated on the server. */
export const GET=(request:Request)=>handle(async()=>{const user=await requireUser(),params=Object.fromEntries(new URL(request.url).searchParams);
 return Response.json(await feed(params,user.id),{headers:{'Cache-Control':'private, no-store'}});});
