# Memento

A personal capture-and-to-do app. You get a thought out of your head in one action, and the app brings it back when it matters: a drafted Today list each morning, timed reminders, and resurfaced ideas.

**Phase 1** (this version) includes quick add, voice and share capture, AI sorting, Today with a breakfast review, the Inbox, a shared Home list, the Idea Vault, and push reminders. It's an installable PWA.

Stack: Next.js 15 (App Router, TypeScript) on Vercel Hobby, Neon Postgres with Prisma, Auth.js (Google), the Anthropic API, Web Push, and Upstash QStash.

---

## How it works

- **Capture never waits for AI.** `POST /api/captures` saves the raw text and a placeholder item, then answers right away. Sorting runs afterwards in `after()`. If the AI fails, the item stays in the Inbox with a small dot, and the daily job retries the sort.
- **Dates are parsed by code, not guessed by AI.** The AI quotes the time words ("tomorrow at 10"). `src/lib/dates.ts` turns them into UTC using `America/Vancouver`. A time becomes `remindAt` and a day with no time becomes `dueAt`.
- **Privacy:** every item query goes through `visibleTo(userId)` in `src/lib/visibility.ts`. You see an item if you own it, it's assigned to you, or it's on the shared Home list. Tests prove neither user can read the other's private items.
- **One daily job:** `/api/cron/daily` runs at 11:00 UTC (about 04:00 Pacific). Vercel Hobby fires it somewhere in that hour. It:
  - rolls over unfinished Today items
  - retries failed sorts
  - drafts each user's Today
  - queues the 07:00 "your list is ready" push
  - queues reminders due in the next 48 hours
  - on Sundays, queues the 09:00 idea resurfacing

### Why QStash for timed reminders

Vercel Hobby cron runs at most once a day and fires anywhere within the hour. Vercel's newer **Schedules** feature (beta) can make one-off runtime schedules on Hobby, but there it always uses a **15-minute jitter window** (see vercel.com/docs/schedules/limits). A 10:00 reminder could arrive as late as 10:15, which misses the "fires at 10:00" goal. Runtime schedules can also only target Vercel Queues.

So each reminder is a single **Upstash QStash** message, delayed until `remindAt` and delivered to `/api/qstash/remind`. That route checks the QStash signature (`QSTASH_CURRENT_SIGNING_KEY` / `QSTASH_NEXT_SIGNING_KEY`) and ignores stale or duplicate deliveries.
- QStash's free tier allows a delay of at most 7 days, so reminders are queued only once they're within 48 hours. The daily job tops up the queue.
- Editing, snoozing or completing an item cancels and re-queues its message.

### Time zone note: B.C. no longer changes clocks

B.C. moved to permanent Pacific Time (UTC-7 all year) on 2026-03-08, which is tz database release 2026b or later.
- If the server runtime has older tz data, `src/lib/time.ts` detects it and applies UTC-7 itself, so reminders stay correct.
- `GET /api/health` shows the server's Vancouver time, its tz data version, and whether the correction is active.
- Phones show times using their own tz data, which updates with system updates.

---

## Setup

### 1. Database (Neon)
1. Create a Neon project in the personal org, named `memento`, in region `aws-us-west-2`.
2. Copy the **pooled** connection string into `DATABASE_URL` and the **direct** one into `DATABASE_URL_UNPOOLED`.
3. The Vercel build runs `prisma migrate deploy`, so the schema is created on the first deploy.

> Preview and production deployments share this one database. That's fine for a two-person app, but a migration on a preview branch also changes production.

### 2. Vercel
1. Import `mvanhalteren23/memento` as a new Hobby project. The framework is Next.js; the build command comes from `vercel.json`.
2. Add every variable from `.env.example` to Production, Preview and Development. Mark secrets as Sensitive.
3. Deploy. The cron job in `vercel.json` registers on the production deployment.

