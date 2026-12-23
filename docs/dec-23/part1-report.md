# Part 1 — Funding Simulator results redesign (Dec 23)

Live on www.tradingdata.tech: deployment `dpl_9voDQ9TeFAKmUFLZR4puPfWbzwd8`, promoted and checked with `vercel inspect`.

Design reference: `docs/simulador/simulador-opcion-a.html` and `.png`, extracted from `TradeData simulador opcion A.zip`. The zip held only those two files and nothing in `docs/` was overwritten. The HTML is a static mockup with no scripts, so the structure and copy came from the HTML, the proportions and colours from the PNG, and the behaviour from the prompt.

## 1. Implementation summary

Only the results column changed. The left "Tus datos" column, every input, account and period selection, manual mode, the engine's rules and random draws, the seed, the 10,000 paths and the worker are unchanged.

The results column now has five blocks, in the prompt's order:

1. **La respuesta**
   - EV badge (green/red, from the real EV).
   - "De cada 100 challenges que compres, X pasan y Y te pagan al menos un retiro." (blue / green).
   - Three metrics: Probabilidad de pasar (with the no-edge comparison), Probabilidad de cobrar, Valor de cada intento.
   - The "Así se calcula" equation.
2. **Lo que tienes que saber**
   - **Tu cuenta real:** the real loss budget with the account size crossed out, the risk as a fraction of the budget, "Aguantas N pérdidas seguidas", and the streak gauge (median, 95th percentile and the account-lost line).
   - **Retiros en 3 meses fondeado:** three figures, three "N de 100" bars, and the share of funded accounts that blow up.
3. **El orden de tus trades decide**
   - 90 Phase 1 paths with "Pasas" and "Pierdes la cuenta" reference lines. "Rutas" is the default; the "Bandas | Rutas" switch keeps the old band chart.
   - Legend, plus the most frequent, middle and 1-in-20 net results.
4. **¿Cuánto arriesgar por trade?**
   - The table: the existing risk levels plus your own, if it isn't one of them.
   - Tags: Pasivo / tu riesgo / Más rentable / Agresivo.
   - EV bars, the explanatory sentence, and a "Usar X %" button that reruns everything.
5. **Piénsalo como negocio**
   - The Presupuesto input (kept), the sentence with (1 − q)^n and cost ÷ q, and the 1 / 3 / 5 / 10 attempt cells with red/amber/green colours.

**Footer:** an amber "Muestra chica" chip (own trades only, fewer than 30), then "10,000 intentos · margen ±X % · Es una simulación, no garantiza resultados futuros." The seed and timing line stays below it.

**Removed as cards:** "Por qué no pasaron los demás", "¿Vale la pena?", "Tu presupuesto" and the old "Mejor riesgo por trade" table. Their information now lives in the five blocks. Their now-unused texts were removed too.

**Tooltips:** every block title and every metric has a "¿Cómo se calcula?" tooltip (20 in total), in Spanish and English. They open by mouse, keyboard and touch, are readable by screen readers, and stay inside the screen.

## 2. Architecture and decisions

- **One result model.** `runFunding` returns a single `FundingResult`. The engine now also records, per path:
  - payout events and the first-payout day;
  - the longest losing streak in the challenge phases;
  - the net result (trader payouts − fee);
  - Phase 1's daily curve and how it ended, for paths 0–89.

  It also exposes the counts and percentiles the blocks need (`funded.*`, `pCollect`, `net`, `streak`, `margin`, `sample`). The derived display values (fraction label, equation precision, budget numbers, tags, sentence variant) are pure functions in `src/lib/simulation/funding-view.ts`. No block recomputes a metric.
- **The engine's behaviour is unchanged.**
  - No draw was added or moved. The new fields are only read from values the loop already had.
  - Test A, the Dec 22 tests and determinism tests all pass unchanged.
- **Comparison runs, in the worker, for one request:**
  1. the main run;
  2. the no-edge benchmark: the same input with only the win probability changed;
  3. the risk table: the same seed and paths at each risk, using the same random draws.
  - The table's current-risk row is the main run's own numbers, so it always equals Block 1.
  - The whole request takes 0.62 s for the design example (test limit 8 s).
