# Part 2 — Community Step 11: communities, posts and forum (closed beta) (Dec 23)

Live on www.tradingdata.tech: deployment `dpl_Fctt1tgGrRSR1fdvWz5Vk5ZMwMxr`, promoted and checked with `vercel inspect`. Migration `20261229120000_community_step11` is applied to production.

## 1. Implementation summary

**Closed beta**
- Only administrators and users who redeemed a valid invite code have the beta.
- **Admin → Comunidad (`/admin/comunidad`):**
  - create codes, automatic (`TD-XXXX-XXXX`) or typed, with an optional note, expiry date and usage limit;
  - see each code's state (Activo / Vencido / Agotado / Revocado), its uses and who redeemed it;
  - revoke a code.
- **Configuración → Perfil** has a "Beta de la comunidad" field to redeem a code.
- **Every `/comunidad/*` page except `/comunidad/reglas`** is a 404 for a signed-in user without the beta, decided on the server. Every community API, image and feed function refuses them in the database too. Signed-out visitors are sent to sign-in, like every other app page.

**Comunidades (`/comunidad`)**
- The menu item sits under COMUNIDAD, above Amigos, and is shown only to beta users.
- The page has "Tus comunidades" and "Descubrir", plus a search across names and descriptions in both languages (accents ignored). Each community shows its icon, name, description and a real member count, with Unirme / Salir.
- **The 9 official communities:** General, Principiantes, Forex, Oro (XAUUSD), Índices, Cripto, Futuros, Cuentas de fondeo, Psicología y disciplina.
- Administrators edit them, or add one, in Admin → Comunidad. Users can't create communities.

**Inside a community (`/comunidad/{slug}`)**, four tabs:
- **Publicaciones:**
  - text up to 2,000 characters, up to 4 images, and optionally one of your own Compartir cards (Amigos or Público);
  - "Útil" (one per person, removable, not on your own post);
  - comments with one level of replies;
  - Recientes / Destacados.
- **Foro:**
  - threads with a title, text and a tag (Pregunta, Análisis, Estrategia, Fondeo, Psicología, Otro), and flat replies;
  - the thread's author marks one "Respuesta útil", which is highlighted and shows "Resuelta";
  - filters: tag, Sin responder, Resueltos.
- **Miembros:** avatar, @usuario and the verified badge.
- **Reglas:** the global rules, from the same source as `/comunidad/reglas`, plus the community's own rules, if any.

**Mi comunidad (`/comunidad/inicio`)**
- Posts from your communities and the people you follow, newest first, paginated on the server.
- Empty state: "Únete a una comunidad para ver publicaciones aquí", with three real suggestions.

**Notifications** (existing bell and Configuración → Avisos), in a new "Comunidad" tab:
- comments on your post or thread;
- replies to your comment;
- your reply marked "Respuesta útil";
- a moderator hiding your content, with the reason (also when it was hidden automatically).

Each kind can be turned off, and there is one notification per event. You're never notified about your own actions, or by someone blocked.

**Limits**
- **New accounts** (younger than 7 days or fewer than 5 journal trades): at most 3 posts or threads a day, no links, and no images in comments.
- **Everyone:** 20 posts or threads a day, and 100 comments.
- A day is your local day in your Configuración timezone (UTC when unset). The limit message is localised and nothing is silently dropped.

**Reports**
- 3 different people reporting the same item hide it automatically until a moderator reviews it. The action is logged and the author is told.
- The existing moderation queue gains:
  - the community content types;
  - the number of different reporters and their reasons;
  - the author's history (warnings, hidden items, suspensions);
  - the last actions on the item.
- Actions: Ocultar / Restaurar / Aprobar / Advertir / Suspender (1 day, 7 days or permanently) / Descartar.

**Suspensions**
- Suspended users can still read, but can't post, comment, reply, react, join or mark a useful answer.
- 1-day and 7-day suspensions end by themselves. Permanent ones stay until an administrator lifts them.
- Content isn't deleted.

**Not built, as specified:** direct messages, real-time chat, translation and session rooms. There are no placeholders for them.

## 2. Architecture and decisions

- **Every rule runs in the database.**
  - Writes and reads go through security-definer functions that take the actor from `auth.uid()`: beta, rules version, 18+, suspension, membership, filter, blocks, new-account rules, daily limits, report threshold, moderation.
  - The new tables have row-level security on and no grants, so direct table access is refused (tested).
  - The server (`src/lib/server/community-hub.ts`) only validates shapes, handles images and builds trade cards.
