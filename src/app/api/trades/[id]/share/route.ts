import {after} from 'next/server';
import {handle,HttpError,requireUser,verifyOrigin} from '@/lib/server/http';
import {appUrl} from '@/lib/server/app-url';
import {createShareToken} from '@/lib/server/share-token';
import {supabaseServer} from '@/lib/supabase/server';
import {check} from '@/lib/server/repository';
import {recordAnalyticsEvent} from '@/lib/server/analytics';
import {readJson} from '@/lib/server/http';
import {z} from 'zod';

/** Card settings (spec 4.2.3). Visibility is enforced by the database (public.card_access, trade_share_guard). */
const settings=z.object({visibility:z.enum(['private','friends','public']).default('private'),showAmounts:z.boolean().default(false),showScreenshot:z.boolean().default(true),note:z.string().trim().max(500).default('')});
const SELECT='enabled,visibility,show_amounts,show_screenshot,note,moderation_status';
type Row={enabled:boolean;visibility:string;show_amounts:boolean;show_screenshot:boolean;note:string|null;moderation_status:string};
const dto=(r:Row|null)=>({enabled:Boolean(r?.enabled),visibility:r?.visibility??'private',showAmounts:r?.show_amounts??false,showScreenshot:r?.show_screenshot??true,note:r?.note??'',state:r?.moderation_status??'visible'});

export const runtime='nodejs';
type Context={params:Promise<{id:string}>};

async function ownedTrade(id:string,userId:string){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new HttpError(404,'Operation not found.');
 const db=await supabaseServer(),trade=await db.from('trades').select('id').eq('id',id).eq('user_id',userId).maybeSingle();
 check(trade.error);if(!trade.data)throw new HttpError(404,'Operation not found.');
 return db;
}

export const GET=(_request:Request,context:Context)=>handle(async()=>{
 const user=await requireUser(),{id}=await context.params,db=await ownedTrade(id,user.id);
 const share=await db.from('trade_shares').select(SELECT as 'enabled').eq('trade_id',id).eq('user_id',user.id).maybeSingle();
 check(share.error);
 return Response.json(dto(share.data as unknown as Row|null),{headers:{'Cache-Control':'private, no-store'}});
});

export const POST=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);
 const user=await requireUser(),{id}=await context.params,db=await ownedTrade(id,user.id),{token,hash}=createShareToken(),now=new Date().toISOString();
 const body=settings.parse(await readJson(request).catch(()=>({})));
 const share=await db.from('trade_shares').upsert({trade_id:id,user_id:user.id,token_hash:hash,enabled:true,updated_at:now,visibility:body.visibility,show_amounts:body.showAmounts,show_screenshot:body.showScreenshot,note:body.note||null} as never,{onConflict:'trade_id'}).select(SELECT as 'enabled').single();
 check(share.error);
 after(()=>recordAnalyticsEvent('trade_sharing','trade_share_created'));
 const url=new URL(`/share/${token}`,appUrl()).toString();
 return Response.json({...dto(share.data as unknown as Row),url},{status:201,headers:{'Cache-Control':'private, no-store'}});
});

export const DELETE=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);
 const user=await requireUser(),{id}=await context.params,db=await ownedTrade(id,user.id);
 const share=await db.from('trade_shares').update({enabled:false,updated_at:new Date().toISOString()}).eq('trade_id',id).eq('user_id',user.id);
 check(share.error);
 after(()=>recordAnalyticsEvent('trade_sharing','trade_share_revoked'));
 return Response.json({enabled:false},{headers:{'Cache-Control':'private, no-store'}});
});

/** Change who sees the card, the amounts, the screenshots or the note; the link stays the same. */
export const PATCH=(request:Request,context:Context)=>handle(async()=>{
 verifyOrigin(request);
 const user=await requireUser(),{id}=await context.params,db=await ownedTrade(id,user.id),body=settings.parse(await readJson(request));
 const share=await db.from('trade_shares').update({visibility:body.visibility,show_amounts:body.showAmounts,show_screenshot:body.showScreenshot,note:body.note||null,updated_at:new Date().toISOString()} as never).eq('trade_id',id).eq('user_id',user.id).eq('enabled',true).select(SELECT as 'enabled').maybeSingle();
 check(share.error);if(!share.data)throw new HttpError(404,'Create the link first.');
 return Response.json(dto(share.data as unknown as Row),{headers:{'Cache-Control':'private, no-store'}});
});
