import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {handle,HttpError,requireUser,verifyOrigin} from '@/lib/server/http';
import {supabaseServer} from '@/lib/supabase/server';
import {SESSION_EVIDENCE_BUCKET} from '@/lib/session-evidence';
import {evidenceExtension} from '@/lib/evidence';
import {MAX_SESSION_IMAGE_BYTES,SESSION_IMAGE_TYPES} from '@/lib/session-images';
import {ANSWER_IMAGE_PATH} from '@/lib/validation/schemas';
export const runtime='nodejs';

const ask=z.object({contentType:z.string(),size:z.number().int()});
const confirm=z.object({path:z.string().regex(ANSWER_IMAGE_PATH)});

/**
 * Step 1 (POST): a one-time upload link into the caller's own "answers" folder.
 * Step 2 (PUT): after the browser uploaded the file, check what it really is; anything
 * that is not a PNG, JPEG or WebP image of up to 10 MB is deleted.
 */
export const POST=(request:Request)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser();
 const body=ask.safeParse(await request.json().catch(()=>null));
 if(!body.success)throw new HttpError(422,'Choose an image to upload.');
 const extension=SESSION_IMAGE_TYPES[body.data.contentType];
 if(!extension)throw new HttpError(422,'Use a PNG, JPG or WEBP image.');
 if(body.data.size<1||body.data.size>MAX_SESSION_IMAGE_BYTES)throw new HttpError(413,'Use an image of up to 10 MB.');
 const path=`${user.id}/answers/${randomUUID()}.${extension}`;
 const {data,error}=await (await supabaseServer()).storage.from(SESSION_EVIDENCE_BUCKET).createSignedUploadUrl(path);
 if(error||!data)throw new HttpError(500,'The upload could not be prepared.');
 return Response.json({path,token:data.token},{status:201});
});

export const PUT=(request:Request)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser();
 const body=confirm.safeParse(await request.json().catch(()=>null));
 if(!body.success||!body.data.path.startsWith(`${user.id}/`))throw new HttpError(404,'Image not found.');
 const path=body.data.path,storage=(await supabaseServer()).storage.from(SESSION_EVIDENCE_BUCKET);
 const {data,error}=await storage.download(path);
 if(error||!data)throw new HttpError(404,'Image not found.');
 const bytes=new Uint8Array(await data.arrayBuffer()),type=Object.entries(SESSION_IMAGE_TYPES).find(([,ext])=>path.endsWith(`.${ext}`))?.[0]||'';
 if(bytes.length>MAX_SESSION_IMAGE_BYTES||evidenceExtension(type,bytes)!==SESSION_IMAGE_TYPES[type]){
  await storage.remove([path]);
  throw new HttpError(422,'Use a PNG, JPG or WEBP image of up to 10 MB.');
 }
 return Response.json({path});
});