### 3. Google sign-in
Do this while signed in to Google with the **personal Gmail**, not the business account.

1. Open https://console.cloud.google.com/ and create a project called `Memento` (top bar → project picker → **New project**).
2. Go to **APIs & Services → OAuth consent screen**, then:
   - Choose **External** and click **Create**.
   - App name: `Memento`. Support email and developer contact: your Gmail. Save.
   - Under **Audience** / **Test users**, add both allowed Gmail addresses. While the app is in "Testing", only test users can sign in, which suits a two-person app.
   - Scopes: leave the defaults (`openid`, `email`, `profile`).
3. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**, then:
   - Application type: **Web application**. Name: `Memento web`.
   - **Authorized JavaScript origins:**
     - `https://memento-matts-projects-b6f720bc.vercel.app`
     - `http://localhost:3000`
   - **Authorized redirect URIs:**
     - `https://memento-matts-projects-b6f720bc.vercel.app/api/auth/callback/google`
     - `http://localhost:3000/api/auth/callback/google`
   - If the project's production domain turns out different (shown on the Vercel project page under **Domains**), or you add a custom domain, add `https://<that-domain>` and `https://<that-domain>/api/auth/callback/google` too.
4. Click **Create**. Put the Client ID into `AUTH_GOOGLE_ID` and the Client secret into `AUTH_GOOGLE_SECRET`, then redeploy.

Sign-in only works on domains listed above. Use the production URL for the trial. One-off preview URLs (`memento-<hash>-….vercel.app`) won't sign in unless added.

### 4. Push notifications
Run `npx web-push generate-vapid-keys` once and put the two keys in `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. On each phone, open **Settings → Turn on notifications**, then tap **Send a test**.

### 5. Reminders (QStash)
From the Upstash console (QStash tab), copy:
- the region URL into `QSTASH_URL` (US East: `https://qstash-us-east-1.upstash.io`)
- the token into `QSTASH_TOKEN`
- the two signing keys into `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`

Without these, captures still save, but timed reminders and the 07:00 push won't be sent.

### 6. Gmail and Calendar (optional, owner only)
A small Google Apps Script runs inside your own Google account every 10 minutes. It:
- sends new **Primary**-tab email to Memento, which suggests tasks for you to approve
- sends the next 14 days of your calendar, shown on Today and used to size the morning list
- copies Memento's timed reminders onto a separate calendar called **Memento**

Set `GOOGLE_SCRIPT_TOKEN` in Vercel, then follow [`apps-script/README.md`](apps-script/README.md).

When you **reply** in the Gmail thread an open email to-do came from, Memento may show **"Looks done?"** in the Suggested pile, with **Mark done** and **Keep open** buttons. It never closes anything by itself. Holding replies ("I'll get back to you") and "send the invoice" replies with nothing attached don't count.

Email-based tasks never go straight into the Inbox. They wait under **Inbox → Suggested** until you Accept, Edit or Dismiss them. A dismissed suggestion never comes back.

---

## Environment variables

| Variable | Required | What it is |
|---|---|---|
| `DATABASE_URL` | yes | Neon pooled connection string (runtime) |
| `DATABASE_URL_UNPOOLED` | yes | Neon direct connection string (migrations) |
| `AUTH_SECRET` | yes | Signs session cookies (`npx auth secret`) |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | yes | Google OAuth client |
| `ALLOWED_EMAILS` | yes | Comma-separated Google emails allowed in (case-insensitive) |
| `OWNER_EMAIL` | no | The owner; defaults to the first allowed email |
| `ANTHROPIC_API_KEY` | yes | Sorting, the Today draft, and vault reranking. Without it, captures stay "unsorted" and drafts use plain rules |
| `AI_SORT_MODEL` / `AI_DRAFT_MODEL` | no | Defaults `claude-haiku-5-5` / `claude-sonnet-5-5` |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | yes | Web push keys |
| `VAPID_SUBJECT` | no | Contact for push services; defaults to the app URL |
| `QSTASH_URL` | yes | QStash region endpoint (US East for Matt) |
| `QSTASH_TOKEN` | yes | Publishes reminder messages |
| `QSTASH_CURRENT_SIGNING_KEY` / `QSTASH_NEXT_SIGNING_KEY` | yes | Verify QStash webhooks |
| `GOOGLE_SCRIPT_TOKEN` | for Gmail/Calendar | Bearer token for the Apps Script (`openssl rand -base64 32`); maps to the owner only |
| `CRON_SECRET` | yes | Protects `/api/cron/daily` (`openssl rand -hex 32`) |
| `APP_URL` | no | Public URL for QStash callbacks; defaults to the Vercel production domain |

