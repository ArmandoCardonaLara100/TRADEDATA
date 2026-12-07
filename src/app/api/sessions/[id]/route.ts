import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {deleteSession,getSessionDetail,updateSession} from '@/lib/server/repository';
import {supabaseServer} from '@/lib/supabase/server';
import {SESSION_EVIDENCE_BUCKET} from '@/lib/session-evidence';
type Context={params:Promise<{id:string}>};
const sessionId=async(context:Context)=>z.uuid().parse((await context.params).id);
export const GET=(request:Request,context:Context)=>handle(async()=>{const user=await requireUser();return Response.json(await getSessionDetail(user.id,await sessionId(context)),{headers:{'Cache-Control':'private, no-store'}});});
export const PATCH=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await updateSession(user.id,await sessionId(context),await readJson(request)));});
/** Open sessions are discarded only while empty; closed ones are deleted and their trades stay in the journal. */
export const DELETE=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser();
 const path=await deleteSession(user.id,await sessionId(context));
 if(path)await (await supabaseServer()).storage.from(SESSION_EVIDENCE_BUCKET).remove([path]);
 return Response.json({ok:true});
});
