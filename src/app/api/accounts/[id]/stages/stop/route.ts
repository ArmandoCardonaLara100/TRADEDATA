import {z} from 'zod';
import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {stopTrackingStages} from '@/lib/server/repository';
type Context={params:Promise<{id:string}>};
/** "Dejar de seguir etapas": archives the account's stages and sets the type it goes back to. Trades are kept. */
export const POST=(request:Request,context:Context)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();return Response.json(await stopTrackingStages(user.id,z.uuid().parse((await context.params).id),await readJson(request)));});