- **Stale results can't overwrite new ones.**
  - Each run has a request id; replies from an older run are ignored. This was already in place.
  - The blocks read the inputs the run was made with, not the live form. Only the budget is live, because Block 5 needs no new simulation for it.
  - "Usar X %" sets the risk field, keeps every other input and the seed, and reruns.
- **Breakeven trades:** a trade with R = 0 ends a losing streak, like a win. The manual mode never produces one; "Mis trades" can.
- **Percentile definition** for the streaks and net results: nearest rank (the smallest value with at least q of the paths at or below it), over all 10,000 paths. Medians of days use the engine's existing interpolated median.
- **"Lo que más se repite" (mode):**
  - fixed bins with width = the fee (1 % of the account if the fee is 0), starting at −fee, so every attempt that gets nothing back lands in one bin;
  - the shown value is the middle value of the fullest bin; ties go to the lower bin;
  - the bins don't move between runs.
- **Sampling margin:** 1.96 × √(p(1 − p)/N) in percentage points, from the unrounded p. With fewer than 10 passes or 10 failures the wider half of the Wilson interval is used instead, and the tooltip says which. It describes simulation noise, not future results.
- **Small-probability display** (shared `probability()`):
  - one decimal;
  - two decimals below 0.1 % ("0.06 %");
  - "< 0.01 %" for a non-zero value below 0.005 %;
  - "> 99.9 %" for a value just below 100 %;
  - so a real chance never shows as 0.0 % or 100.0 %.
- **No-edge benchmark with your own trades:** each trade is drawn from your own wins with probability p0, otherwise from your own losses, and the share of 0 R trades is kept. The expectancy is zero, and win and loss sizes match your trades. If your trades have no wins or no losses there is no benchmark, and the block says so.
- **Colours:** Palette B tokens only (`--primary`/`--primary-text`, `--profit`, `--loss`, `--warning`, surfaces and borders), in light and dark.
  - The blocks use container queries, so they follow the results column's width rather than the window's.
  - At 1440 px the column is 656 px: the three metrics, the chart with its figures, and the budget block sit side by side, while the two Block 2 cards stack.
  - At 390 px everything is full width. The risk table scrolls sideways inside its own box, like other tables in the app.

## 3. Files changed

| File | Change |
|---|---|
| `src/lib/simulation/funding.ts` | New per-path fields and result model; `riskTable`, `noEdgeBenchmark`, `noEdgeWinRate`, `rankPercentile`, `netMode`, `samplingMargin`, `lossesToFail` |
| `src/lib/simulation/funding-view.ts` | New: derived display values |
| `src/features/simulator/funding-results.tsx` | New: the five blocks |
| `src/features/simulator/funding-simulator.tsx` | Uses the new blocks; old cards removed; left column untouched |
| `src/workers/funding-messages.ts` | Main run, benchmark, risk table |
| `src/lib/simulator-messages.ts` | New `sim.r.*` texts (ES/EN); unused old texts removed |
| `src/lib/format.ts` | `probability`, `moneyDigits`, `signedMoneyDigits`, `signedPoints`; a value that rounds to zero is never signed ("−0.0" fixed app-wide) |
| `src/components/info-tip.tsx` | Optional title; line breaks kept |
| `src/app/system.css` | New result styles; old card styles removed |
| `src/lib/help-content.ts` | The guided tour's two simulator steps now point at the new blocks, with updated text |
| `docs/simulador/` | The approved design reference |
| `tests/funding-results.test.ts` | New, 26 tests |
| `tests/funding-simulator.test.ts` | One test moved from the old routes to the new 90-path sample |
| `tests/journal-pdf.test.ts` | Text extraction no longer reads the PDF's random file ID (see point 7) |

## 4. Database

None. No migration, no RLS change and no production data touched.

## 5. Branch and commits

Branch `feat/funding-simulator-results-redesign`, cut from the Part 0 branch and pushed. Not merged, nothing on `main`.

| Commit | What |
|---|---|
| `93c4a27` | The redesign |
| `bfb01de` | Unused old texts removed; "Sin resolver" tooltip keeps its full explanation |

This report and its screenshots are in a third commit.

## 6. Tests passed

**Full suite:** 671 passed, 16 skipped (the production rehearsal, which only runs against a backup). Type check clean. All results below are on the real engine with 10,000 paths and seed 20261222.