- **Reused, not duplicated:**
  - rules acceptance and 18+ (`require_can_post`);
  - blocks (`blocked_between`), follows, and the automatic filter (`needs_review`, same patterns);
  - reports (`content_reports`) and the moderation queue and audit (`moderate`, `moderation_actions`), extended with the new types;
  - notifications (`notify_user` and preferences);
  - Compartir cards (`card_access` and the card allowlist);
  - verified statistics (same source as `/@usuario`).
- **One table each:**
  - `community_posts` holds both posts and threads (`kind`);
  - `community_comments` holds comments, replies and forum replies (`parent_id`: one level for posts, flat for threads);
  - `community_reactions` has primary key (post, user), so there is one Útil per person;
  - `community_members` has primary key (community, user), so there are no duplicates.
- **Atomic counting and locking:**
  - the daily limits are one upsert per user and day (`community_daily_usage`): the row lock serialises concurrent requests, and a refused request rolls its own increment back;
  - invite redemption locks the code's row;
  - reports lock the reported item before counting different reporters.
- **"Destacados"** means the most Útil in the last 7 days, then newest, then id. It is paginated by offset. Recientes is paginated by (date, id).
- **"Sin responder"** means no visible reply. **"Resuelta"** means the useful answer is set. Hiding that reply by moderation clears the useful answer (a trigger), so the thread is no longer Resuelta.
- **Restoring** never skips the filter: content the filter would hold goes back to review, and only "Aprobar" publishes it.
- **Cards in posts:**
  - only your own cards set to Amigos or Público can be attached;
  - each viewer sees the card according to `card_access`: Público for everyone, Amigos only for mutual friends, otherwise "Esta tarjeta no está disponible para ti";
  - R and % of the account are shown; money only when the owner enabled it;
  - card screenshots aren't shown inside posts.
  - This also gives Amigos cards their viewing path, the gap left open in Part 0.
- **Images:**
  - private bucket `community-media`, with no user policies;
  - the server checks the type by the file's bytes (PNG, JPEG, WebP), the size (4 MB) and the count (4 per post, 1 per comment), and uploads under the author's folder;
  - the database checks that every image belongs to the author, exists, and isn't used anywhere else;
  - if publishing fails, the uploaded files are removed;
  - images are served by `/api/community/media/...` only while the viewer may see that content (hidden or blocked: 404), never cached.
- **Members tab:** lists members with a public profile (and you). The count includes everyone.
- **Verified badge:** a public profile whose statistics come from the owner's own active account with closed trades, decided in the database (`is_verified_trader`). It isn't a flag anyone can set.
- **Mi comunidad** shows posts, not threads (those live in each Foro).
- **Schema changes to existing objects** (all additive):
  - `moderation_actions.admin_id` may now be null, for automatic hides;
  - `moderation_actions.details` is new;
  - the check lists of reports, actions, notification types and kinds gained the new values;
  - `user_moderation.suspended_until` is new;
  - `moderate()` gained an optional `p_days`; the old 5-argument calls still work.

## 3. Files changed

**New**
- `supabase/migrations/20261229120000_community_step11.sql`
- `src/lib/server/community-hub.ts`, `src/types/community.ts`, `src/lib/community-hub-messages.ts` (ES/EN)
- `src/features/community-hub/` (`parts`, `posts`, `forum`, `community-view`, `directory`, `invite`, `admin`)
- Pages: `src/app/(workspace)/comunidad/{page,inicio/page,[slug]/page}.tsx` and `src/app/(workspace)/admin/comunidad/page.tsx`
- API under `src/app/api/community/`:
  - `communities`, `c/[slug]` (plus `membership`, `members`), `feed`;
  - `posts`, `posts/[id]` (plus `comments`, `reaction`, `useful`);
  - `media/[kind]/[id]/[n]`, `cards`, `invite`.
- Admin API: `src/app/api/admin/community/{invites,communities}`
- Tests: `tests/community-step11.test.ts`, `tests/community-hub-server.test.ts`, `tests/community-beta-pages.test.ts`

**Changed**
- `src/lib/server/community.ts`: no-beta becomes a 404; limit errors become 429; new report and moderation types; suspension days.
- `src/features/community/moderation-queue.tsx`, `report-block.tsx`
- `src/features/notifications/bell.tsx`, `src/lib/server/repository.ts` (notification kinds and tab), `src/types/trading.ts`
- `src/lib/navigation.ts`, `src/components/sidebar.tsx`, `src/components/app-shell.tsx`, `src/app/(workspace)/layout.tsx`: the "Comunidades" menu item.
- `src/features/settings/settings.tsx` (invite field), `src/features/admin/admin-dashboard.tsx` (link), `src/lib/i18n.tsx`, `src/app/system.css`
- `tests/navigation.test.ts`: the approved menu now includes Comunidades for beta users.
- `tests/production-rehearsal.test.ts`: the Part 0 exception applies only when that migration is the one being rehearsed.

