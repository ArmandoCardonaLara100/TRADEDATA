import {randomUUID} from 'node:crypto';
import {handle,HttpError,requireUser,verifyOrigin} from '@/lib/server/http';
import {supabaseServer} from '@/lib/supabase/server';
import {MAX_EVIDENCE_BYTES,evidenceExtension} from '@/lib/evidence';
import {SESSION_EVIDENCE_BUCKET} from '@/lib/session-evidence';
export const runtime='nodejs';
/** Images answered in custom template fields. Stored in the user's own folder (storage RLS). */
export const POST=(request:Request)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser();
 const file=(await request.formData()).get('image');
 if(!(file instanceof File))throw new HttpError(422,'Select an image to upload.');
 if(file.size<1||file.size>MAX_EVIDENCE_BYTES)throw new HttpError(413,'Use an image smaller than 4 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer()),extension=evidenceExtension(file.type,bytes);
 if(!extension)throw new HttpError(422,'Use a valid PNG, JPEG, WebP, or GIF image.');
 const path=`${user.id}/answers/${randomUUID()}.${extension}`,db=await supabaseServer();
 const {error}=await db.storage.from(SESSION_EVIDENCE_BUCKET).upload(path,bytes,{contentType:file.type,upsert:false});
 if(error)throw new HttpError(500,'The image could not be saved.');
 return Response.json({path},{status:201});
});
export const GET=(request:Request)=>handle(async()=>{
 const user=await requireUser(),path=new URL(request.url).searchParams.get('path')||'';
 if(!/^[0-9a-f-]{36}\/answers\/[0-9a-f-]{36}\.(png|jpg|jpeg|webp|gif)$/.test(path)||!path.startsWith(`${user.id}/`))throw new HttpError(404,'Image not found.');
 // Images can be up to 10 MB, above the app server's response limit: send a short-lived link to the file instead.
 const {data,error}=await (await supabaseServer()).storage.from(SESSION_EVIDENCE_BUCKET).createSignedUrl(path,300);
 if(error||!data)throw new HttpError(404,'Image not found.');
 return new Response(null,{status:302,headers:{Location:data.signedUrl,'Cache-Control':'private, no-store'}});
});
