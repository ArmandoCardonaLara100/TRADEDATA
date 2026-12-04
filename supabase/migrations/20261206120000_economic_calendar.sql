-- Phase 7: economic calendar ("Agenda económica").
-- Shared reference data written only by trusted server code (server key);
-- every signed-in user can read it. Plus each user's timezone.

create table public.economic_events (
  id text primary key check (length(id) between 3 and 200),
  provider text not null check (provider ~ '^[a-z0-9-]{2,30}$'),
  starts_at timestamptz not null,
  country text not null default '' check (length(country) <= 10),
  currency text not null default '' check (currency ~ '^[A-Z]{0,4}$'),
  event text not null check (length(event) between 1 and 300),
  impact text not null check (impact in ('low','medium','high')),
  actual text check (length(actual) <= 40),
  forecast text check (length(forecast) <= 40),
  previous text check (length(previous) <= 40),
  unit text check (length(unit) <= 20),
  direction text check (direction is null or direction in ('better','worse')),
  updated_at timestamptz not null default now()
);
create index economic_events_time on public.economic_events(starts_at);
create index economic_events_currency_time on public.economic_events(currency,starts_at);

-- Which date ranges were fetched and when, so refreshes are rate-limited.
create table public.economic_calendar_fetches (
  provider text not null,
  range_start date not null,
  range_end date not null,
  fetched_at timestamptz not null default now(),
  primary key(provider,range_start,range_end)
);

alter table public.economic_events enable row level security;
alter table public.economic_calendar_fetches enable row level security;
create policy read_events on public.economic_events for select to authenticated using (true);
revoke all on public.economic_events,public.economic_calendar_fetches from public,anon,authenticated;
grant select on public.economic_events to authenticated;

-- IANA timezone for agenda times, buckets and reminders.
alter table public.preferences
  add column timezone text not null default 'UTC' check (timezone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$' and length(timezone) <= 64);
