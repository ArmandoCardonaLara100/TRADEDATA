import {handle, requireUser, HttpError} from '@/lib/server/http';
import {latestTradeMonth,listCalendarTrades} from '@/lib/server/repository';
import {calendarMonthBounds} from '@/lib/analytics/calendar';

export const GET = (request: Request) => handle(async () => {
  const user = await requireUser();
  const params = new URL(request.url).searchParams;
  // ?latest=1: the most recent month with trades, so the calendar never opens on an empty month.
  if (params.get('latest') === '1') return Response.json({month: await latestTradeMonth(user.id, params)}, {headers: {'Cache-Control': 'private, no-store'}});
  const month = params.get('month') || '';
  if (!calendarMonthBounds(month)) throw new HttpError(422, 'Choose a valid calendar month.');
  const trades = await listCalendarTrades(user.id, params, month);
  return Response.json({trades}, {headers: {'Cache-Control': 'private, no-store'}});
});
