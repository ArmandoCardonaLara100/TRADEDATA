# TRADEDATA — Overview, R audit, User Guide and customizable Trading Sessions

Branch: `feature/r-audit-guide-session-templates`. Status: **implemented and
tested locally; migration `20261211120000` not yet applied to production; code
not deployed.**

## 1. Problems fixed

### 1.1 Overview chart interaction
Cause: the curve's x-axis used the trade **date** as its category. Several
trades on the same day share a label, so Recharts' tooltip snapped between them
and jumped; the tooltip also only showed running totals, never which trade it was.

Fix (same chart, same look):
- x-axis is the trade's position (one point = one trade), labelled with dates.
- Pointer tracking over the plot picks the nearest trade while hovering or
  dragging, with pointer capture (mouse, touch, pen); vertical page scroll on
  phones still works.
- The detail sits in a fixed panel beside the chart (never covers the line):
  trade n of N, instrument, direction, date/time, accounts, this trade in R and
  $, running total per account and combined.
- Slider "Step through trade by trade", Previous/Next, ← → / Home / End, and
  "Open trade" (opens the full trade detail).
- Resolution raised from 400 to 1,500 points (beyond that it samples).

### 1.2 R-multiple audit
Rule (now one module, `src/lib/analytics/r-multiple.ts`, used by Overview,
Statistics, Journal and Calendar):
- R = net P&L ($, after commission) ÷ initial risk ($).
- Initial risk = account starting balance × risk % recorded on the trade; if
  the trade has none, the account's default risk % (marked "estimated").
- No risk and no default → **no R**: left out of R totals and reported, never
  counted as 0R.
- Total R = ΣR; Average R = Total R ÷ trades with R (labelled separately).
- Per account: each position uses its own account's money and risk. Per trade
  (shared across accounts): the trade's R is the average of its accounts' R so
  the decision counts once.

Findings on real data (aggregates):
- Your two accounts: FundedNext 146864 = +$19.78 / +1.61R (4 trades use the
  1% default), Maven 516908 = −$51.46 / −0.97R → total **−$31.68 / +0.64R**.
  Every trade has a risk, so the sign difference is mathematically correct:
  risk per trade varies 0.5%–1.5% (winners total +11.04R, losers −10.40R).
  This is now explained in the app instead of looking like an error.
- Real bugs fixed:
  1. **Statistics ignored the account default risk** while Overview used it,
     so the two screens disagreed for the same trades.
  2. **Trades without any risk were silently dropped** from Total R (one
     account had 8 of 9 trades without risk: +$1,373.90 but −1.00R). They are
     now counted and shown, with a "Fix" link to exactly those trades.
- No historical record was modified.

New in the Overview: "How is it calculated?" — formula, each account's net
P&L, average risk and R, the total for the current measurement basis, average
R, an explanation when R and $ differ in sign, and automatic data checks (trades
using the default risk, trades without risk, commission included, open trades
excluded) with **Fix** links (`/journal?risk=estimated|missing`).

## 2. User Guide
- **Welcome** (first visit only): Start guided tour / Explore / Skip for now.
- **Tours per screen** (Overview, Journal, Statistics, Calendar, Monte Carlo,
  Trading sessions, Templates, Friends, News…): 1–4 steps with a spotlight,
  Previous/Next/Skip, keyboard; steps whose element isn't on screen are skipped.
- **Tips**: if on, the first visit to a screen offers the tour in a small
  bottom prompt; it never starts by itself.
- **Help (?)** in the top bar: drawer with short answers for the current
  screen, "See the tour again", tips on/off, link to the Help Center.
- **Help Center** (`/help`): every answer, searchable; reset tours or show the
  welcome again.
- **Getting started** checklist on the Overview (account, first trade,
  Overview tour, customize session, close first session), hideable.
- (i) explanations on Overview and Statistics metrics.
- Preferences saved per account (`preferences.guide`).

