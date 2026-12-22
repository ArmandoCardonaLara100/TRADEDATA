import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {setAccountArchived} from '@/lib/server/repository';
import {z} from 'zod';
/** Archive or restore one of the signed-in user's trading accounts (ownership checked in the update). */
export const POST=(request:Request,{params}:{params:Promise<{id:string}>})=>handle(async()=>{
 verifyOrigin(request);const user=await requireUser();const {id}=await params;
 const {archived}=z.object({archived:z.boolean()}).parse(await readJson(request));
 return Response.json(await setAccountArchived(user.id,z.uuid().parse(id),archived));
});
