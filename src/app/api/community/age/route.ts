import {handle,requireUser,verifyOrigin} from '@/lib/server/http';
import {confirmAge} from '@/lib/server/community';
/** Existing accounts confirm they are 18 or older (recorded with the server's clock). */
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await confirmAge());});
