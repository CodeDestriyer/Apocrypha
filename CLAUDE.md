# Agent instructions for this repo

## Style / tone (read this)

The user is not dumb — don't over-explain. No hand-holding copy in the UI:
skip empty-state prose ("you don't have any X yet, add one…"), onboarding
hints, and captions that state the obvious. An empty list should just be
empty. Keep code comments lean too — comment the non-obvious *why*, not
every line. Prefer minimal, clean UI over explanatory text.

## Language

The platform is Spanish-only. All user-facing text is written directly in
Spanish — no translations, no `ru`/`en` fields, no language switching. UI
labels live in `src/strings.jsx` (`useStrings().t`); test content lives in
`src/varkanis/tests/data.js` as plain strings. Don't add other languages.

## Git push setup (important — read before pushing)

The user has two GitHub accounts on this machine:
- `botisystemua-cyber` — work account, currently logged into `gh` CLI. **Do not touch.**
- `CodeDestriyer` — personal account, owner of this repo.

`gh` CLI is authenticated as the work account. A naive `git push` via HTTPS will fail with 403 because credentials resolve to the work account.

This repo's `origin` remote uses an SSH host alias to bypass that:

```
origin  github-codedestriyer:CodeDestriyer/Apocrypha.git
```

The alias is defined in `~/.ssh/config` and uses `~/.ssh/id_ed25519_liferpg`, which is registered as an SSH key on the `CodeDestriyer` GitHub account.

**To push:** just `git push origin main`. It works.

**Do not:**
- Switch `gh auth` accounts.
- Change the remote URL back to `https://github.com/...` — push will break.
- Use `gh repo clone` for this repo (sets HTTPS remote). If re-cloning, use `git clone github-codedestriyer:CodeDestriyer/Apocrypha.git`.

If the SSH alias is missing (fresh machine), the config block is:

```
Host github-codedestriyer
  HostName github.com
  User git
  IdentityFile ~/.ssh/id_ed25519_liferpg
  IdentitiesOnly yes
```

Verify with: `ssh -T github-codedestriyer` — should greet as `CodeDestriyer`.

## Git identity for commits

Local repo config sets:
- `user.name`  = `botisystemua-cyber`
- `user.email` = `266281688+botisystemua-cyber@users.noreply.github.com`

That's fine — commits are authored by that identity, but pushed via the personal SSH key, which is what GitHub checks for permissions. If the user prefers commits attributed to `CodeDestriyer`, swap to that account's noreply email via `git config user.email ...` (local only — never `--global`).

## Deployment

Connected to Vercel. Push to `main` triggers auto-deploy at https://www.varkanis.com/.

**Work lands on `main`.** Default flow for this repo: finish the change,
commit, merge to `main`, `git push origin main`. Don't leave finished work
parked on a feature branch waiting for a merge request — the user wants it
deployed. Feature branches are fine as a staging area mid-task, but the task
isn't done until `main` has it.

## Paid content (Paddle)

The book is sold through Paddle, which is the merchant of record — it collects
VAT and pays out, so no company or VAT registration is needed on our side.

Flow: sign in -> `Paddle.Checkout.open()` with the Supabase user id in
`customData` -> Paddle posts `transaction.completed` to `api/paddle-webhook.js`
-> a row lands in `purchases` -> `api/book.js` signs a URL for `full.pdf`.

Google returns to the bare origin, so "Comprar" while signed out leaves the product
in sessionStorage (`buyIntent.js`); the landing reopens that page and goes on to
checkout.

Which product was paid for is resolved from the **price id server-side**, never
from `custom_data` — that field comes from the browser. Storage RLS
(`courses_full_read`) independently requires a `purchases` row, so the database
refuses the full file even if a client tries to sign it directly.

Env vars on Vercel (Production). Changing any of them needs a redeploy, since
the `VITE_` ones are baked into the bundle at build time:

    SUPABASE_URL
    SUPABASE_SERVICE_ROLE_KEY
    PADDLE_API_KEY
    PADDLE_ENV                              sandbox | production
    PADDLE_NOTIFICATION_WEBHOOK_SECRET      per notification destination
    PADDLE_PRICE_MENTES_BAJO_CONTROL        pri_...
    PADDLE_PRICE_ATENCION_BAJO_CONTROL      pri_...
    VITE_PADDLE_CLIENT_TOKEN
    VITE_PADDLE_ENV                         must match PADDLE_ENV
    VITE_PADDLE_PRICE_MENTES_BAJO_CONTROL   same pri_...
    VITE_PADDLE_PRICE_ATENCION_BAJO_CONTROL same pri_...

A product whose `VITE_PADDLE_PRICE_*` is unset shows as "Próximamente".

Sandbox and live are separate Paddle accounts with their own catalog, keys and
notification destinations. Nothing carries over between them.

The shop runs on the live account. The sandbox catalog, keys and destination
are still in place: to fall back, put the sandbox values back and set both env
vars to `sandbox`. Live values start with `live_` / `pdl_live_`, sandbox ones
with `test_` / `pdl_sdbx_` — that prefix is the quickest way to tell which
environment a deployment is actually talking to.

