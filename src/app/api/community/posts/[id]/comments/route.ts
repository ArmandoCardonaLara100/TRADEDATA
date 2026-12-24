import {handle,HttpError,requireUser,verifyOrigin} from '@/lib/server/http';
import {createComment} from '@/lib/server/community-hub';
export const runtime='nodejs';
type Context={params:Promise<{id:string}>};
/** Comment or reply (multipart: body, parentId, image). */
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();
 if(Number(request.headers.get('content-length')||0)>5*1024*1024)throw new HttpError(413,'Request is too large.');
 return Response.json(await createComment(user.id,(await context.params).id,await request.formData()),{status:201});});