## 4. Database migrations and RLS

`20261229120000_community_step11.sql` (additive; safe to rerun, and rerunning on the production copy gave identical data):

- **New tables:**
  - invites, redemptions, attempts and beta members;
  - communities and members;
  - posts, comments, reactions and daily usage.
- **Each new table:**
  - RLS on, no policies, and no grants to `anon` or `authenticated`. Production check: 0 table grants.
  - Deletions cascade from the user or the community. A useful answer and an attached card become null when deleted.
- **Indexes:** feed (community, kind, date, id), recent, author, comments by post, replies, reactions by post and date, members by user, invite attempts.
- **Grants:**
  - every new function had execute revoked from public, anon and authenticated first, then only the entry points were granted to `authenticated`;
  - the image-path lookup and the beta check are service-role only;
  - production check: anon can run 0 of them, and none of the internal helpers is callable by users.
- **Private storage bucket:** `community-media` (5 MB, PNG/JPEG/WebP).
- **Seed:** the 9 official communities, inserted only if missing.

Order on production:
1. **Fresh backup:** `~/TradeData-backups/2026-12-23-1825-before-community-step11` (52 tables, 3,008 rows), checked with `verify.mjs`.
2. **Rehearsal on that copy:** `production-rehearsal` 6/6.
3. **Every-table check:** 52 tables present, 0 changed, identical on rerun.
4. **Dry run, then applied.**
5. **After:**
   - last migration `20261229120000`;
   - trades 191, accounts 31, cards 7, follows 6, matching the backup;
   - 9 communities, 0 beta members (administrators have it without a row), private bucket present.

## 5. Branch and commits

Branch `feat/community-step-11`, cut from the Part 1 branch and pushed. Not merged, nothing on `main`.

| Commit | What |
|---|---|
| `cbbce4c` | Database |
| `9277a5a` | Server, pages, components, notifications, moderation |
| `2a4f646` | Comment images smaller; composer labelled once |
| `9a2abc4` | Rehearsal exception |

This report and its screenshots are in a fifth commit.

## 6. Tests passed

**Full suite:** 709 passed, 16 skipped (the production rehearsal, which only runs against a backup). Type check clean.

**`community-step11` (26 tests, real migrations in PGlite, 8 synthetic users):**
- **Beta:**
  - no beta → every function says not found; administrators have it;
  - only administrators create, list and revoke codes, and users can't read the codes table;
  - a valid code turns the beta on once ("already" the second time, counted once);
  - invalid, expired, revoked and used-up codes are refused;
  - a 1-use code works for one person only; the admin list shows who redeemed it;
  - 10 attempts an hour, then "limit".
- **Membership:** join and leave Oro; counts follow; no duplicate rows; search by "XAU" and by "psicologia" (accents folded); direct inserts refused.
- **Posts:**
  - a member publishes a post with a Público card, and it appears in Mi comunidad with the card's access;
  - Solo yo cards and other people's cards are refused;
  - publishing requires membership and the current rules.
- **Filter:** `t.me/` goes to review, isn't in anyone else's community feed or Mi comunidad, isn't readable by id, and its author sees it as pending. "garantizado", "señales VIP", `wa.me/` and phone numbers go to review too.
- **Direct table access:** select, insert and update on posts and reactions are refused.
- **New accounts:**
  - no links;
  - no image in a comment;
  - 3 posts or threads a day; the 4th post and the 4th thread are refused with `COMMUNITY_LIMIT_NEW`.
- **Everyone:**
  - 20 posts or threads, then refused, and the refused attempts don't count;
  - 100 comments, then refused.
- **Images:** an established account may add an image it uploaded, once; someone else's or a missing image is refused; at most 4 per post.
- **Útil:** one per person, removable, not on your own post; Destacados counts only the last 7 days.
- **Comments:**
  - one level of replies;
  - a reply notifies the comment's author, a comment the post's author;
  - no notification for your own comment;
  - a kind turned off in Avisos sends none.
- **Forum:**
  - Sin responder, then replies;
  - flat replies only;
  - only the author marks the useful answer, and not their own reply;
  - marking notifies the reply's author; marking another reply replaces it;
  - Resueltos and tag filters work;
  - hiding the useful reply by moderation clears Resuelta.
