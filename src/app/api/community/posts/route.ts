import {handle,HttpError,requireUser,verifyOrigin} from '@/lib/server/http';
import {createPost} from '@/lib/server/community-hub';
export const runtime='nodejs';
/** New post or thread (multipart: slug, kind, title, body, tag, shareId, images[]). Every rule is checked in the database. */
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();
 if(Number(request.headers.get('content-length')||0)>18*1024*1024)throw new HttpError(413,'Request is too large.');
 return Response.json(await createPost(user.id,await request.formData()),{status:201});});