## Card courses (Atención Bajo Control)

Mini-courses are vertical full-screen cards (`src/varkanis/CourseViewer.jsx`),
sold on their own page (`#atencion`, defined in `src/varkanis/products.js`).

**The repo is public, so course text never goes into it.** It lives in
Supabase `course_content` (one jsonb row per product, RLS: readable only with a
`purchases` row; no write policies — write via the Supabase MCP / SQL editor).
Content shape is documented at the top of `CourseViewer.jsx`. The look is a
TikTok text-post feed: auto-rotating colour backgrounds (`BACKGROUNDS`), centered
text, `**x**` as sticker plates, a right rail (like / save / share), double tap
= like. Any card can take a background photo/GIF (`image`). Cards carry a stable
`id` — likes/saves in `profiles.course_marks` point at it, so keep ids when
editing. Reading position is saved in `profiles.course_progress`.

## Shared takes (`/t/<token>`)

The share button on a course card opens Imagen / Enlace / Copiar enlace.
`create_share()` (buyers/admins only) snapshots that one card from
`course_content` into `shares` under a 12-hex token; `get_share()` reads one by
token (anon). The table has no select policy, so shares can't be listed to
rebuild the course, and the client never supplies the card text.

`/t/<token>` is rewritten (vercel.json) to `api/take.js`: HTML with og: tags
for chat previews that redirects to `/#t/<token>` (`TakeView.jsx`: the single
card, no feed, "Ver curso"). `?img=og|story` returns the card as a PNG drawn by
`api/_lib/takeImage.js` (satori + resvg, fonts in `api/_fonts/`, colours from
`coursePalette.js`) — keep it roughly in step with the viewer's card styles.

## Author panel (`#panel`)

Double tap on the author photo (top right) opens `#panel` — only for users in
`public.admins` (checked by `is_admin()`). `src/varkanis/Panel.jsx`:

- **Courses**: edits `course_drafts` (autosaved, admin-only). "Publicar" copies
  the draft into `course_content`, which buyers read. Uploads go to the public
  `course-media` bucket. Pasting a Giphy/Tenor/Imgur page link resolves it to
  the file (`gifLink.js`; Giphy client-side, the rest via admin-only
  `api/gif.js` reading og: tags), preferring mp4.
- **Tests**: text-only overrides in `test_texts` (`{ "<dot.path>": "text" }`),
  applied in place over `tests/data.js` at load (`tests/texts.js`). Scoring and
  structure stay in code. Paths are positional — reordering items in data.js
  shifts saved overrides.

## Pizarras (Héroe › Pizarras)

Miro-style whiteboards, `src/apocrypha/PizarraSection.jsx` + `src/apocrypha/board/`.
Own table `public.boards` (`data` jsonb = `{ v, items }`, owner-only RLS), not a
profiles column — the profile row is rewritten whole on every save. Item shapes
are documented at the top of `board/model.js`. Autosaves ~0.7s after a change;
the camera per board lives in localStorage. Editing needs ≥1024px; narrower
screens get a read-only pan/pinch view.

One level of folders (`public.board_folders`; `boards.folder_id`, FK on delete
set null, so deleting a folder drops its boards to the root). Boards and folders
both have `pinned` — pinned items head their own list. Pin/move go through
`setBoardMeta()`, which doesn't bump `updated_at`.

The lists (not board contents) are cached in localStorage (`lr.boards`, per user,
cleared on sign-out), prefetched on app start and refreshed on every visit.

## Calendario (Héroe › Calendario)

