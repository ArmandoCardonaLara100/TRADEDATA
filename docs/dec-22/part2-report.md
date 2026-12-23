# Part 2 — Phase C, part 1: Community foundation · report

**Where it is:**
- **Branch:** `feat/community-foundation`, moved forward to include Part 1 first (fast-forward), so it builds on the approved simulator fix.
- **Commits:** `1845281` and `641db52`, on top of the Part 4 work already live (`1308726`).
- **Live:** `dpl_2BYkH585HLqf5573pKXqDdAThJdx` on https://www.tradingdata.tech.
- **`main`:** nothing pushed or merged to it.

**What this part was.** Almost all of this prompt's Part 2 was already built, migrated and deployed in the previous round (roadmap Part 4, report `docs/dec-21/part4-report.md`). So this part is an audit of that live work against this prompt, plus the gaps the audit found:
1. **Reserved usernames:** `/@admin`, `/@soporte` and similar could be claimed. They are now refused.
2. **Missing security tests:** three of the 12 required tests had no explicit test. Added: #3 hidden money, #11 screenshots follow the card, #12 statistics cannot be edited.
3. **Username copy:** errors appeared in English only, and the Configuración hint said "3 to 30 … dots" while the server allows 3–20 letters, numbers and `_`.
4. **Public profile layout:** the content touched the card edges (no inner padding). The R axis was formatted by hand (`5R`) instead of with the shared formatter.
5. **Moderation queue:** cards without a date or direction showed "XAUUSD · ·".
6. **A grant found while checking production:** the new internal helper `reserved_username` could be executed by visitors. It is a pure check of a word against the list and reads no data, so nothing was exposed. Fixed the same hour with a second migration (details below).

Out of scope, not built: public feed, communities, chat.

## Database schema and migrations

**From Part 4, unchanged here** (migration `20261226120000_community_foundation`):

| Area | Tables, columns, functions |
|---|---|
| Rules | `community_rules_acceptances` (user, version, language, time). `accept_community_rules` checks the version against `community_rules_version()`. |
| Age | `profiles.age_confirmed_at` / `age_confirmation_source`, set only by `confirm_age()` or registration. A trigger ignores direct writes. |
| Moderation | `user_moderation` (warnings, suspension), `content_reports`, `moderation_actions` (admin, target user, target content, action, reason, time, previous and new state). `moderation_queue` and `moderate` check the admin role inside. |
| Blocks and follows | `user_blocks`, `follows` (unique pair, no self-follow). Accepted friendships became mutual follows. Block triggers on follows, friendships, posts and comments. |
| Profiles | `community_profiles` (visibility private by default, country, markets, instruments, methodology, statistics account / period / metrics, `show_money` false by default). Readable only by the owner; written only by `save_community_profile`. |
| Cards | `trade_shares` gained visibility (private by default for new cards), show_amounts (false), show_screenshot, note and moderation_status. `card_access` decides, service role only. |
| Feed content | `feed_posts` and `post_comments` gained moderation_status. Triggers run `needs_review` before anything is visible. |

**New in this part:**
- **`20261227120000_reserved_usernames`:**
  - adds `public.reserved_username(text)`, a fixed list plus anything starting with `tradedata` or `tradingdata`;
  - replaces `public.set_username` with the same signature, so its grants stay.
  - A user who already holds a name keeps it and can save it again (production had 0 reserved names taken; checked read-only before the change).
  - No data changes; safe to run again.
- **`20261227120100_reserved_username_grants`:** revokes execute on `reserved_username` from `public`, `anon` and `authenticated`.
  - The first migration's `revoke … from public` did not remove Supabase's default per-role grants.
  - The local test database has no default grants, so the test passed while production differed; the production check caught it.
- **Safety, for each migration:**
  - fresh backup first: `~/TradeData-backups/2026-12-22-2231-before-reserved-usernames` (52 tables, 2,981 rows) and `…-2233-before-reserved-grants`;
  - production rehearsal 6/6;
  - the every-table check on a copy (first migration): 0 changed and a second run identical;
  - dry run showed only the expected file.
- **After both migrations:**
  - trades 189, accounts 31, stages 13, follows 6, cards 6 (unchanged, `verify.mjs`: 0 missing, 0 original columns changed);
  - last migration `20261227120100`;
  - `reserved_username` cannot be executed by `anon` or `authenticated`;
  - `set_username` can be executed by signed-in users only.

## RLS and authorization

- RLS is on for every community table, with owner-only reads where relevant.
- Writes go only through security-definer functions that use `auth.uid()`, never a client-supplied id or role.
- Internal checks (`blocked_between`, `can_post`, `card_access`, `profile_stats_config`, `reserved_username`) are not callable by visitors or signed-in users.
- Admin actions check `user_roles` on the server.
- The API maps the community errors to 403.
- This part added no new routes; username saving uses the existing `/api/profile/username`.

