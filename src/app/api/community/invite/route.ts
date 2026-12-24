import {handle,readJson,requireUser,verifyOrigin} from '@/lib/server/http';
import {redeemInvite} from '@/lib/server/community-hub';
/** Redeem a beta invite (Configuración → Perfil). Validated and counted in one database step. */
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await redeemInvite(await readJson(request)));});