- **Reports:**
  - three reports from the same user count once; the author can't report their own;
  - three different users hide the item everywhere (community feed and Mi comunidad), and the author still sees it as hidden;
  - the automatic hide is logged (`auto_hide`, no admin, visible → hidden) and the author is notified;
  - the queue shows 3 reporters and the author's history;
  - a moderator restores it; that's logged with admin, reason, previous and new state, and the open reports are resolved;
  - restoring filtered text goes back to review, and "Aprobar" publishes it;
  - a moderator hide notifies the author with the reason;
  - only administrators can moderate.
- **Suspensions:**
  - 1 day: can read, can't post, comment or react; its status shows the end date;
  - after the end it's lifted by itself, and the history is kept;
  - 3 days is refused;
  - 7 days is 7 days;
  - permanent stays (even after 400 days) until "Quitar suspensión";
  - content isn't deleted.
- **Blocks:** blocking hides the other person's posts and stops comments between them.
- **Members:** public profiles and you are listed, and the count is everyone. The badge appears only when the profile has real statistics from its own account.
- **Grants and rerun:** internal helpers aren't callable by users, visitors can't run any community function, and the migration is safe to run again.

**`community-hub-server` (9 tests, stand-in clients):**
- no beta becomes a plain 404; limits become 429 with their code; other gates 403;
- without the beta nothing is uploaded;
- images: PNG by its bytes (a GIF, or a GIF named PNG, gives 415), 5 MB gives 413, 5 images or 2 in a comment give 422; stored as `<user>/<uuid>.png`;
- uploads are removed when the database refuses the post;
- threads can't have images or cards; posts over 2,000 characters are refused;
- images are served only when the database returns a path for this viewer;
- cards: R and % of the account; money only with "Mostrar el resultado en dinero"; no access gives "unavailable";
- pagination cursors.

**`community-beta-pages` (3 tests):** without the beta, `/comunidad`, `/comunidad/inicio` and `/comunidad/{slug}` are 404; with it they render; an unknown or malformed slug is 404; `/comunidad/reglas` has no beta check.

**`navigation`:** Comunidades sits above Amigos and only with the beta.

**Production rehearsal:** 6/6.

**Browser** (dev server, synthetic data), 6 combinations (1440 ES dark, 1440 EN light, 1024 EN dark, 1024 ES light, 390 ES dark, 390 EN light):
- Screens: directory, Mi comunidad, Publicaciones with comments open, Foro, thread, Miembros, Reglas, Admin → Comunidad, the moderation queue, Configuración → Perfil.
- In all of them: 0 overflow, 0 missing texts, 0 hyphen-minus numbers, no money outside admin pages, 0 console errors.
- Interactions:
  - Unirme moves Oro to "Tus comunidades"; search finds Cripto;
  - an empty Mi comunidad shows the message and 3 suggestions;
  - a post with `t.me/` shows "Enviado a revisión";
  - a 4th post on a new account shows "Llegaste al límite del día…";
  - Útil toggles;
  - the new-account, suspended and not-a-member notices show, and the composer is hidden for the last two;
  - the thread shows the useful answer, and the author can move it.

## 7. Tests failed

None at the end. Found and fixed on the way:
- **Card lookup:** cards were looked up by share id alone, so a post could have used another post's card details. In practice access depends only on the card and the viewer, so nothing could leak; it's fixed anyway (each post uses its own access answer).
- **The `hub.` text prefix** clashed with Importar y exportar; it's now `ch.`.
- **The composer box and its section had the same label**, which was ambiguous for screen readers.
- **Comment images** were too large.
- **Test setup:** a few expectations in my new database tests were wrong (a user who had used up their comments, the notification tag, a pre-existing public rules-version function).
- **Rehearsal:** the Part 0 exception had to apply only when that migration itself is rehearsed.

## 8. Tests not run

- **Lint:** no config in the repo.
- **Playwright end-to-end suite:** needs the local Supabase stack.
- **True concurrency:** PGlite has a single connection, so simultaneous requests couldn't be raced in tests. The limits, invite redemption and report threshold rely on row locks (upsert, `select … for update`), which serialise concurrent requests in Postgres. Their sequential behaviour is tested.
- **Signed-in checks on production:** the browser pane isn't signed in.

## 9. Production build

`next build` passed, with the new routes listed.

## 10. Screenshots