**Test A** (50 %, ±1 R, risk 1 %, one phase, 8 % target, 10 % static, no daily, no maximum days):
- pass **55.0 %**, against an exact 55.56 %; within ±1 point;
- unresolved **0**;
- the exact value is also checked in the test.

**Test B** (40 %, +1.5 / −1 R, risk 1 %, 6 % target, 4 % static, no daily):
- **Checked first, as the prompt asks.** The exact first-passage probability under the engine's rules (half-R steps +3 / −2, pass at ≥ +12, fail at ≤ −8, a touch counts) is **39.66 %**. So 38–42 % is consistent and was implemented as written.
- p0 = 1 ÷ 2.5 = 40 %. In this case the benchmark is the input itself, so both pass 39.55 %. The test asserts 38–42 % and closeness to the exact value.
- The benchmark run is identical to the same run with win rate p0: same draws, only the probability changes.
- With your own trades, the benchmark's expected R is 0 (|mean| < 0.001 over 200,000 grid draws). It keeps a 20 % share of 0 R trades and only draws your own R values.

**Test C — consistency:**
- Pass and collect use all paths. Failure causes don't overlap and add up with the passes to 10,000.
- EV = P(funded) × mean payout per funded path − fee. The split is applied once (mean payout = gross × 80 %). The mean of the 10,000 per-path net results equals the EV. The equation's shown parts reproduce the shown EV.
- Payout events, trader total and median first-payout day are recomputed from the 10,000 paths and match.
- Payout schedule: first at 14 calendar days, then every 14 days → 6 payouts in 3 funded months for an account that is always up.
- Streak median and 95th percentile are recomputed from the same paths and match. The streak rule (a loss extends it; a win or 0 R ends it) passes a scripted case.
- Funded burns count only funded paths that hit a funded loss limit.
- The 90 paths are identical for the same seed, differ for another seed, and each one's ending matches its own path.
- The current-risk row equals the main run, exactly. A non-standard risk (0.8 %) is added to the table, and the other rows are reproducible across tables. Best = highest EV.
- Net mode, median and 95th percentile are recomputed and match. Failures sit in the −$100 bin, and the tie and bin rules are tested.
- Inputs aren't rounded: 0.333 % and 0.33 % give different results.

**Test D — formatting:**
- probabilities as described in point 2;
- true minus signs; no "−0.0" and no "−$0";
- "$1,356" and "10,000";
- no "Monte Carlo" in the simulator text and no hyphen-minus before a number;
- the same text entries in both languages;
- no `toFixed` / `toLocaleString` in the results component;
- the headline reads as one sentence in both languages.

**Derived values:**
- named fractions only when exact (a tenth, a fifth, a quarter, a third, a half; 15 % otherwise);
- N = floor(max loss ÷ risk);
- gauge range;
- (1 − q)^n, cost ÷ q, and the cases q = 0, budget below the fee, and fee = 0;
- colour thresholds; tags (including current = best); the sentence variants.

**Browser** (dev server, synthetic data), 6 combinations (1440 ES dark, 1440 EN light, 1024 EN dark, 1024 ES light, 390 ES dark, 390 EN light):
- 0 page overflow, nothing past the right edge, 0 missing texts, 0 hyphen-minus numbers, 0 "−0.0", 0 "0.0 %", 0 "Monte Carlo", 0 console errors;
- 20 tooltips. Hover shows "¿Cómo se calcula?" inside the screen. Keyboard focus links the tooltip for screen readers. A tap opens one and a tap elsewhere closes it (390 px with touch);
- "Bandas" shows the band chart; "Rutas" comes back;
- the current-risk row matches the three metrics (94.1 % / 91.4 % / +$1,033);
- "Usar 1.50 %" reruns. After it, the 1.50 % row is "tu riesgo" and "Más rentable", and every block shows the new run (83.0 % / +$1,169);
- "Mis trades" with 4 trades shows "Muestra chica: 4 trades. Junta 30 o más para confiar en el resultado"; Manual mode shows no chip.

**The design's own example** ("Ejemplo · Manual: 40 % de acierto, ganas 1.8 R…"; the maximum of trades per day isn't shown in the mockup, 3 assumed):

