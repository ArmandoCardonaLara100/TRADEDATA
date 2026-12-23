# Part 1 — Funding Simulator corrections · report

Branch `fix/funding-simulator-math` (cut from `feat/community-foundation`, which is what production ran) · commits `e8b6c5c`, `79fa3c7` · live as `dpl_T87oQkKmwCF6bDmeW1DkyZfjPC2b` on https://www.tradingdata.tech · nothing pushed or merged to `main`.

## Root cause of the hidden time limit

`src/lib/simulation/funding.ts` had `PHASE_DAY_CAP = 120`. When a phase had no maximum days, the day loop used `phase.maxDays ?? PHASE_DAY_CAP`, so every path stopped after **120 trading days**. Paths still open at that point were counted as `unresolved` ("Sin resolver"). The same 120 also sized the fan-chart buffer.

- **Where the limit was applied:** only in the engine. The UI sends `maxDays: null` for an empty field, the schema keeps `null`, and the worker passes the input through. No timeout anywhere was read as a failure.
- **What it stopped:** each path separately, not the whole run.
- **Modes affected:** Manual and Mis trades use the same loop, so both had the bug.
- **Proof:** an exact calculation (dynamic programming over the ±1 R random walk, target +8 R, loss −10 R) gives these results:

| Stop after | Pass | Max loss | Unresolved |
|---|---:|---:|---:|
| 120 trades (old engine) | 45.66 % | 34.57 % | 19.77 % |
| 20 000 trades (new) | 55.56 % | 44.44 % | 0.00 % |

The first row is exactly what you saw live (45.7 / 34.6 / 19.7).

**Units and boundaries checked:**
- Target and loss are measured from the phase's starting balance.
- Risk is fixed for the phase (1 % of the starting balance = $100 on $10 000), not compounded.
- All rules are checked after every trade. Touching a boundary counts as reaching it.
- With these inputs the boundaries are exactly +8 R and −10 R.
- One real floating-point risk existed. Example: two 0.05 % trades on a $12 345.67 account land 1e-12 below a 0.1 % target. A tolerance of 1e-9 × the account now handles that.

## Exact stopping-condition changes

- **Días máximos has a value:** the limit is enforced. A path that reaches it without passing or failing is `timeout` ("Se acabó el tiempo").
- **Días máximos empty:** no time limit. Each path keeps trading until it reaches the target or a loss limit.
- **Safety cap:** `SAFETY_TRADE_CAP = 20 000` trades per path, counted across the challenge phases. Only a path that reaches it is `unresolved`. It is never shown as a firm rule and never counted as "Se acabó el tiempo".
- **Extra day safeguard:** `SAFETY_DAY_CAP = 400 000` days. It covers inputs with almost no trades per day (an average of 0 would otherwise never end), and those paths are also `unresolved`.
- **Fan chart:** it keeps a window of at most 500 trading days (memory). Below the chart, a note says how many attempts went on longer: "La gráfica muestra los primeros 313 días… 1.9 % siguieron más tiempo". Pass and fail rates always use every trade.
- **Funded period:** unchanged (fixed number of months).

## Mathematical regression test

`tests/funding-stopping.test.ts` runs the real engine: 10 000 paths, seed 20261222, no maximum days.

| | Pass | Max loss | Daily | Timeout | Unresolved |
|---|---:|---:|---:|---:|---:|
| Test result | **55.75 %** (95 % range 54.77–56.72) | 44.25 % | 0 | 0 | **0.0 %** |
| Required | 54.6 – 56.6 % | the rest | | | 0.0 % |

The longest path in this run took 644 trades, far below the 20 000 cap. The browser shows the same numbers: 55.8 % / 44.3 % / 0.0 % in all three layouts tested.

## Safety-cap tests

All in the same file, all passed:
1. Empty Días máximos: a path still open after 300 days keeps going and passes on trade 308.
2. Días máximos = 30: the same path stops on day 30 as `timeout`.
3. Target before the cap passes. The exact boundary counts, including the floating-point case above.
4. Max loss before the cap fails with `max` after 10 trades.
5. A path that can never end (0 R wins and losses) stops at exactly 20 000 trades and is `unresolved`.
6. `unresolved` only comes from the cap:
   - with a configured maximum, the same inputs give `timeout`;
   - with almost no trades per day, the day safeguard also gives `unresolved`;
   - two phases share the 20 000 trades of one path.
7. The tooltip text in ES and EN, with identical keys in both languages.

**Speed:**
- Your configuration: 88 ms for 10 000 paths. The best-risk sweep (8 runs) takes 0.53 s.
- Worst case, risk 0.01 %, where every path runs to 20 000 trades: 4.7 s for 10 000 paths. It runs in the background worker, with the progress bar.

## Chart formatting

