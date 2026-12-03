import {z} from 'zod';
import {handle,requireUser,verifyOrigin} from '@/lib/server/http';
import {discardSession} from '@/lib/server/repository';
import {supabaseServer} from '@/lib/supabase/server';
import {SESSION_EVIDENCE_BUCKET} from '@/lib/session-evidence';
type Context={params:Promise<{id:string}>};
export const DELETE=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser();
 const path=await discardSession(user.id,z.uuid().parse((await context.params).id));
 if(path)await (await supabaseServer()).storage.from(SESSION_EVIDENCE_BUCKET).remove([path]);
 return Response.json({ok:true});
});
