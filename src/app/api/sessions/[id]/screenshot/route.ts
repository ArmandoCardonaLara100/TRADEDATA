import {randomUUID} from 'node:crypto';
import {handle,HttpError,requireUser,verifyOrigin} from '@/lib/server/http';
import {supabaseServer} from '@/lib/supabase/server';
import {check} from '@/lib/server/repository';
import {MAX_EVIDENCE_BYTES,evidenceExtension} from '@/lib/evidence';
import {SESSION_EVIDENCE_BUCKET} from '@/lib/session-evidence';

export const runtime='nodejs';
type Context={params:Promise<{id:string}>};
async function ownedSession(id:string,userId:string){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new HttpError(404,'Session not found.');
 const db=await supabaseServer(),{data,error}=await db.from('trading_sessions').select('id,screenshot_path').eq('id',id).eq('user_id',userId).maybeSingle();
 check(error);if(!data)throw new HttpError(404,'Session not found.');
 return {db,session:data};
}
export const GET=(request:Request,context:Context)=>handle(async()=>{
 const user=await requireUser(),{id}=await context.params,{db,session}=await ownedSession(id,user.id);
 if(!session.screenshot_path)throw new HttpError(404,'No screenshot is attached to this session.');
 const {data,error}=await db.storage.from(SESSION_EVIDENCE_BUCKET).download(session.screenshot_path);
 if(error||!data)throw new HttpError(404,'Screenshot not found.');
 return new Response(data,{headers:{'Content-Type':data.type||'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
});
export const POST=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);
 const user=await requireUser(),{id}=await context.params,{db}=await ownedSession(id,user.id);
 const file=(await request.formData()).get('image');
 if(!(file instanceof File))throw new HttpError(422,'Select an image to upload.');
 if(file.size<1||file.size>MAX_EVIDENCE_BYTES)throw new HttpError(413,'Use an image smaller than 4 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer()),extension=evidenceExtension(file.type,bytes);
 if(!extension)throw new HttpError(422,'Use a valid PNG, JPEG, WebP, or GIF image.');
 const path=`${user.id}/${id}/${randomUUID()}.${extension}`;
 const uploaded=await db.storage.from(SESSION_EVIDENCE_BUCKET).upload(path,bytes,{contentType:file.type,upsert:false});
 if(uploaded.error)throw new HttpError(500,'The image could not be uploaded. Please try again.');
 const update=await db.rpc('set_session_screenshot',{p_id:id,p_path:path});
 if(update.error){await db.storage.from(SESSION_EVIDENCE_BUCKET).remove([path]);check(update.error);}
 if(update.data)await db.storage.from(SESSION_EVIDENCE_BUCKET).remove([update.data]);
 return Response.json({ok:true});
});
export const DELETE=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);
 const user=await requireUser(),{id}=await context.params,{db}=await ownedSession(id,user.id);
 const result=await db.rpc('set_session_screenshot',{p_id:id,p_path:''});
 check(result.error);if(result.data)await db.storage.from(SESSION_EVIDENCE_BUCKET).remove([result.data]);
 return Response.json({ok:true});
});