- New `axisPercent()` in `src/lib/format.ts`, built on the shared number formatter. It gives `−18 %` (true minus U+2212, no-break space, no forced decimal) and `12 %`, `2.5 %` (tested in ES and EN).
- Both simulator charts (fan chart and possible paths) now use it.
- The fan tooltip now uses `percent()` instead of `toFixed(1)%`.
- The friend view and the PDF use the same helpers. The screenshots show `−10 %` and `−11 %` on the axes.

## Resumen card

"Explora lo que podría ocurrir · Abrir Monte Carlo" became:
- **Simulador de fondeo** · "Calcula qué tan probable es pasar un challenge con tus propios trades." · **Abrir simulador**, linking to `/funding-simulator` (same card component).
- English: "Funding simulator · Work out how likely you are to pass a challenge with your own trades. · Open simulator".

## Remaining Monte Carlo references

**Changed (visible to users):**
- **Help center:** the "Monte Carlo" topic and tour are gone in ES and EN. The funded-accounts FAQ now says "From the funding simulator…".
- **Landing page:**
  - section text, FAQ question and answer, image label, image description and meta description;
  - the image itself is a new screenshot of the simulator in manual mode with made-up inputs (`public/landing/funding-simulator.png`).
- **Friends:**
  - the permission and tab are now "Simulador de fondeo";
  - the view runs the funding engine on the friend's realized R, with one phase (8 / 10 / 5 %, static, risk 1 %);
  - without shared amounts, only trades with a recorded risk % are used.
- **PDF export:** the section is "Simulador de fondeo" and shows the latest Funding Simulator run in this browser: inputs, rates and fan chart, no money. The old Monte Carlo run is ignored.
- **Other labels:**
  - admin feature label;
  - older saved scenarios are labelled "Simulación (anterior)";
  - the funded workbook hint;
  - unused `app.monteCarlo` and `menu.d.monteCarlo` keys removed.

**Kept on purpose (needed for compatibility, not shown as "Monte Carlo"):**

| Reference | Why it stays |
|---|---|
| `/monte-carlo` route → redirects to `/funding-simulator` | old links and bookmarks |
| friend permission key `monte_carlo` (database column, `friend_dataset`, request/approve APIs) | existing friends' permissions are stored under it |
| analytics feature `monte_carlo`, events `monte_carlo_viewed` / `simulation_run` | keeps the admin adoption history continuous |
| PDF section key `montecarlo` | users' saved export preferences |
| scenario kind `simulation` and `fromLegacy()` | older saved Monte Carlo scenarios still open in the simulator |
| `src/features/monte-carlo/`, `src/lib/simulation/monte-carlo.ts`, `simulation.worker.ts`, the `monte.*` messages, `public/landing/montecarlo.png` | no longer reachable or linked; removing them is a cleanup for later, nothing visible |
| code comments ("Monte Carlo of a prop-firm evaluation") | describe the method, not the old page |
| **Legal texts** (`aviso-de-privacidad.md`: "simulaciones de Monte Carlo"; the live /aviso-de-privacidad shows it) | your legal source files are authoritative and I did not edit them. The wording is still accurate, since the simulator is a Monte Carlo method. Change it only if you want to. |

---

## 1. Implementation summary
- The engine no longer has a hidden 120-day limit. A configured maximum gives "Se acabó el tiempo", and only the 20 000-trade safety cap gives "Sin resolver".
- The four failure reasons have tooltips.
- Chart labels use the shared formatter.
- The Resumen card now opens the simulator.
- The friend view and the PDF run on the new engine.
- Monte Carlo wording is gone from everything users see.

## 2. Important files changed
- **Engine:** `src/lib/simulation/funding.ts`.
- **Simulator page:** `src/features/simulator/funding-simulator.tsx`, `src/lib/simulator-messages.ts`, `src/lib/format.ts`.
- **Resumen:** `src/features/dashboard/dashboard.tsx`, `src/lib/interface-messages.ts`.
- **Friends:** `src/features/friends/friend-profile.tsx`, `src/lib/trade-update-messages.ts`.
- **PDF:** `src/lib/report/{journal-model,journal-pdf,simulation-summary}.ts`, `src/features/report/export-pdf.tsx`, `src/lib/report-messages.ts`.
- **Help and landing:** `src/lib/help-content.ts`, `src/lib/i18n.tsx`, `src/lib/nav-messages.ts`, `src/lib/admin-messages.ts`, `src/features/landing/landing-page.tsx`, `src/app/page.tsx`, `public/landing/funding-simulator.png`.
- **Tests:** `tests/funding-stopping.test.ts` (new), `tests/journal-pdf.test.ts` (new PDF test).

## 3. Database changes
None. No migration and no production data touched. Saved scenarios are read as before.

