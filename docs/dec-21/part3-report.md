# Part 3 — Simulador de fondeo · report (22 Dec 2026)

## 1. Implementation
- **Menu:** "Simulador de fondeo" ("¿Qué tan probable es pasar tu challenge?") replaces Monte Carlo. `/monte-carlo` redirects to `/funding-simulator`, and Cuentas fondeadas' old bankroll tab (`?tab=bankroll`) redirects to the simulator's budget section. Cuentas fondeadas now shows only phases, limits and payouts. Its "Simular si pasaría un challenge" link opens the simulator with that account selected.
- **Inputs:**
  - "Mis trades" bootstraps the realized R of the chosen account's closed trades. Trades without a known risk are counted and left out, never guessed. Under 30 trades: "Con menos de 30 trades el resultado es poco confiable".
  - Manual mode: win rate, average win (R), average loss (R).
  - Risk % defaults from the account's default risk. Trades per day: average and maximum.
  - Firm rules: a template (FundedNext Stellar 2-Step, Stellar Lite, FTMO 2-Step, from Part 2) or Personalizada. 1 or 2 phases, each with target, max loss, daily loss, drawdown type, minimum days and maximum days. Funded account: max and daily loss, drawdown, split, payout every 14 or 30 days, first payout after N days. Challenge fee and account size.
  - Simulation: 10 000 attempts, 3 funded months, a seed and "Cambiar semilla". The active phase's rules prefill the form.
- **Results:**
  - headline probability with a 95 % range (Wilson), per-phase rates, and failure reasons (pérdida diaria / pérdida máxima / se acabó el tiempo / sin resolver)
  - median trading days to pass
  - fan chart (P5/25/50/75/95, cumulative result in % of the account) with a "Rutas posibles" switch showing 60 attempts
  - EV = P × average payouts × split − fee; break-even = fee ÷ (payouts × split)
  - budget: floor(budget ÷ fee) attempts, 1 − (1 − P)^N, ceil(ln 0.1 ÷ ln(1 − P)), with the edge cases (no fee, never passing, always passing, budget below one fee)
  - best risk from 0.25 % to 2.00 % in 0.25 steps, chosen by EV (by pass probability when no payout is possible)
  - the disclaimer, in the spec's exact wording plus the sample size
- **Saved scenarios:** a new kind, `funding`. Older Monte Carlo and bankroll scenarios are listed and tagged "(anterior)". When opened they are converted, and their stored rows are never rewritten.
- **Tours:** full tour step 8 is now "Simulador de fondeo" with the spec's exact text, highlighting the menu item. The simulator also has its own 4-step page tour.