## 3. Trading Sessions — customizable journal
The trade journal (trade form, table, fields, calculations, evidence, APIs and
the `trades` table) is **not modified**.

- **Templates** (`/sessions/templates`): your formats (default, edit,
  duplicate, delete) and three ways to create one: **Build it with 3
  questions** (style, analysis, focus), **Choose a template** (Standard,
  Technical analysis, Psychological preparation, Minimal, Intraday Smart Money,
  Quick scalping, Weekly swing — with preview), **Start blank**.
- **Editor**: name; "Before trading" / "When closing" tabs; suggested
  questions; sections; field types short/long text, number, dropdown, multiple
  choice, checklist, rating 1–5, date/time, yes/no, instruments (catalog),
  image, link; connected blocks (markets, state, instruments & bias, notes,
  scenarios, chart, session summary, broken rules, bias review, followed plan,
  execution rating, did well, improve, lesson for tomorrow); label, help text,
  required/optional, options; drag-and-drop or ↑/↓ (mobile); confirmation
  before removing; live preview; "Try it" without saving; "Use every time".
- **Start trading session**: the pre-market shows your template's questions;
  "Lesson from last time" banner; "Change" (if several) and "Customize"; the
  pre-market **auto-saves** on the server (Saving… / Saved / Unable to save);
  Next is enabled when required answers are filled. The first time (no
  template) the button leads to the setup page.
- **Post-market** (`/sessions/[id]/review`), reached by "Close session and
  review": session summary (time, trades, wins/losses, R and $), broken rules
  (incl. trades inside the news window) and bias review filled from the
  journal; your template's questions; auto-save; "Complete post-market".
- **Statuses**: Pre-market completed (session open) → Session completed
  (closed) → Post-market completed.
- **History**: status on each card; detail tabs Pre-market / Session overview /
  Post-market; "Complete post-market" when pending. **Calendar**: View
  pre-market / View post-market on demand.
- Each session keeps a **snapshot** of its template, so editing or deleting a
  template never changes past sessions. Sessions recorded before this update
  are shown with the original format.

## 4. Supabase
Pending migration `20261211120000_session_templates_guide.sql` (additive):
- `preferences.guide` jsonb (default `{}`).
- `session_templates` (owner RLS; one default per user; size limits).
- `session_drafts` (owner RLS; one per user).
- `trading_sessions`: `template`, `pre_answers`, `post_answers`, `lesson`,
  `execution_rating`, `post_completed_at` (all defaulted/nullable).
- View `trading_session_records` extended; `start_trading_session` stores the
  snapshot and answers, clears the draft and counts template use;
  `update_trading_session` saves answers (post-market only after closing).
- Storage: owner-only `{user}/answers/` folder for images in template fields.

## 5. Tests
`npx vitest run`: **210 passed**, 13 skipped (opt-in). New: R-multiple (6:
formula, commission, default/missing, sign, multi-account, Overview =
Statistics), templates library (5), templates migration (5: existing data
byte-identical, privacy, snapshot immutability, post-market only after close,
guide per user), help content parity (2). Production-copy rehearsal of the new
migration (6 users, 12 accounts, 118 trades): every trade, account, balance,
preference and share unchanged; statistics identical; write paths work (export
deleted). `next build` succeeds.

## 6. Evidence
`evidence-2026-12-b/` (local): screenshots and videos of the curve
interaction, R audit, welcome/tour/help drawer/Help Center, templates hub,
editor, start pre-market with auto-save, post-market, history tabs, calendar
pre/post-market, iPhone, Android, tablet and light theme. Recorded on the local
dev server with mocked API data; backend behaviour is covered by the SQL tests
and the production-copy rehearsal.

## 7. Pending
- Apply the migration to production, then push/PR/deploy (code first would
  break the new screens).
- Statistics totals for accounts that rely on the default risk % will change
  slightly after deploy (that is the bug fix).
- Friend profiles show other users' sessions with the original format (their
  template answers are not shared yet).
- Live check signed in with your account after deploy.