| | Engine | Mockup |
|---|---|---|
| Pass | 68.8 % | 68.3 % |
| Collect | 59.8 % | 59.0 % |
| Value of each attempt | +$822 | +$826 |
| Mean payout per funded account | $1,339 | $1,356 |
| Reach a payout once funded | 86.8 % | 86 % |
| No-edge pass | 35.3 % | 35 % |
| Payouts on average | 2.9 | 2.9 |
| Per payout | $460 | $464 |
| To the first payout | 14 days | 14 días |
| Collect 3 or more | 41 of 100 | 41 |
| Funded accounts that blow up | 43 % | 44 % |
| Losing streak: typical / 1 in 20 | 6 / 11 | 6 / 11 |
| Most frequent / middle / 1 in 20 | −$100 / +$460 / +$2,844 | −$100 / +$452 / +$2,885 |
| Best risk | 1.50 % | 1.50 % |

The engine matches the mockup within simulation noise, which independently confirms the definitions.

## 7. Tests failed

None at the end. Found and fixed on the way:
- **Formatter bug:** `percent(-0.04)` printed "−0.0 %". Fixed in the shared formatter for the whole app.
- **English headline:** repeated words ("94 pass pass…"). Fixed, and a test now covers it.
- **Unreadable button:** "Usar 1.50 %" had blue text on blue in light mode, because a colour class collided with the button's. The results' text-colour classes are now `t-*`.
- **Guided tour:** its two simulator steps pointed at the removed cards. They now point at the new blocks.
- **PDF test:** its text extractor also read the PDF's random file ID, which happened to contain a "$" byte. The extractor now skips the file ID. The test's real check (no money in the PDF simulation section) is unchanged.
- **Four of my own new test expectations were wrong:** one hand-worked mode case, a float comparison, and two strings missing the non-breaking space before "%". Corrected.

## 8. Tests not run

- **Lint:** the repo has no lint config.
- **Playwright end-to-end suite** (`tests/e2e`): needs the local Supabase test stack.
- **Signed-in check of the simulator on production:** the browser pane isn't signed in, and `/funding-simulator` redirects to sign-in. The screens were checked on the dev server with synthetic data.

## 9. Production build

`next build` passed, twice: before each deployment.

## 10. Screenshots

`docs/dec-23/screenshots/` (synthetic data):
- `P1-results-{1440-es-dark,1440-en-light,1024-en-dark,1024-es-light,390-es-dark,390-en-light}.png`: the whole results column.
- `P1-footer-small-sample-1440-es-dark.png`: the "Muestra chica" chip.

## 11. Deployment URL

https://tradedata-bzk2k0et1-armandocl100-4009s-projects.vercel.app

Built from a clean clone of the branch with `vercel deploy --prod --skip-domain`, then `vercel promote`. An earlier deployment from `93c4a27` (`dpl_GYMeMjfuCpjBBfvZw4urRRy16UkD`) was replaced by this one.

## 12. Deployment ID and status

`dpl_9voDQ9TeFAKmUFLZR4puPfWbzwd8`, Ready. `vercel inspect www.tradingdata.tech` points at it.

## 13. Live verification (signed out)

- The smoke script passed.
- `/funding-simulator` and `/monte-carlo` return 307 (sign-in).
- The live JavaScript contains the new results texts and no longer contains "Por qué no pasaron los demás" or "Mejor riesgo por trade".
- Part 0 is still in place: the share-dialog text is present, and an old link shows "Esta tarjeta no está disponible".

## 14. Remaining issues

- **Please check signed in:** open Simulador de fondeo, compare the five blocks with the design, press "Usar X %", and hover the (i) icons.
- **PDF minus signs:** the PDF's simulation section still writes "-1 R" / "-4.5 %" with a hyphen. The PDF font has no true minus sign, and an older test expects the hyphen there. The simulator screen itself uses the true minus sign everywhere.
- **Trailing drawdown:** with a trailing drawdown, "Pierdes la cuenta" on the chart is drawn at the starting loss limit. The real limit moves with the peak; the engine applies the real one.
- **Losing-streak gauge:** uses Phase 1's maximum loss. A Phase 2 with a different maximum loss isn't shown separately.
- **Old `bestRisk()` function:** kept because an existing test and the earlier engine API use it. The screen uses the new risk table.
- **`main` is still behind the live site**, as before.
