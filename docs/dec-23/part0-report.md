# Part 0 — Share-link privacy and thousands separator (Dec 23)

Live on www.tradingdata.tech: deployment `dpl_6ByJTLhg5sLBxQ8tZZqfpHk8E6et`, promoted and checked with `vercel inspect`.

## 1. Implementation summary

**0.1 "10.000 intentos" → "10,000 intentos"**
- The footer called `toLocaleString()` with no language, so it used the browser's locale. A browser set to Spain shows "10.000".
- Every simulator count now goes through the shared formatter `number()` in `src/lib/format.ts`, which gives comma thousands and point decimals in both languages:
  - the footer ("10,000 intentos en 0.12 s");
  - the left column ("10,000 intentos · 3 meses fondeada"; it was a hard-coded "10 000");
  - the safety-cap tooltip ("20,000 trades");
  - budget attempts, attempts for 90 %, and median days to pass;
  - the friend view's simulation note.
- The seconds value uses the same formatter.
- The seed is left as typed: it's an identifier, not a count.

**0.2 Compartir: a public link only for Público cards**
- **Before:** opening the dialog created a link straight away, even for a Solo yo card. Changing visibility kept the same link, so a link from a card that was once Público started working again as soon as the card went back to Público.
- **Now, opening:** the dialog creates nothing on open. The owner picks Solo yo / Amigos / Público and saves the card.
- **Link section:** it shows only for a Público card.
- **Solo yo and Amigos:** the dialog explains that these cards have no link and that any earlier link no longer works.
- **Leaving Público:** the dialog warns before saving ("Al guardar, el enlace público actual deja de funcionar para siempre"). After saving, the old link is dead.
- **Back to Público:** a new link is issued.
- **Old links:** show **"Esta tarjeta no está disponible"** ("This card is not available").
- **Button label:** "Desactivar enlace" is now "Dejar de compartir", because a Solo yo card has no link to deactivate.
- **Layout:** the dialog's buttons could be wider than the dialog. They now wrap.

## 2. How revocation works (Part 0 extra)

- A link is a random 32-byte token. The database stores only its SHA-256 (`trade_shares.token_hash`).
- The shared page and the image route look a card up by that hash, then ask `public.card_access` whether this viewer may see it.

Revocation rules:
1. **API** (`src/app/api/trades/[id]/share/route.ts`):
   - `POST` always makes a new token and returns the URL only if the card is Público.
   - `PATCH` makes a new token whenever visibility crosses the Público boundary. Leaving Público: the new token is never shown to anyone. Entering Público: it is returned as the new link.
   - Staying Público keeps the link.
2. **Database** (trigger `trade_share_link_guard`):
   - Whenever a card is or becomes non-Público, its `token_hash` is replaced with the hash of fresh random bytes nobody holds. This covers any write, including a direct update by the owner through RLS.
   - A Solo yo or Amigos card can never hold a key someone knows.
3. **Existing cards:** the migration replaced the key of every card that was already Solo yo or Amigos. On production that was 1 Solo yo card. The 6 Público cards and their links are unchanged.
4. **Nothing is deleted:** the trade, its evidence, the card row and its settings stay as they were.

Why an old link can't come back:
- the key it carries no longer matches any row, so the page and image route find nothing;
- even if a card id is copied, `card_access` still refuses anyone but the owner on Solo yo, and anyone but mutual friends on Amigos;
- the page is rendered fresh on every request, and images are sent `private, no-store`, so there is no cached copy to fall back on.

## 3. Files changed

- `src/app/api/trades/[id]/share/route.ts`: link only for Público; new key across the Público boundary; `hasLink` in the response.
- `src/features/journal/share-trade-dialog.tsx`: no link created on open; settings first; link section only for Público; warning before leaving Público.
- `src/features/share/shared-trade-page.tsx`: removed the "only you can open the link" note, which can no longer happen.
- `src/lib/journal-messages.ts`: new and changed `share.*` texts (ES/EN).
- `src/app/globals.css`: dialog buttons wrap.
- `src/features/simulator/funding-simulator.tsx`, `src/lib/simulator-messages.ts`, `src/features/friends/friend-profile.tsx`: counts through `number()`.
- `supabase/migrations/20261228120000_share_link_visibility.sql`: new.
- Tests (new): `tests/share-link-visibility.test.ts`, `tests/share-route-visibility.test.ts`, `tests/count-format.test.ts`.
- `tests/production-rehearsal.test.ts`, changed. From this migration on, the rehearsal:
  - expects the keys of non-Público cards to change, and checks that they did;
  - still requires every other field of every card, every Público key, and all other data to be identical.

## 4. Database migration and RLS

Migration `20261228120000_share_link_visibility.sql`:
- `public.random_share_hash()` and `public.trade_share_link_guard()`: execute revoked from public, anon and authenticated. Production check: `anon` false and `authenticated` false for both.
- Trigger `trade_share_link_guard_trigger` (before insert or update on `trade_shares`).
- One-time update: new key for cards that are not Público.
- No RLS policy changes. The existing owner-only policies and `card_access` are unchanged.
- Safe to rerun: `create or replace` / `drop trigger if exists`. Rerunning on the production copy gave the same result, apart from the unknown keys.

Order on production:
1. **Read-only count:** 1 Solo yo card and 6 Público cards; no Amigos cards.
2. **Fresh backup:** `~/TradeData-backups/2026-12-23-1710-before-share-links` (52 tables, 3,008 rows), checked with `verify.mjs`.
3. **Rehearsal on that copy:** `production-rehearsal` 6/6, with 9 skipped because they only apply to older migrations.
4. **Every-table check:** all 52 tables present. Only `trade_shares` changed, and only the Solo yo card's key. Rerun gave the same result.
5. **Dry run:** only this migration listed. Then applied.
6. **After:**
   - last migration is `20261228120000`; trigger present;
   - trades 191, accounts 31, stages 13, follows 6, cards 7 (6 Público, 1 Solo yo);
   - these match the backup taken just before. The trades went from 189 yesterday to 191 because of users' own new trades.

