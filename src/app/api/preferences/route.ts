import {handle,requireUser,verifyOrigin,readJson} from '@/lib/server/http';
import {savePreferences} from '@/lib/server/repository';
import {z} from 'zod';
const schema=z.object({
 theme:z.enum(['light','dark','system']).optional(),accountId:z.uuid().nullable().optional(),
 scope:z.string().max(4000).nullable().optional(),countBy:z.enum(['idea','execution']).optional(),units:z.enum(['usd','pct','r']).optional(),timezone:z.string().max(64).optional(),timezoneAuto:z.boolean().optional(),
 guide:z.object({welcomeSeen:z.boolean(),tours:z.record(z.string().regex(/^[a-z_-]{1,30}$/),z.enum(['done','skipped'])),tips:z.boolean(),checklistHidden:z.boolean(),replaceTours:z.boolean(),
  full:z.object({status:z.enum(['completed','skipped']),lastStep:z.number().int().min(0).max(50),version:z.number().int().min(1).max(100)}).nullable(),
  nav:z.object({descriptions:z.boolean().nullable(),rail:z.boolean(),closed:z.array(z.enum(['trading','tools','community','account'])).max(4)}).partial(),overviewHidden:z.boolean().nullable(),
  journalFilters:z.object({outcome:z.enum(['all','win','loss','breakeven','open']),symbol:z.string().max(40),side:z.enum(['','long','short']),setup:z.string().max(80),from:z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),to:z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),account:z.string().max(40)}).partial(),statsTab:z.enum(['summary','instrument','time','setup','risk']).nullable(),settingsTab:z.enum(['profile','accounts','alerts','appearance','data','help']).nullable()}).partial().optional(),
});
export const PATCH=(request:Request)=>handle(async()=>{verifyOrigin(request);const user=await requireUser();await savePreferences(user.id,schema.parse(await readJson(request)));return Response.json({ok:true});});