## Rules acceptance verification
- Without current acceptance, `save_community_profile` (public), a card for others, posts and comments are refused with `COMMUNITY_RULES`.
- An old version is refused ("changed"). A repeat acceptance keeps one record.
- `community_status()` drives the interface.
- A new rules version needs a migration that changes `community_rules_version()`, after which everyone must accept again. Covered by `tests/community.test.ts`.

## Age eligibility verification
- Registration requires the 18+ box; it is carried in the consent token and recorded by the server.
- Existing accounts without a record cannot post until they confirm. A direct `update profiles set age_confirmed_at` is ignored (tested).
- The age date is never in any public response.

## Report and block behavior
- **Where:** report and block on profiles, posts, comments and shared cards.
- **Reports:**
  - a reason is required (8 reasons, optional details);
  - one open report per person and target; no self-reports.
- **Blocks:**
  - end follows both ways and refuse new friend requests;
  - hide each other's posts, comments and cards;
  - refuse interaction on the server (triggers). A direct API call cannot get around them (tested).
- Unblock is in Configuración › Comunidad.

## Moderation audit behavior
- Only admins see the queue and act (others are refused inside `moderation_queue` / `moderate`).
- Actions: hide, restore, approve, warn, suspend, unsuspend, dismiss. Each writes a `moderation_actions` row with previous and new state.
- A warning only counts. A suspension stops publishing on the server.
- User-level actions also resolve the profile's open reports. Hidden content disappears from feed, cards and profile.
- Tested in `community.test.ts` ("only moderators…every action is audited; suspension stops posting").

## Automatic filter test results
- **Detects:** any link, `www.`, bare domains, phone numbers, `garantizado`, `señales VIP` (with or without accent, extra spaces, upper case), `t.me/`, `wa.me/`, "guaranteed".
- **Leaves alone:** prices (2650.25, 1.08450), percentages, dates and times, "Garantía: ninguna" (all tested).
- **Matching content:** goes to "pending review". It is not public, only moderators see it, and the author sees the status.
- **Limits:** a text filter cannot catch everything. Spelled-out links ("t punto me"), text in images, other languages or new slang will get through. Reports and moderation are the backstop.

## Privacy and monetary visibility test results
- **Defaults:** new profiles private, money off. New cards "solo yo", money off. The 6 existing links stayed public with money hidden, as approved.
- **#3 (new, `tests/shared-card-privacy.test.ts`):** the real server code of a card was run with a stand-in database.
  - With money off, the result is `null` for visitors and friends, and the amount appears nowhere in the response.
  - R and win/loss are still sent. The owner always sees the amount; with money on, everyone allowed does.
  - Anonymous visitors get no owner id.
- **#11:** screenshots follow the card.
  - The image is served only when the card is accessible and screenshots are on.
  - For private, friends-only to a stranger, pending, hidden or blocked: no card, no image, and storage is never read.
  - Bad slots and bad links are refused.
- **Profile money:** `profile-stats.test.ts` checks no money by default.

## Verified-statistics integrity tests
- **Same calculation as Resumen:** numbers come from the journal through `verifiedProfileStats`, which uses the same `scopedAnalytics` path as Resumen and Estadísticas. `profile-stats.test.ts` checks equality with Resumen, breakeven, open trades and the period start.
- **#12 (new, `tests/community-audit.test.ts`):**
  - `community_profiles` stores only choices (account, period, which metrics, money on or off), no numbers;
  - direct inserts and updates are refused;
  - extra fields like `winRate` or `profitFactor` in the save call are ignored, and unknown metric names are refused;
  - the statistics account must be the owner's own;
  - the configuration the server reads is service-role only.
- **Always current:** statistics are calculated on each request, so a change in the journal shows at once.
- **Badge:** shown only when the statistics block exists.

## The 12 required security tests

| # | Test | Where |
|---|---|---|
| 1 | A cannot read B's private profile | community.test.ts: private profile unavailable to others and anonymous |
| 2 | A cannot open B's private cards | community.test.ts: cards private by default, friends need mutual follow |
| 3 | Hidden money not readable | shared-card-privacy.test.ts (new), profile-stats.test.ts |
| 4 | Block cannot be bypassed by API | community.test.ts: blocking hides and stops interaction; feed test |
| 5 | Unverified age cannot post | community.test.ts: gate |
| 6 | No current rules acceptance cannot post | community.test.ts: gate and version |
| 7 | Non-admin cannot see the queue | community.test.ts: only moderators |
| 8 | Non-admin cannot act | community.test.ts: only moderators |
| 9 | Hidden content not in public queries | community.test.ts: cards and feed |
| 10 | Pending filtered content not public | community.test.ts: cards and feed (filtered comments wait) |
| 11 | Screenshots follow the card | shared-card-privacy.test.ts (new) |
| 12 | Owner cannot change verified statistics | community-audit.test.ts (new) |

---

