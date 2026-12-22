# Part 2 — Redesign step 6 · report (22 Dec 2026)

## 1. Implementation
- **Drawdown, 3 types everywhere.** Estático (fixed at the starting balance minus the limit), Dinámico al cierre del día (the reference rises only with the balance at the close of each trading day, counted once the day is over), Dinámico en tiempo real (rises with every new high after each closed trade). Both trailing floors lock at the starting balance. One module drives the stage ledger, the account cards (closest to limit, loss room) and, in Part 3, the simulator. Each option has a one-line tooltip. Existing "trailing" rows mean "Dinámico en tiempo real", which is what the app always calculated.
- **Funded header** (Cuentas fondeadas): current phase, a target bar and a max-loss bar, the daily loss left today in currency (never more than what is left before the max-loss floor), and the minimum days ("3 de 5 días"). A burned account shows no live progress.
- **Empty state, Demo/Personal:** one sentence and two actions: "Es una cuenta de fondeo: seguir sus etapas" (starts the setup) and "Simular si pasaría un challenge" (opens Monte Carlo until Part 3 ships the simulator).
- **Templates:** FundedNext Stellar 2-Step, FundedNext Stellar Lite 2-Step, FTMO 2-Step and Personalizada. Fields: target, max loss, daily loss, drawdown type, minimum trading days, profit split, all editable. The form shows the source, the date it was checked, a note, and a warning when a value isn't stated by the source (left empty, never assumed).
- **Configuración, 6 tabs.** The last tab is remembered (saved preference plus `?tab=`) and the tabs work with arrow keys.
  - Perfil: name, @username, picture, time zone. A picture is resized on the device to 160 px. A zone picked by hand stops the browser sync. The privacy notes moved here.
  - Cuentas de trading: create, edit, archive and restore (archived accounts collapsed under "Cuentas archivadas · N"), delete as before. Each row shows type, currency, starting balance and default risk. New accounts default to 1 %, validated 0.01–100 %.
  - Avisos: the existing switches and times.
  - Idioma y apariencia: ES/EN, Claro/Oscuro/Sistema, "Mostrar descripciones del menú", "Mostrar «¿Qué incluye TradeData?»".
  - Importar y exportar: the PDF export and the history. Only successful imports are listed: 10, then "Ver más". Attempts are grouped and collapsed as "Intentos sin importar · N", and the delete buttons were removed.
  - Ayuda: "Ver el recorrido completo", the five page tours (each opens its page and starts there), "¿Qué es la R?", and the contact address.
- **Page tours:**
  - Resumen, Diario, Estadísticas, Calendario and Cuentas fondeadas were rewritten. Each step lists fallback targets, so it highlights something real with zero data, no funded accounts, a collapsed menu, and on phones.
  - Two broken targets were fixed: Diario's table and Cuentas fondeadas, which pointed at the bankroll tab.
  - Full tour step 8 ("Simulador de fondeo") changes in Part 3, when the page exists.

## 2. Architecture
- `src/lib/analytics/drawdown.ts` is the single drawdown model: `drawdownKind` maps the legacy value, and `drawdownTracker` updates the reference and gives the floor. `stageLedger` and `lossRoom` both use it, so the stage page and the account cards cannot disagree.
- `headerFigures` is a pure function (tested) that turns a ledger into the header numbers. It returns null for a burned stage.
- Archiving is enforced on the server. `loadAccountsAndGroups` removes archived accounts before scopes, groups, totals and pickers are built, so they leave every list and total. Their trades, phases and balances are untouched. Archive and restore is a single owner-checked update (RLS plus `user_id`).
- The picture is stored on the user's own `profiles` row (same RLS), limited to 70 kB JPG/PNG/WebP by a database check, rather than opening a storage bucket.
- Minimum trading days are saved through the existing confirmed phase change (`change_account_phase`), so the audit and preview flow is unchanged.

