# Economic calendar ("Agenda económica") — provider review

Date: 2026-12-06. Requirement: real-time economic events (impact, forecast,
previous, actual) for a customer-facing product, keys kept server-side, no
scraping of sites without an API.

## Current state in production

- The app already has a server-side adapter for **Financial Modeling Prep**
  (`src/lib/server/economic-calendar.ts`), a cache table (`economic_events`),
  a fetch log (`economic_calendar_fetches`) and a daily Vercel Cron.
- Production has **0 events and 0 successful fetches**: the FMP economic
  calendar endpoint has never answered successfully with the configured key
  (most likely the plan does not include the economic calendar).
- Change in this update: when no fetch has ever succeeded the News page shows
  a professional **"Coming soon"** state instead of an error. When an earlier
  fetch exists but the latest refresh fails, saved data is shown with an
  explicit "not current" warning. Nothing stale is presented as live.

## Providers reviewed

| Provider | Official API | Calendar data | Cost / limits (as published) | Notes |
|---|---|---|---|---|
| Financial Modeling Prep | Yes (REST) | Economic calendar on paid plans | Paid plan required for this endpoint | Adapter already built; needs a plan that includes the calendar. |
| Trading Economics | Yes | Full calendar, high quality, official sources | Quote-based ("adjusted to features, volume and distribution") | Best data quality; enterprise pricing, contact sales. |
| Finnhub | Yes | Economic calendar listed as freemium | Free-tier limits for the calendar not confirmed | Verify commercial terms and fields before use. |
| Marketaux | Yes | **News only**, no economic calendar | Free 100 req/day (3 articles/request); Basic US$29/month (2,500 req/day) | Useful for headlines, not for an events calendar. Free-tier commercial use not stated. |
| FXStreet | Yes (OAuth2, webhooks) | Economic calendar with updates | Pricing not published (contact sales / resellers such as Acuity) | Professional feed; B2B contract. |
| Finance Calendar | Yes (REST) | Calendar with impact ratings | "Build" plan US$9.99/month; customer-facing use allowed with attribution | Cheapest licensed option found; official sources. |
| Forex Factory | **No public API** | — | — | Scraping not allowed by requirement; not used. |
| Investing.com | **No public API** | — | — | Scraping not allowed by requirement; not used. |

Sources: FXStreet calendar API docs (docs.fxstreet.com/api/calendar), Trading
Economics API pricing (tradingeconomics.com/api), Marketaux pricing
(marketaux.com/pricing), Finance Calendar pricing (financecalendar.com/pricing).
Vendor pages change; confirm limits and licence terms when subscribing.

## Decision

1. Keep the FMP adapter and the "Coming soon" state live now (no keys exposed:
   `FMP_API_KEY` is read only on the server).
2. Recommended next step: subscribe to **Finance Calendar "Build"** (lowest cost
   licensed option) or, for top data quality, request a **Trading Economics**
   quote. Either needs a small adapter next to the FMP one (same cache tables);
   the UI already handles loading, stale and unavailable states.
3. This requires a purchase and an API key from the account owner, so it is
   not enabled in this update.
