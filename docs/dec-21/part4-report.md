# Part 4 — Community foundation · report (22–23 Dec 2026)

No public feed, chat or communities were built (those belong to steps 11–12).

## 1. Implementation
- **Rules:** `/comunidad/reglas` (ES/EN) shows the six rules and their version. Signed-in users accept them there or in Configuración › Perfil.
  - The acceptance is stored on the server: user, version, language and timestamp.
  - Changing the rules version in the database requires everyone to accept again.
- **18+:**
  - Registration has a box: "Tengo 18 años o más (necesario para participar en la comunidad)". It is optional, so the journal stays open to everyone, but posting is closed without it.
  - The server records it with its own clock. For Google sign-up it travels in the signed consent token.
  - Existing accounts are not assumed adult: they confirm in Configuración or on the rules page.
- **Reportar / Bloquear usuario:** on profiles, trade cards, friend-feed posts and comments.
  - A report needs a reason (8 options) and can add details. There is one open report per person per target, and at most 20 a day.
  - Blocking hides the other person's posts and comments from you, ends follows both ways, and turns an existing friendship into "blocked".
  - A blocked person cannot follow you, like, comment, send a friend request, see your profile or see your cards.
- **Moderation queue** (`/admin/moderation`, admins only, linked from Admin):
  - shows open reports with their content, items the automatic filter is holding, and suspended users
  - actions: hide, show again, approve, warn (the user gets a notification), suspend, lift a suspension, dismiss
  - every action needs a reason and writes an audit row: admin, action, target, reason, previous and new state, linked report, time
- **Automatic filter (server-side):**
  - Text is checked after lower-casing, folding accents and collapsing spaces.
  - It flags: links (http, www, common domain endings), `t.me/`, `wa.me/`, phone numbers (9+ digits; prices with a decimal point are not phones), "garantizado/a/s", "guaranteed", "señales VIP" / "VIP signals".
  - It checks card notes, comments, recap notes, and shared trade or premarket text, including edits made after posting.
  - A match is set to "in review": hidden from everyone but its author (who sees "En revisión") until a moderator approves it.
  - The filter can miss things and can flag harmless text, for example two dates written in a row; reports cover the gaps.
- **Privacy defaults:** profiles are private with no row at all, nothing is shown until chosen, and money is off.
  - The owner picks country, markets, instruments, methodology tags (SMC / ICT, Price action, Scalping, Swing, Order flow, Other), the statistics account, the period, each metric, and whether to show money.
- **Profile `/@usuario`** (served by `/u/usuario`):
  - avatar, name, @username, country, "Desde", follower counts, tags, and Seguir / Siguiendo / Amigos
  - **Verified statistics:** trades, win rate, average R, profit factor, max drawdown and the R equity curve, plus net result only with money on. They carry the badge "Verificado con su diario de TradeData".
  - A private, suspended, blocked or unknown profile looks the same to others: "no disponible".
- **Trade cards:**
  - "Compartir" in the journal list (a share icon next to "open"; recording and closing trades are untouched) and in the trade detail.
  - Visibility: solo yo / amigos / público. Plus money on or off, screenshots on or off, and a card note.
  - The card shows instrument, direction, realized R, outcome and the note; money only if enabled. It never shows the private journal notes.
- **Follow and friends:** Seguir works for public profiles. Amigos means mutual follows. The Amigos page lists Siguiendo and Seguidores.

## 2. Architecture
- **Enforced in the database:**
  - Posting, follows, blocks, reports and moderation all go through security-definer functions that take the actor from the session (`auth.uid()`), never from the request.
  - Triggers on `trade_shares`, `feed_posts`, `post_comments`, `post_likes` and `friendships` apply the posting gate (rules, 18+, not suspended), the filter and blocks. So a direct API or SQL call cannot skip them.
- **Moderation state:**
  - Only moderation functions can change it (a transaction-local flag).
  - An owner's edit can only move content into review, never out of it. Hidden content stays hidden.
- **Who sees what:**
  - Cards: `card_access(share, viewer)`, called only by the server with the viewer from the server session. Visitors can't call it.
  - Profiles: `public_profile(username)`, which reads the viewer from the session and returns only allowed fields.
  - Screenshots follow the same check, and private image paths are never sent.