## 3. Files changed (key)
- New:
  - `src/lib/analytics/drawdown.ts`
  - `src/components/drawdown-choice.tsx`
  - `src/app/api/profile/route.ts`
  - `src/app/api/accounts/[id]/archive/route.ts`
  - `supabase/migrations/20261224120000_step6_rules.sql`
  - `tests/drawdown-model.test.ts`
- Changed:
  - `src/features/settings/settings.tsx` (rewritten as six tabs)
  - `src/features/funded-accounts/account-stages.tsx` (header, empty state, template sources, minimum days, tour anchors)
  - `src/lib/analytics/stages.ts`, `src/lib/analytics/multi-account.ts`
  - `src/lib/server/repository.ts` (archive, profile, time-zone mode, template sources, remembered tab)
  - `src/features/import/import-menu.tsx`, `src/features/guide/guide.tsx`, `src/lib/help-content.ts`
  - `src/features/workspace/context.tsx`, `src/features/workspace/account-dialog.tsx`, `src/app/api/preferences/route.ts`
  - Copy in `stage-messages.ts`, `interface-messages.ts` and `import-messages.ts`; styles in `system.css` and `multi-account.css`

## 4. Database — `20261224120000_step6_rules.sql` (applied to production 22 Dec 2026)
- **Schema changes (all additive):**
  - drawdown checks on `account_stages` and `account_rules` now allow `trailing_eod` and `trailing_intraday`, plus the old `static` and `trailing`
  - `account_stages.min_trading_days` (0–365, nullable)
  - `stage_rules_ok` accepts the new values
  - `change_account_phase` saves minimum days when sent
  - `firm_templates`: source name, URLs, date checked, unverified list, note; three templates upserted
  - `account_stage_records` view: one column added at the end
  - `trading_accounts.archived_at`, `profiles.avatar_data` (size and format check), `preferences.timezone_auto` (default true)
- **Safety and access:**
  - Idempotency: every statement is guarded. A rerun on the production copy changed nothing.
  - RLS: no policy changed. The new columns sit on owner-only tables, and tests show another user's update matches no row.
  - Data preservation: on a full copy of production (45 tables, 189 trades, 31 accounts) only the reference table `firm_templates` changed. No account came out archived and every stage kept its drawdown type.
  - After the migration, the production check found 189/189 trades, 13/13 stages and 31/31 accounts, with no original column changed.
- **Rollback:** the app runs on the old schema plus these columns. To revert the code, promote the previous build. The columns can stay, because the old code ignores them. Backup taken just before: `~/TradeData-backups/2026-12-22-1507-before-step6` (manifest with md5 per table).

## 5. Git
- Branch `feat/redesign-step-6` (from Part 1), commit `ccfc20f`, pushed. Nothing pushed or merged to `main`.

## 6. Tests
- **Unit and database tests:** 573 passed, 16 skipped. The skipped ones are the production-rehearsal checks that only apply to older migrations.
- **New tests:**
  - the drawdown model (each type, end-of-day timing, lock at breakeven)
  - header figures (daily room capped by the max-loss room; burned account shows nothing; no minimum days shows no line)
  - the three types and minimum days saved through the real phase change, with bad values refused
  - templates name a source and date and list unverified values
  - archive is owner-only and keeps trades
  - the picture format and size check, and nobody else can set it
  - time zone follows the browser by default
  - every page-tour step has a target that exists with zero data
- **Updated tests:**
  - the template list (now three)
  - two migration-rerun tests: rerunning an older migration now reruns the later ones in order
- **Rehearsal on the 22 Dec production backup:** 6 passed (all that apply), plus an all-tables before/after comparison and a rerun check.
- **Browser (Playwright, synthetic data, dev server):**
  - funded header in ES and EN, at 1440 px dark and 390 px light, with no horizontal overflow
  - burned account shows no header
  - Demo empty state, its two actions, and the FTMO template with source and tooltips
  - all six Configuración tabs at both sizes; the tab survives a reload (5 of 5 runs)
  - import history 10 → "Ver más" → 12, attempts collapsed, no delete buttons
  - 20 page-tour runs (5 pages × ES/EN × 1440/390, zero data, collapsed menu): every step highlighted a real element, with no page errors
