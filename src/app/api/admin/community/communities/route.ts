import {handle,readJson,requireUser,verifyOrigin} from '@/lib/server/http';
import {saveCommunity} from '@/lib/server/community-hub';
/** Administrators only (checked in the database): edit or add an official community. */
export const POST=(request:Request)=>handle(async()=>{verifyOrigin(request);await requireUser();return Response.json(await saveCommunity(await readJson(request)));});