`docs/dec-23/screenshots/P2-*.png` (synthetic data, no real users or trades):
- `directory`, `home`, `posts`, `forum`, `thread`, `members`, `rules`, `admin`, `moderation`, `settings`, at 1440 / 390 in ES dark and EN light; `posts` and `forum` also at 1024;
- `home-empty-1440-es-dark` and `limit-message-1440-es-dark`.

## 11. Deployment URL

https://tradedata-o3z6x2uf9-armandocl100-4009s-projects.vercel.app

Built from a clean clone of the branch with `vercel deploy --prod --skip-domain`, then `vercel promote`.

## 12. Deployment ID and status

`dpl_Fctt1tgGrRSR1fdvWz5Vk5ZMwMxr`, Ready. `vercel inspect www.tradingdata.tech` points at it.

## 13. Live verification (signed out)

- The smoke script passed.
- `/comunidad/reglas` returns 200 with the rules.
- `/comunidad`, `/comunidad/inicio`, `/comunidad/oro` and `/admin/comunidad` return 307 (sign-in).
- GET community, feed, cards and admin-invite APIs return 401; POST posts, invite, membership and admin-invites return 401.
- The image route returns 404.
- Part 0 still works: an old link shows "Esta tarjeta no está disponible".

## 14. Remaining issues

- **Signed-in check on production is yours.** Your administrator account has the beta automatically:
  1. In Admin → Comunidad, create a code.
  2. Join Oro (XAUUSD), publish a post with a card, then a post with `t.me/`; check it's in Admin › Moderación.
  3. Open a thread and mark a useful answer.
  4. Redeem the code from a second, non-admin account, which should get 404 on `/comunidad` before redeeming.
- **Not included** (not required by the spec): authors can't edit or delete their own posts yet (moderation can hide them), and card screenshots aren't shown inside posts.
- **Members tab:** lists only public profiles, by design; private members count but aren't listed.
- **Suspension and following:** a suspension still removes the user's follows, as the foundation did.
- **Lint and true concurrency tests:** not run (point 8).
- **`main` is still behind the live site.**

## Security report (Part 2 extra)

**Beta access**
- Decided by `has_community_beta()`: administrator role, or a beta row created only by a valid redemption.
- Every community function calls `require_community_beta` first; the server turns that answer into 404.
- The pages call it before rendering. The menu item is hidden too, but that isn't the protection.
- Images go through a function that checks the beta and visibility per viewer.
- Notifications point only to content the recipient could see when it was sent. If that content is later hidden or blocked, the link opens the community but the post isn't shown (the server refuses it).

**Invite codes**
- The codes are readable only through `admin_list_invites` (administrators); the table has no grants.
- Redemption runs in one transaction with the code's row locked. Every failure gets the same answer ("invalid"). It's limited to 10 attempts per user and hour, and attempts are kept even when the code is wrong.
- A user can't redeem the same code twice (unique invite + user), and the usage limit is a database check (`uses <= max_uses`).

**RLS and grants**
- New tables: RLS on, no policies, no grants (0 on production).
- Functions: everything revoked from public, anon and authenticated, then only the entry points granted to `authenticated`.
- Internal helpers (beta check, gate, visibility, image path, status setters) aren't callable by users: tested, and checked on production.

**Privacy**
- Money is hidden unless the owner enabled it. Cards follow `card_access` (Solo yo never attachable; Amigos only for mutual friends).
- No account ids or amounts in feeds; authors are shown through `public_name` (name and @usuario only).
- The members list shows only public profiles. Pending and hidden content reaches only its author. Blocked and suspended authors' content isn't shown.
- Images are private and served per viewer, never cached; a hidden post's images return 404.

**Rate limiting**
- Daily counters, per user and local day, in one upsert with a row lock. A refused request rolls back its own increment.
- New-account rules come from the database (account age from the profile, trade count from the journal), never from the client.

**Reporting**
- One open report per reporter and item, and you can't report your own content.
- The item is locked while counting different reporters. At 3, it's hidden, `auto_hide` is logged without an admin, and the author is notified.
- Reports stay open for the queue until a moderator acts.

**Moderation**
- Only `is_moderator()` (the administrator role) can read the queue or act.
- Every action is written to `moderation_actions` with administrator, target, action, reason, time, previous and new state; automatic hides have no administrator.
- Statuses change only through moderation (a trigger restores the old status on any other update).
- Restoring doesn't skip the filter.

**Suspension enforcement**
- `is_suspended()` honours `suspended_until`. Every publishing path checks it (posts, threads, comments, replies, reactions, joining, marking a useful answer).
- Reading isn't blocked.
- Temporary suspensions end by time. Permanent ones need "Quitar suspensión", and every suspension stays in the history.