- **Not run:** lint, because the project has no lint configuration.

## 7. Build
- `next build` passed.

## 8. Screenshots (synthetic data)
- `docs/dec-21/screenshots/P2-funded-header-1440-dark-es.png`, `P2-funded-header-390-light-en.png`
- `docs/dec-21/screenshots/P2-burned-no-header-1440-dark-es.png`
- `docs/dec-21/screenshots/P2-demo-empty-1440-light-es.png`, `P2-template-ftmo-1440-light-es.png`
- `docs/dec-21/screenshots/P2-settings-{profile,accounts,alerts,appearance,data,help}-{1440-dark-es,390-light-en}.png`
- `docs/dec-21/screenshots/P2-tour-funded-empty-1440-dark-es.png`, `P2-tour-funded-header-1440-dark-es.png`, `P2-tour-overview-empty-390-dark-en.png`

## 9. Deployment
- https://www.tradingdata.tech serves `dpl_3gUrXogqQM7kDjjJnMAbSnSq7KTi` (Ready).
- It was built from a clean clone of the branch with `--skip-domain`, then promoted. The previous build was `dpl_6bjj8cDuA9724T5MLuKiua3VXzKj`.

## 10. Live verification
- Signed out:
  - public pages and legal pages return 200
  - workspace pages redirect to sign-in
  - `/dev-preview` returns 404
  - every API refuses: the new profile, archive and time-zone endpoints answer 403 without the site's origin and 401 with it
- Production data was checked after the migration (point 4).
- **Not done:** a signed-in check on the live site. The browser pane is signed out and I can't sign in for you.

## 11. Remaining issues
- **Signed-in live check** waits for you: Cuentas fondeadas with a challenge account, the six Configuración tabs, archive and restore, picture upload.
- **Template conflicts:**
  - FundedNext's two official pages define a trading day slightly differently ("non-zero P&L" vs "at least one trade"). TradeData counts days with a closed trade.
  - FundedNext's funded split is 80 % on standard payouts (60 % or 90 % on other payout options). The template uses 80 %.
  - The Stellar Lite help article returns 404. Its values come from the official rules page only (an older FundedNext blog says 5 minimum days instead of 2). This is noted in the template.
  - FTMO's profit split isn't on its official rules page, so it is marked unverified and left empty.
- **Intraday equity:** TradeData has no open-trade equity, so "Dinámico en tiempo real" moves after each closed trade.
- **Archived accounts** are excluded from "Todas" totals until restored (intended).
- **Moves to Part 3:** the bankroll planner (still on its Cuentas fondeadas tab) and the full-tour step 8 text.
- **GitHub orphan commit:** 9ae68c3 may still be served by hash until GitHub Support purges it (reported earlier).

### Template sources (checked 22 Dec 2026)
- **FundedNext Stellar 2-Step.** Targets 8 % and 5 %; daily loss 5 % of the initial balance; max loss 10 % static; 5 minimum days per phase; no time limit; split 80 %.
  - Sources: [fundednext.com/general-rules/cfds/trading-objectives](https://fundednext.com/general-rules/cfds/trading-objectives) and [help.fundednext.com — Stellar 2-Step](https://help.fundednext.com/en/articles/17255124-stellar-2-step-challenge)
- **FundedNext Stellar Lite 2-Step.** Targets 8 % and 4 %; daily loss 4 %; max loss 8 % static; 2 minimum days; split 80 %.
  - Source: [fundednext.com/general-rules/cfds/trading-objectives](https://fundednext.com/general-rules/cfds/trading-objectives)
- **FTMO 2-Step** (standard, not Swing). Targets 10 % and 5 %; daily loss 5 % of initial capital, measured from the balance at 00:00 CE(S)T; max loss 10 % static; 4 minimum days; split not stated (unverified).
  - Source: [ftmo.com/en/trading-objectives](https://ftmo.com/en/trading-objectives/)