## 5. Branch and commits

Branch `fix/share-visibility-and-number-format`, pushed. Not merged, nothing on `main`.

| Commit | What |
|---|---|
| `c057a15` | The fix, the migration and the tests |
| `1d22fe4` | Rehearsal expectation for this migration |

This report and its screenshots are in a third commit.

## 6. Tests passed

- **Full suite:** 645 passed, 16 skipped. The skips are the production-rehearsal suite, which only runs when pointed at a backup.
- **New tests:**
  - `share-link-visibility` (8, real migrations in PGlite):
    - links of existing Solo yo/Amigos cards die and Público links keep working;
    - nothing else changes;
    - Público → Solo yo kills the link, also for the owner, and it stays dead after going Público again;
    - a new link works and the old one doesn't;
    - Público → Amigos kills the link;
    - writing a known key directly into a Solo yo/Amigos card has no effect;
    - another user can't read or flip the card;
    - the helpers aren't callable by users;
    - safe to rerun.
  - `share-route-visibility` (6, the real API handlers with a stand-in database client):
    - opening the dialog (GET) creates nothing;
    - Solo yo / Amigos saves return no link;
    - a Público save returns a link whose key is stored;
    - Público → Solo yo → Público gives a different link;
    - Público → Público keeps it;
    - someone else's trade gets 404; signed out gets 401.
  - `count-format` (3): "10,000" and "1,234.56" in both languages; the footer and left-column texts; no hard-coded "10 000" / "10.000" in simulator text; no `toLocaleString()` without a language in components.
- **Production rehearsal:** 6/6 on the fresh backup.
- **Type check:** `tsc --noEmit` clean.
- **Browser check** on the dev server with synthetic data: 6 combinations (1440 ES dark, 1440 EN light, 1024 EN dark, 1024 ES light, 390 ES dark, 390 EN light).
  - Simulator: footer and left column read "10,000 intentos" / "10,000 attempts" everywhere.
  - Share dialog: opening an unshared card shows no link. Público → Solo yo shows the warning; after saving there is no link field, no "Reemplazar enlace" button, and "Tarjeta guardada" appears.
  - Amigos: no link. Público: a new link.
  - Old link: shows "Esta tarjeta no está disponible".
  - In every combination: 0 page overflow, 0 dialog overflow, 0 missing texts, 0 console errors.

## 7. Tests failed

- None at the end.
- On the way, the first rehearsal run failed on exactly one difference: the Solo yo card's `token_hash`. That is the intended change. The rehearsal now expects it (point 3) and passes.

## 8. Tests not run

- **Lint:** the repo has no lint config.
- **Playwright end-to-end suite** (`tests/e2e`): needs the local Supabase test stack. Not run, as in earlier parts.
- **Signed-in checks on production:** the browser pane isn't signed in. The share dialog was checked against the dev server with an in-memory stand-in for the API that follows the route's rules. The real route and database rules are covered by the tests in point 6.

## 9. Production build

`next build` passed. As before, the git-excluded dev-preview folder was moved aside during the build.

## 10. Screenshots

`docs/dec-23/screenshots/` (32 files, synthetic data only):

| File | Shows |
|---|---|
| `P0-sim-footer-*` | Simulator footer |
| `P0-share-new-*` | Unshared card when the dialog opens |
| `P0-share-leaving-public-*` | Warning when leaving Público |
| `P0-share-private-*` | Solo yo after saving: no link |
| `P0-share-public-*` | Back to Público: new link |
| `P0-card-unavailable-*` | Old link |

## 11. Deployment

- Built from a clean clone of the branch with `vercel deploy --prod --skip-domain`, then `vercel promote`.
- Deployment URL: https://tradedata-82hk0fe18-armandocl100-4009s-projects.vercel.app

## 12. Deployment ID and status

`dpl_6ByJTLhg5sLBxQ8tZZqfpHk8E6et`, Ready. `vercel inspect www.tradingdata.tech` points at it.

## 13. Live verification (signed out)

- The smoke script passed.
- `/share/<random valid-looking token>` returns 200 with "Esta tarjeta no está disponible" and no card data.
- `/api/share/<token>/evidence` returns 404.
- `/api/trades/<id>/share` returns 401 for GET, POST, PATCH and DELETE.
- `/funding-simulator` returns 307 (sign-in).
- The live JavaScript contains the new texts ("Guardar y crear enlace", "{paths} intentos") and no longer contains the old "Esta operación compartida ya no está disponible".

## 14. Remaining issues

- **Amigos cards have no viewing path yet.** Without a link, friends can't open an Amigos card until Part 2 lets cards be attached to posts. This was flagged in the plan. The card and its settings are kept.
- **Holders of the 1 Solo yo card's old link** now see "no disponible". Only the owner could open that link before, so nobody else loses access.
- **Público card owners** still see "Esta tarjeta ya tiene un enlace público. Genera uno nuevo para verlo aquí" when reopening the dialog. Only the hash is stored, so the existing link can't be shown again. This is unchanged from before.
- **Please check signed in:**
  - open Compartir on a trade: no link until you choose Público and save;
  - switch to Solo yo and save, then open the old link in a private window: it should say "Esta tarjeta no está disponible";
  - the simulator footer should read "10,000 intentos".
- **`main` is still behind the live site**, as before.