- **Verified statistics:** computed on every request with Resumen's own `scopedAnalytics` and opening-equity rule, from the owner's account (ownership checked). No copy is stored, so they follow every edit and can't be edited.
- **Relationship model:**
  - `follows` holds one row per direction (no self-follow; duplicates impossible). Mutual follows = Amigos.
  - The 3 accepted friendships became 6 mutual follows. The friendship records and their data permissions are unchanged.
  - Blocks live in `user_blocks`.
- **Admin check:** the database's `user_roles` table (role `admin`), checked in the page and again inside every moderation function.

## 3. Files changed (key)
- **New:**
  - `supabase/migrations/20261226120000_community_foundation.sql`
  - `src/lib/community/rules.ts`, `src/lib/community-messages.ts`, `src/lib/server/community.ts`
  - `src/app/api/community/{status,rules,age,report,block,follow,profile,connections}`, `src/app/api/admin/moderation`
  - `src/app/comunidad/reglas`, `src/app/u/[username]`, `src/app/(workspace)/admin/moderation`
  - `src/features/community/{report-block,community-rules,community-settings,trader-profile,connections,moderation-queue}.tsx`
  - `tests/community.test.ts`, `tests/profile-stats.test.ts`
- **Changed:**
  - `src/lib/server/shared-trade.ts`, `src/types/shared-trade.ts`, `src/features/share/shared-trade-page.tsx`
  - `src/app/api/trades/[id]/share/route.ts`, `src/features/journal/share-trade-dialog.tsx`, `trade-table.tsx`, `journal.tsx`
  - `src/features/friends/friends.tsx`, `src/features/settings/settings.tsx`, `src/features/auth/auth-form.tsx`
  - `src/app/api/auth/[...all]/route.ts`, `src/lib/server/legal-consent.ts`, `src/lib/server/repository.ts`
  - `next.config.ts` (the `/@:username` rewrite), `src/features/admin/admin-dashboard.tsx`

## 4. Database — `20261226120000_community_foundation.sql` (applied 23 Dec 2026)
- **New tables, all with RLS on (checked in production), each readable only by its owner:**
  - `community_rules_acceptances`, `user_moderation`, `user_blocks`, `follows`, `community_profiles`, `content_reports`
  - `moderation_actions`: no direct access at all
- **New columns:**
  - `profiles.age_confirmed_at` and `age_confirmation_source` (a trigger blocks client writes)
  - `trade_shares`: visibility, show_amounts, show_screenshot, note, moderation_status
  - `feed_posts` and `post_comments`: moderation_status
- **Function permissions:** the internal checks (`blocked_between`, `can_post`, `is_mutual`, `card_access`, `profile_stats_config`, `moderation_content`) can't be called by visitors or signed-in users; only the server role can. This is checked in production.
- **Data preservation:**
  - On a full production copy, no existing value changed in any of the 45 tables, and a rerun is identical.
  - The standard rehearsal's share check differs only by the new columns.
  - After the migration: 189/189 trades, 13/13 stages and 31/31 accounts unchanged.
  - 6 existing links are now público cards with amounts hidden; no existing post or comment was caught by the filter.
- **Backup:** `~/TradeData-backups/2026-12-22-1844-before-community`.
- **Rollback:** promote `dpl_FcZhmxQvDQ1Qomyt9x6EV5uydek4`. The new tables and columns are unused by the old code; the new triggers stay in force.

## 5. Git
- Branch `feat/community-foundation` (from Part 3), commit `1308726`, pushed. Nothing pushed or merged to `main`.

## 6. Tests
- **Totals:** 606 passed, 16 skipped (production-rehearsal checks for older migrations).
- **Security and privacy tests (`tests/community.test.ts`, run on the real migrations):**
  - Filter: 10 flagged samples and 5 clean trading notes, all as expected.
  - Gate: without 18+ or rules, a public profile, a public or friends card (direct insert or update), a feed post and a comment are all refused. A wrong rules version is refused. Writing the age column directly is ignored. Acceptance is recorded once.
  - Internal check functions can't be called directly.
  - Follows: need a public profile; no self-follow; no duplicates; mutual follows = friends; bad tags refused.
  - Profiles: private ones are unavailable to other users and to anonymous visitors. Anonymous visitors can call nothing else (status, follow, report, queue, tables).
  - Blocking: removes follows, refuses follows and friend requests, hides the profile, refuses likes, hides comments in the feed.
  - Reports: need a valid reason; one open report per person and target; not one's own; others can't read them.
  - Moderation: non-admins can't see the queue or act; the reason is required; warn and suspend are audited with previous/new state and admin id; reports are resolved; suspension stops posting; users can't read the audit or change their own state.
  - Cards: private by default; friends only for mutual follows; filtered notes wait for review; the owner can't clear review; hidden stays hidden; anonymous visitors see nothing that isn't approved and public.
