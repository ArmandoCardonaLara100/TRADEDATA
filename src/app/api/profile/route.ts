import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {saveProfile} from '@/lib/server/repository';
/** Perfil: name and picture of the signed-in user. */
export const PATCH=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await saveProfile(user.id,await readJson(request)));});