`src/apocrypha/CalendarioSection.jsx`, Google-Calendar layout in the app's
palette. Events live in `public.calendar_events` (owner-only RLS); a repeating
event is one row expanded on read by `calendarRecur.js` (shared with the API —
monthly/yearly clamp to the month's last day). `start_time` null = all-day.
New events are created by clicking a day and default to 08:00–09:00 (no time
picker yet); all-day rows still render if present. `color` is a palette key (`COLORS` in the section, checked in
the DB), not a hex. Month and year views show one coloured dot per event;
clicking a day with events opens Día, an empty day opens the new-event form.

Reminders: Web Push on the morning of each occurrence. Devices subscribe via the
bell (or on saving an event with "Avisar") into `public.push_subscriptions`
(endpoint, keys, tz). With permission already granted, every app start
re-subscribes silently (`resyncPush`, from App.jsx): subscriptions die without
the page knowing — notably when main.jsx's splash recovery unregisters the SW.
Push runs on its own registration of `sw.js` scoped to `/apocrypha/` (the
manifest scope): Android credits a notification to the installed app only from
a worker inside that scope — from the site-wide `/` worker it shows as Chrome's.
Older subscriptions on `/` are moved over on the next resync. The notification
icon is a date tile drawn in the SW from the payload's `date` + `color`; the
status-bar badge is `public/cal-badge.png` (white on transparent).
`api/push.js` serves the VAPID public key (`?key`) and is
hit daily by a Vercel cron (07:23 UTC; Hobby fires late — seen up to ~1h —
so ≈08:00–09:30 Madrid). It pushes each due event once per day (`notified_on`) and drops 404/410
subscriptions. On iPhone push only works in the home-screen PWA (iOS 16.4+).

Secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (`npx web-push
generate-vapid-keys`) live in `app_secrets` (see Secrets below), plus the
existing `CRON_SECRET` env var. Rotating the keys invalidates every subscription.

## Vterminal (`#vterminal`)

News terminal, a separate project in `CodeDestriyer/DODAPI` (its own rules and
language). `src/Vterminal.jsx` shows it full-screen in an iframe of
`/vterminal/index.html`, which vercel.json proxies to that repo's GitHub Pages:
it updates by itself, nothing is copied here. Don't point the iframe at
github.io directly — the content plan in localStorage needs our origin. No login.

## Secrets

Server code reads secrets through `secret(name)` in `api/_lib/secrets.js`: a
Vercel env var of that name wins; if unset, the value comes from
`public.app_secrets` (`name`, `value`; RLS on with no policies, so service role
only). Set or rotate one there with SQL via the Supabase MCP, with no redeploy.
Currently in `app_secrets`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`. Everything
else (Paddle, Supabase, Enable Banking, `CRON_SECRET`, all `VITE_*`) is a
Vercel env var — `VITE_*` must be, since it's baked in at build time.
Older APIs read `process.env` directly; that's fine, move them to `secret()`
only if a secret of theirs needs to live in the table.

## Finanzas bank sync (Enable Banking)

Admin-only: the Enable Banking app runs in free "restricted" mode, which only
reaches the app owner's own accounts (linked first in their control panel).
`api/bank.js` does consent (`/auth` → bank → redirect back to `/api/bank` →
`/sessions`), balance refresh (daily Vercel cron + "Actualizar") and removal.
Balances only — transactions are never fetched. Rows live in
`public.bank_links` (owner read, service-role writes). A Finanzas account
links bank accounts by `identification_hash` (`f.bank = [key…]`, stable across
renewed consents); `bank.js` `useBankSync` copies the summed balance into
`f.amount` client-side, so the server never writes `profiles`. PSD2 consent
lasts ≤180 days — the section shows "Renovar" two weeks before.

Env (Vercel): `ENABLE_BANKING_APP_ID`, `ENABLE_BANKING_PRIVATE_KEY` (the .pem
contents), `CRON_SECRET`; optional `ENABLE_BANKING_REDIRECT_URL` (default
`https://www.varkanis.com/api/bank`, must match the app's registered URL).

## Gastos fijos (second page of Finanzas)

Swipe on the phone (`SwipePages.jsx`), tabs on desktop; `FinanzasSection.jsx`
hosts both pages. `src/apocrypha/useGastos.jsx`: monthly expenses in `profiles.fixed_expenses`
(`[{ id, name, amount, created_at }]`, EUR/month, mergeable column). Shows the
monthly total and ×12. Never touches the balance.
Money helpers shared with Finanzas live in `money.js`.

## Ascesis (Plan › Ascesis)

`HabitosSection.jsx`, two pages like Finanzas (`SwipePages` on the phone, tabs
on desktop). **Dejar**: quit-counters grouped by mark; a
precedente restarts the counter (`streaksOf` in `precedents.js`, derived — nothing
is overwritten). Reiniciar closes the run into `habit.runs`. **Hacer**: `type: 'evento'`
(plain day counters, no tasks; "Terminar" sets `habit.ended`, freezing the
count and moving it to the Terminados screen, "Reactivar" clears it) and `type: 'tareas'`. The latter are
handed out daily as tasks (`habitTasks.js`); each day's result is kept in
`habit.log` (`{ day: 0|1 }`, derived from the tasks, survives their deletion)
and the card shows the count of days done. Every detail draws the path as a
month calendar (`habitPath.js` + `HabitCalendar.jsx`); days with a precedente
open it. Pendientes lists only the
current page's queue.

## Tareas › Pendientes

Undated tasks live in the same `profiles.tasks` with `day: 'pendiente'`
(`PENDING_DAY`), so per-day lists skip them. Ticking one there moves it to today
as done (`queued: true` keeps it visible in Pendientes until the day ends).

Every past task should end up done or missed (double tap / right-click). The red
badge on ‹ counts those with neither mark in the last 30 days.

## Unsent profile edits

`ProfileContext` mirrors every edit the server hasn't confirmed to localStorage
(`lr.pending:<uid>`: patch + the synced base it was made on). On the next
successful read (`adopt()`) it is replayed over the fresh row by
`src/pendingProfile.js`: item by item, conflicts go to the newer side
(`edited_at` where the item has one, else the row's `updated_at`). A new
profile column holding an array of `{ id }` items belongs in
`MERGEABLE_COLUMNS`, or a conflict takes one side whole.

## Profile data / Supabase note

User profiles (stats, skills, goals, etc.) are stored in Supabase. `DEFAULT_STATS` in `src/supabase.js` only applies on profile **creation** — changing labels there does not update existing rows. `loadProfile()` runs a `reconcileStats()` migration on read that normalizes existing profiles to current defaults (preserving values by position). When renaming/reordering stats, update `DEFAULT_STATS` and the migration handles the rest on next page load.