- **Verified stats (`tests/profile-stats.test.ts`):** numbers identical to Resumen's analytics; only enabled metrics; money only when on; breakeven band respected; open trades excluded; each trade counted once; correct period and opening equity; cumulative R curve.
- **18+ token:** signed; can't be flipped; present only when confirmed.
- **Existing tests:** friends and sessions tests now confirm 18+ and accept the rules before sharing, which is the new requirement.
- **Browser (Playwright, synthetic data):** no page or console errors, ES 1440 dark and EN 390 light, with no horizontal overflow.
  - rules page and the registration 18+ box
  - profile with the badge; follow; report needs a reason before sending; block, then the profile is unavailable
  - own private preview and the unavailable state
  - public card (amounts hidden) and owner's card in review
  - Configuración community panel
  - feed with report menus on a post and a comment, and the own pending post marked
  - moderation actions need a reason and record the action
- **Not run:** lint (no configuration).

## 7. Build
- `next build` passed (`/comunidad/reglas`, `/u/[username]` and `/admin/moderation` are listed).

## 8. Screenshots (synthetic data only; no real users, trades or reports)
- `docs/dec-21/screenshots/P4-rules-*`, `P4-register-age-*`
- `docs/dec-21/screenshots/P4-profile-*`, `P4-report-dialog-1440-dark-es.png`, `P4-block-dialog-1440-dark-es.png`
- `docs/dec-21/screenshots/P4-card-public-*`, `P4-card-owner-review-*`
- `docs/dec-21/screenshots/P4-settings-community-*`, `P4-friends-feed-*`, `P4-moderation-*`
- Each in two versions: 1440 dark ES and 390 light EN.

## 9. Deployment
- https://www.tradingdata.tech serves `dpl_Af4cN5Txu1MUtN4xpCnw9Z4dkASX` (Ready). Built from a clean clone with `--skip-domain`, then promoted.

## 10. Live verification (signed out)
- Smoke test passed.
- `/comunidad/reglas` returns 200 with the rules, and `/register` shows the 18+ box.
- `/@unknown` returns "no disponible". A real existing profile (private by default) shows "no disponible" with no profile content.
- `/admin/moderation` redirects to sign-in.
- Every community and moderation API returns 401.
- Production data and permissions were checked after the migration (point 4).
- **Not done:** signed-in checks on the live site (following, reporting, sharing a card, the admin queue). The browser pane is signed out.

## Security and privacy summary
- **Direct API access:** every write goes through database functions or triggers that use the session's user. Missing rules, missing 18+ or a suspension refuse publishing even when the API is called directly.
- **Hidden data:** money appears on cards and profiles only when the owner enabled it, and the server leaves it out otherwise. Private profiles return nothing to others. Journal notes are never on cards. Internal check functions can't be called.
- **Blocked users:** enforced in the database (follows, friend requests, likes, comments, feed, profile, cards), not only on screen.
- **Unauthorized moderation:** refused by the database for non-admins; every action is audited with a required reason.
- **Private attachments:** screenshots go through the same card check; storage paths and URLs are never sent.

## 11. Remaining issues
- **Signed-in live check** waits for you, especially a real admin action in the queue.
- **Existing friend feed:** it keeps its own permissions model. "Amigos" cards use mutual follows; friendships were converted, so the two match today.
- **Filter limits:** it is pattern-based (documented in point 1); it can miss content and occasionally flag harmless text.
- **No appeal flow** yet for suspended users. Moderators lift suspensions by hand, with an audited reason.
- **Rules re-acceptance:** a version change in the database requires a new migration that updates `community_rules_version()` and `src/lib/community/rules.ts` together.
- **GitHub orphan commit:** 9ae68c3 may still be served by hash until GitHub Support purges it (reported earlier).
