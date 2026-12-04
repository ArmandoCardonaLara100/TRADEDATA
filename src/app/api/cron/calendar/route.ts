import {timingSafeEqual} from 'node:crypto';
import {ensureCalendar} from '@/lib/server/economic-calendar';
import {addDays,weekStart} from '@/lib/analytics/economic';

export const runtime='nodejs';
/** Daily Vercel Cron: keep this and next week's events cached for news reminders. */
export async function GET(request:Request){
 const secret=process.env.CRON_SECRET,given=request.headers.get('authorization')||'';
 const expected=`Bearer ${secret}`;
 if(!secret||given.length!==expected.length||!timingSafeEqual(Buffer.from(given),Buffer.from(expected)))return Response.json({error:'Unauthorized'},{status:401});
 const monday=weekStart(new Date().toISOString().slice(0,10));
 const results=await Promise.all([ensureCalendar(addDays(monday,-1),addDays(monday,8),60),ensureCalendar(addDays(monday,6),addDays(monday,15),60)]);
 return Response.json({ok:results.every(r=>r.status!=='unavailable'),results},{headers:{'Cache-Control':'no-store'}});
}