## 1. Implementation summary
The community foundation from the last round was audited against this prompt and is live, now including Part 1. Added in this part:
- reserved usernames, with errors in Spanish and English;
- the three missing security tests;
- profile card padding and the R axis formatter;
- a moderation-queue display fix;
- a grant fix found during the production check.

## 2. Important files changed (this part)
- `supabase/migrations/20261227120000_reserved_usernames.sql`
- `supabase/migrations/20261227120100_reserved_username_grants.sql`
- `src/lib/community/username.ts` (new)
- `src/lib/community-messages.ts`
- `src/lib/interface-messages.ts`
- `src/features/settings/settings.tsx`
- `src/features/friends/friends.tsx`
- `src/features/community/trader-profile.tsx`
- `src/features/community/moderation-queue.tsx`
- `src/app/system.css`
- `tests/shared-card-privacy.test.ts` (new)
- `tests/community-audit.test.ts` (new)

## 3. Database changes
The two migrations above: functions and grants only, no data changes. The Part 4 schema is summarized in the first section.

## 4. Git branch
`feat/community-foundation`, pushed to GitHub. Not merged to `main`.

## 5. Commit hash
- `1845281`: audit fixes and tests.
- `641db52`: grant revoke.
- The report commit follows these.

## 6. Tests passed
- **Full suite:** 68 files, **628 passed** (`npx vitest run`), including 12 new tests.
- **Type check:** clean.
- **Production rehearsal:** 6/6 for each migration.
- **Every-table copy check:** 0 changed, second run identical.
- **Layout check** (Playwright against the dev server, synthetic data; script at `/private/tmp/claude-501/s/578738782838/scratchpad/part6-browser.test.ts`):
  - 54 combinations: 8 community screens plus the rules page, at 1440 / 1024 / 390 px, in ES and EN, light and dark;
  - 0 horizontal overflow, 0 missing translation keys;
  - no money visible except on the owner's own card;
  - no page or console errors;
  - the rules page lists 6 rules in every combination.

## 7. Tests failed
None in the final run.

## 8. Tests not run
- **Lint:** no lint configuration in the repository.
- **16 rehearsal tests:** skipped in the normal suite; run separately with the backups, as above.
- **No signed-in end-to-end test on the live site:** the pane is not signed in.

## 9. Production build status
`next build` passed on the branch. It lists `/comunidad/reglas`, `/u/[username]` (served at `/@usuario`), `/admin/moderation` and `/api/admin/moderation`.

## 10. Screenshots and exact paths
`docs/dec-22/screenshots/P2-*.png`, synthetic people and trades only:
- profile, own private profile, unavailable profile;
- shared card (visitor, and owner with a filtered note);
- Configuración › Comunidad;
- Amigos with feed and connections;
- moderation queue;
- rules page.

Each at 1440 / 1024 / 390 px in the combinations listed above, e.g. `P2-profile-1440-es-dark.png`, `P2-settings-390-en-light.png`, `P2-moderation-1024-es-light.png`, `P2-rules-390-es-dark.png`.

## 11. Vercel deployment URL
https://tradedata-6mmkpy9dv-armandocl100-4009s-projects.vercel.app, promoted to https://www.tradingdata.tech. Deployed with the clean copy of the branch; the production branch setting was not changed.

## 12. Deployment ID and status
`dpl_2BYkH585HLqf5573pKXqDdAThJdx`: Ready, production, currently on www.tradingdata.tech (`vercel inspect`).

## 13. Live verification results
All signed out:
- **Smoke test:** passed.
- **Pages:**
  - `/comunidad/reglas` 200, with the rule text;
  - `/register` 200, with `#confirm-age`;
  - `/@nobody_xyz` and `/u/nobody_xyz` show "no está disponible";
  - `/admin/moderation` 307 to sign-in;
  - `/funding-simulator` and `/monte-carlo` 307 (Part 1 still live).
- **APIs:**
  - `/api/community/status` and `/api/admin/moderation` 401;
  - report and username endpoints refuse GET (405);
  - a signed-out PUT of username `admin` is refused (403).
- **Database:** both migrations applied, grants as intended, data unchanged (numbers above).
- **Not checked live, because they need your sign-in:**
  - choosing a reserved username;
  - following, reporting and moderating;
  - card visibility changes;
  - the profile with real statistics.

## 14. Remaining issues or limitations
- **Signed-in checks:** worth doing yourself. Try `admin` as a username (should say it is reserved), share a card as "Amigos", report a post and see it in Admin › Moderación.
- **Filter limits:** listed above.
- **No appeal flow:** suspended users have no way to appeal yet.
- **New rules version:** needs a migration.
- **Friend views' R without shared amounts:** wrong for stop-based trades. This is older behaviour, noted in Part 1; it needs a server change.
- **Legal texts:** still say "simulaciones de Monte Carlo". They are your files and were not edited.
- **`main`:** behind the live site (none of the roadmap parts or these fixes).