## Adding or removing a person

1. Edit `ALLOWED_EMAILS` in Vercel, then redeploy (env changes apply on the next deployment).
2. **Remove:** the person is locked out on their next request, because the allowlist is checked on every page and API call. Their items stay in the database.
3. **Add:** they sign in with Google, and their account is created on first sign-in.
   - While the Google consent screen is in "Testing", also add them as a test user.
   - New people start with the morning draft **off**. They can turn it on in Settings.

Nothing in the app sends email or invitations. Push notifications only go to people who signed in and turned notifications on themselves.

## Local development

```bash
cp .env.example .env    # fill in values
npm install
npx prisma migrate deploy
npm run dev
```

Tests:

```bash
npm test                                                   # pure logic
TEST_DATABASE_URL=postgresql://... npm test                # also runs the database tests (uses and wipes that DB)
```

CI (`.github/workflows/ci.yml`) starts Postgres, applies migrations, then runs type checks, all tests and a production build.

## Code map

- `src/lib/dates.ts`, `src/lib/time.ts`: date parsing and Vancouver time.
- `src/lib/capture.ts`: save, then sort (database access is injected so it can be tested).
- `src/lib/capture-repo.ts`: the Prisma side of that.
- `src/lib/sort.ts`: cleans up the AI output (kinds, follow-ups, confidence, dates).
- `src/lib/today/`: Today selection, rollover and drafting.
- `src/lib/ai/`: all prompts and model calls.
- `src/lib/visibility.ts`: who can see what.
- `src/lib/reminders.ts`, `src/lib/qstash.ts`, `src/lib/push.ts`: reminders and notifications.
- `public/sw.js`: offline shell, push display, and the Done / Snooze 1h notification actions.
- `src/lib/suggest/`: email extraction (email text is treated as untrusted), calendar busy-time and meeting prep, the calendar outbox, ingest, and accept/dismiss.
- `apps-script/`: the Google Apps Script (`Code.gs`, `appsscript.json`) and its setup guide.

## Roadmap (deferred, not built)

- **Native Android app:** read Messages and WhatsApp notifications from chats you choose (group chats off by default) and send them to the Suggested pile. It can't suggest closing tasks, because outgoing messages aren't visible to it.

## Five-minute trial checklist (Pixel)

1. Open the production URL in Chrome, sign in, then go to **⋮ → Install app**.
2. Open Memento from the home screen, then **Settings → Turn on notifications → Send a test**. The notification should appear, and the watch should buzz via Zepp.
3. Tap **+** and say or type "remind me to call the dentist tomorrow at 10". It should show in the Inbox as a follow-up for tomorrow at 10:00 a.m. The notification arrives at 10:00 with **Done** and **Snooze 1h** buttons.
4. In Chrome, open any page, then **Share → Memento**. You should see "Saved to Inbox".
5. Turn on airplane mode, add an item, then turn it off. The item syncs.
6. **Today → Draft my day**. Tap **Done** on the focus item, and drag one of the others.
7. **Ideas**: add "Idea: …", search for it with different words, then tap **Make it a to-do**.
8. Tomorrow at about 07:00, "Your list is ready" should arrive and open the review screen.