## 4. Git branch
`fix/funding-simulator-math`, pushed to GitHub. Not merged anywhere, and nothing went to `main`.

## 5. Commit hash
- `e8b6c5c`: engine, interface, references.
- `79fa3c7`: landing FAQ and meta description.
- The report commit follows these.

## 6. Tests passed
- **Full suite:** 66 files, **616 passed** (`npx vitest run`), including:
  - the 9 new stopping-condition tests;
  - the new PDF test (ES and EN, no money, missing run);
  - the earlier 18 simulator tests unchanged.
- **Type check:** `npx tsc --noEmit --incremental false` is clean.
- **Browser checks** (Playwright against the dev server, synthetic data, script saved at `/private/tmp/claude-501/s/578738782838/scratchpad/part5-browser.test.ts`):
  - your configuration gives 55.8 % / 44.3 % / 0.0 % at 1440 ES dark, 1024 EN light and 390 ES light, with no horizontal overflow;
  - the tooltip text is correct in ES and EN;
  - with Días máximos = 30: 14.9 % pass, 77.9 % "Se acabó el tiempo", 0.0 % unresolved;
  - the latest run is saved for the PDF;
  - the Resumen card text and link are right in ES and EN, with no overflow at 390 px;
  - Help, Amigos and the friend's simulator view show no "Monte Carlo".

## 7. Tests failed
None.

## 8. Tests not run
- **Lint:** the repository has no lint configuration, as in earlier parts.
- **Production rehearsal tests (16 skipped):** they need a backup folder, and this part has no migration.
- **No end-to-end test against the live site signed in:** the browser pane is not signed in.
- **Browser console:** one error appeared on the Amigos preview, caused by my preview stub. It returned `{ok:true}` for `/api/community/connections`, while the real endpoint returns both lists (covered in Part 4's tests). It is not an application error.

## 9. Production build status
`next build` passed on the branch (twice, once per commit), listing `/funding-simulator` and `/monte-carlo`.

## 10. Screenshots and exact paths
All under `docs/dec-22/screenshots/`, synthetic data only:
- `P1-sim-1440-es-dark.png`, `P1-sim-1024-en-light.png`, `P1-sim-390-es-light.png`: your configuration, results, tooltip and `−10 %` axis.
- `P1-sim-tooltip-1440-es-dark.png`: the "Sin resolver" tooltip.
- `P1-resumen-card-es-dark.png`, `P1-resumen-card-en-light.png`, `P1-resumen-card-390-es-dark.png`.
- `P1-friend-sim-es-dark.png`, `P1-friend-sim-en-light.png`: the friend's "Simulador de fondeo" tab.

## 11. Vercel deployment URL
https://tradedata-gy3mi1krp-armandocl100-4009s-projects.vercel.app, promoted to https://www.tradingdata.tech. Deployed with the clean copy of the branch, as before; the production branch setting was not changed.

## 12. Deployment ID and status
`dpl_T87oQkKmwCF6bDmeW1DkyZfjPC2b`: Ready, target production, currently on www.tradingdata.tech (checked with `vercel inspect`). The earlier `dpl_7gta8uXvY3RPBQspdLtNK81B4z99` (first commit only) was replaced by it.

## 13. Live verification results
All signed out:
- **Smoke test:** passed.
- **Landing (`/`):** 200, with 0 "Monte Carlo" in the HTML. It shows the new FAQ ("¿Qué muestra el simulador de fondeo?"), the meta description and `funding-simulator.png` (served with 200).
- **Redirects:** `/monte-carlo` and `/funding-simulator` both return 307 to sign-in.
- **Community (Part 4) still live:**
  - `/comunidad/reglas` and `/register` return 200;
  - the community API returns 401;
  - an unknown `/@nobody_xyz` shows the unavailable page.
- **Not checked live, because they need your sign-in:**
  - the simulator itself on production;
  - the Resumen card on production;
  - a PDF export with a simulation.

## 14. Remaining issues or limitations
- **Signed-in check:** worth doing on production with your configuration: 50 % · +1/−1 R · 1 % · 1 trade/day · 8 % / 10 % / daily 100 % · static · Días máximos empty. It should show about 55.8 % and 0.0 % "Sin resolver" with seed 20261222.
- **Extreme inputs** (for example risk 0.01 % against an 8 % target) take about 5 s, because every path runs to the safety cap. The result is honest: 100 % "Sin resolver", with the tooltip explaining why.
- **Friend R without shared amounts:** money arrives as % of the account. So the friend views' R for stop-based trades (risk in money from price × lots) does not match. This is older behaviour in the friend journal too; the new simulator view avoids it by using only recorded risk %. Fixing the journal side would need a server change.
- **`main`:** still behind the live site (it has none of the roadmap parts nor this fix).
- **Unreachable old Monte Carlo code and image:** left in place (see the table above).