## 2. Architecture
- `src/lib/simulation/funding.ts` is a pure, number-based engine.
  - Each day the number of trades is Binomial(max, average ÷ max), so the mean equals the average and the count never exceeds the maximum.
  - Risk = risk % × the phase's starting balance, fixed for the phase.
  - Rules are checked after every trade in this order: daily loss (from the day's starting balance), then max loss (drawdown model), then target plus minimum days. Maximum days are checked after the day.
  - Phases are sequential and each starts at the account size. In the funded months, payouts follow the firm's calendar (trading days × 7 ÷ 5). Profit is withdrawn and the balance resets.
- **Drawdown model:** `numericDrawdown` in `src/lib/analytics/drawdown.ts` is the number twin of the Part 2 model. A test checks that it gives the same floors as the stage ledger on 150 random sequences.
- **Determinism:** path i always uses its own stream (mulberry32 seeded from the seed and i), and every day consumes exactly 2 × max draws. So day k of path i sees the same randomness at every risk level (common random numbers for the sweep).
- **Worker:** `src/workers/funding.worker.ts` runs the engine. `funding-messages.ts` holds the testable handler; replies carry a request id, so a late answer never overwrites a newer run.
- **Data access:** `GET /api/simulator/sample?account=` returns only R values, counts, templates and the active phase's rules, for an account the user owns (ownership checked server-side).

## 3. Files changed (key)
- New:
  - `src/lib/simulation/funding.ts`, `src/lib/simulation/funding-input.ts` (schema, defaults, templates, legacy conversion)
  - `src/workers/funding.worker.ts`, `src/workers/funding-messages.ts`
  - `src/features/simulator/funding-simulator.tsx`, `src/lib/simulator-messages.ts`
  - `src/app/(workspace)/funding-simulator/page.tsx`, `src/app/api/simulator/sample/route.ts`
  - `supabase/migrations/20261225120000_funding_scenarios.sql`, `tests/funding-simulator.test.ts`
- Changed:
  - `src/lib/navigation.ts`, `src/lib/nav-messages.ts`, `src/lib/i18n.tsx`, `src/lib/full-tour.ts`, `src/lib/tour-messages.ts`, `src/lib/help-content.ts`
  - `src/app/(workspace)/monte-carlo/page.tsx` (redirect), `src/app/(workspace)/funded-accounts/page.tsx` (bankroll redirect)
  - `src/features/funded-accounts/funded-accounts.tsx`, `src/features/workspace/scenarios.tsx`, `src/lib/validation/schemas.ts`, `src/lib/server/repository.ts`
  - Tests: `tests/navigation.test.ts`, `tests/full-tour.test.ts` (menu and copy expectations updated on purpose)

## 4. Database — `20261225120000_funding_scenarios.sql` (applied 22 Dec 2026)
- **Change:** the `scenarios.kind` check also allows `'funding'`. Nothing else changes.
- **Idempotency:** guarded, and a rerun on the production copy changed nothing.
- **Data preservation:** on a full production copy (45 tables), no row in any table changed.
- **RLS:** policies are unchanged; scenarios stay owner-only. The test shows another user reads none.
- **After the migration:** production still has its 1 Monte Carlo scenario, byte for byte (input identical to the backup, same md5), plus 189/189 trades, 13/13 stages and 31/31 accounts.
- **Rollback:** promote the previous build `dpl_3gUrXogqQM7kDjjJnMAbSnSq7KTi`. The wider check is harmless to old code.
- **Backup:** `~/TradeData-backups/` (the folder ending `-before-simulator`).
- **Legacy scenario migration status:** the 1 stored Monte Carlo scenario is untouched and opens in the simulator converted. Its conversion: manual mode, 35 % / 2R / −1R, risk 0.5 %, one phase 8 % / 10 % static, one trade a day for at most 100 days, the same seed. There are no bankroll scenarios in production; the conversion is tested.

## 5. Git
- Branch `feat/funding-simulator` (from Part 2), commit `b688735`, pushed. Nothing pushed or merged to `main`.

## 6. Tests
- **Totals:** 591 passed, 16 skipped (production-rehearsal checks for older migrations).
- **Spec tests, all executed and passing:**
  1. 50 % win, ±1R, risk 1 %, target 8 %, max loss 10 % static: **55.0 %** (95 % range 54.0–56.0). The exact value is 10 ÷ 18 = 55.6 %, so the result is within ±1 pt. 1 path out of 10 000 was unresolved.
  2. Daily loss 2 % with 5 losing trades a day: every path fails on day 1 with reason "daily", and its curve ends at −2 %.
  3. Each drawdown model, on scripted trades: the same sequence passes static and end-of-day but breaks real time. The simulator's floors equal the stage ledger's.
  4. Seed: the same seed gives an identical result, and another seed a different one.
  5. P = 0.42, N = 3 → 80.4888 %, plus the edge cases.
  6. Account 2.1 equivalent (synthetic): R = +2, +1, +2, −1, average +1.0, warning flag on.
  7. Saved scenarios: the database accepts `funding`, a legacy row is unchanged after the migration, the conversions are exact, another user sees nothing, and the API schema refuses bad rules.
  8. Worker: progress, then the result, then the sweep, all with the request id; bad input gives an error reply.
- **Also tested:**
  - EV and break-even formulas, the Wilson interval
  - payouts with the split
  - the best-risk table (8 levels, chosen by EV)
  - the redirects (`/monte-carlo`, `?tab=bankroll`)
  - menu, tour step 8 and the simulator tour targets
- **Browser (Playwright, dev server, synthetic data), no page or console errors:**
  - auto-run on load
  - same seed gives the same headline, "Cambiar semilla" gives a new seed and result
  - 60 route lines
  - the FTMO template fills 10 / 10 / 5 / 4
  - the legacy scenario opens tagged and converted
  - 4-trade warning in EN at 390 px with no overflow
  - no-accounts manual mode with templates
  - simulator tour: 4 of 4 steps highlighted
  - full tour step 8 with the exact text, ES 1440 and EN 390
- **Not run:** lint (no configuration).

## 7. Build
- `next build` passed (`/funding-simulator` and the `/monte-carlo` redirect are listed).

## 8. Screenshots (synthetic data)
- `docs/dec-21/screenshots/P3-simulator-1440-dark-es.png`, `P3-routes-1440-dark-es.png`, `P3-legacy-scenario-1440-dark-es.png`
- `docs/dec-21/screenshots/P3-low-sample-390-light-en.png`, `P3-manual-no-accounts-1440-light-es.png`
- `docs/dec-21/screenshots/P3-tour-simulator-1440-light-es.png`, `P3-full-tour-step8-1440-dark-es.png`, `P3-full-tour-step8-390-dark-en.png`

## 9. Deployment
- https://www.tradingdata.tech serves `dpl_FcZhmxQvDQ1Qomyt9x6EV5uydek4` (Ready). Built from a clean clone with `--skip-domain`, then promoted.

## 10. Live verification
- Smoke test passed: public pages return 200, workspace pages redirect to sign-in, `/dev-preview` returns 404, and the APIs return 401.
- `/funding-simulator`, `/monte-carlo` and `/funded-accounts?tab=bankroll` redirect to sign-in when signed out.
- The sample endpoint returns 401 with and without an account, and saving a scenario returns 401.
- Production data was checked after the migration (point 4).
- **Not done:** a signed-in run on the live site, because the browser pane is signed out.

## Simulation benchmark and determinism
- **Engine (Node):** 10 000 paths, 2 phases plus 3 funded months: 85–94 ms over three runs. The 8-level sweep at 2 000 paths took 92 ms.
- **Browser (dev server, real Web Worker):** the engine reports 0.10–0.14 s for 10 000 attempts. Click to result, including the full 8 × 10 000 best-risk sweep: about 0.99 s over three runs. The spec limit is 3 s.
- **Determinism:** the same seed gives an identical result object, in the unit test and in the browser (94.3 % again). A new seed gave 93.9 %.

## Mathematical validation
- **Gambler's ruin:** 55.0 % vs exact 55.6 % (within the ±1 pt tolerance; the exact value is inside the 95 % range).
- **Bankroll:** 1 − 0.58³ = 0.804888 exactly. EV and break-even match the hand values (0.25 × 800 − 100 = 100; 100 ÷ 800 = 12.5 %).
- **Old vs new engine:** on the legacy production-style scenario, the new engine gives 36.6 % passing and 8.4 % failing; the old engine gave 36.7 % and 8.6 %. The old "unresolved" now shows as "se acabó el tiempo", since its trade limit is a day limit.

## 11. Remaining issues
- **Signed-in live check** waits for you.
- **Modelling choices:**
  - Reaching the target before the minimum days does not stop trading: the trader keeps trading at the same risk until both hold. This is conservative.
  - Daily loss is measured from the day's starting balance, as a % of the initial balance.
  - No open-trade equity (as in Part 2).
- **Journal PDF:** it still shows the last Monte Carlo run saved on this device, if any. Simulator results are not in the PDF yet.
- **Friends:** a friend's shared "Monte Carlo" view still uses the old engine.
- **Analytics:** the simulator records its views and runs under the existing "monte_carlo" analytics key, so the admin counts continue.
