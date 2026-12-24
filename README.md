# Memento

A personal capture-and-to-do app. You get a thought out of your head in one action, and the app brings it back when it matters: a drafted Today list each morning, timed reminders, and resurfaced ideas.

**Phase 1** includes quick add, voice and share capture, AI sorting, Today with a breakfast review, the Inbox, a shared Home list, the Idea Vault, and push reminders. It's an installable PWA.

**Google sync** adds Gmail and Calendar through a small Apps Script, and "Looks done?" suggestions when you reply to an email to-do.

**Android app** (`android/`) wraps the web app for the Pixel and adds one-tap voice capture (Quick Settings tile, home-screen widget, Pixel Quick Tap) and, on Matt's phone only, tasks from Messages and WhatsApp texts. See [Android app](#7-android-app-pixel).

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

### Saving database hours (Neon Free)

Neon's Free plan gives 100 compute-hours a month, and the database sleeps after 5 idle minutes. Every request that touches the database wakes it for at least those 5 minutes, so the rule is: **only wake it when there's real work**.

- **Apps Script** (runs every 10 minutes): looks at Gmail and Calendar on Google's side first, and calls Memento only when something needs sending:
  - new Primary email, at most every 30 minutes (script property `EMAIL_MIN_GAP_MIN`, `0` = every run)
  - a reply in a tracked email thread ("Looks done?")
  - calendar: read from Google at most hourly, sent only if the events changed, and at least every 6 hours
  - calendar write (the "Memento" calendar): at most hourly, only in a run that is calling Memento anyway, or after 6 hours
  - once one call is made, everything else that's due goes in the same run (the database is awake anyway)
- **Server:** the script and device tokens are checked *before* any database query, so bad or missing tokens never wake it. `/api/health` and `/.well-known/assetlinks.json` never touch the database.
- **Android app:** captures send right away (you're using it). Texts are batched: Naomi's after about 2 minutes, everyone else's after about 20. The widget refreshes from any capture or text upload for free; its own background refresh runs at most every 30 minutes and only when the screen is on, between 6 a.m. and 10 p.m., with the widget on the home screen.

**Expected awake time from the Apps Script** (each wake ≈ 5–6 minutes):

| | Wakes per day | Awake per day | Per month |
|---|---|---|---|
| Before this change (every 10 min, always) | 144 | ~13 h | ~400 h |
| Quiet day (a handful of emails) | ~10 | ~1 h | ~30 h |
| Busy weekday (mail all day) | ~25 | ~2.3 h | ~70 h if every day were like this |
| Worst case (new mail every 30 min, day and night) | ~56 | ~5 h | ~150 h |

On top of that come your own use of the app, timed reminders (each one wakes it briefly) and the daily job. Neon counts compute-hours as hours awake × compute size, so if the compute runs at Neon's 0.25 CU minimum, each awake hour costs a quarter of a compute-hour. Raise `EMAIL_MIN_GAP_MIN` to 60 if you get close to the limit.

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

### 7. Android app (Pixel)

The Android app is the same Memento web app, opened full-screen through Chrome (a "Trusted Web Activity"), plus a few things only an app can do:
- **Instant capture**: a Quick Settings tile, a home-screen widget (mic button + what's first on Today), and a "Memento Capture" icon for Pixel Quick Tap. It opens a text box with the keyboard up: type, or tap 🎤 **on the keyboard** and talk for as long as you like (it keeps going through pauses). Prefer the old way? **Phone settings → Start listening automatically**. You can also Share text to it. Captures made offline wait on the phone, and text you didn't save is still there next time.
- **Tasks from texts** (Matt's phone only, off until you turn it on): reads new one-on-one Google Messages and WhatsApp chats from their notifications. Texts from Naomi go straight into your Inbox (a texted list becomes separate items, tagged "from Naomi"). Real asks from anyone else go to **Suggested**, like email. Group chats, your own messages, codes, bank alerts and short-code senders are never sent. **Phone settings** shows whether it's working: the last message read, the last one skipped and why, and the last upload.
- **Place reminders** (off until you turn it on in **Phone settings**): "when I'm at Costco, get dog food" buzzes when you arrive. Needs Location set to **Allow all the time**. Save a place from the item itself or under web **Settings → Places**.

**Vercel (once):** set `ANDROID_PACKAGE_NAME` = `io.github.mvanhalteren23.memento` and `ANDROID_CERT_SHA256` = the fingerprint shown on the GitHub Release you install, then redeploy. Until then the app still works, with a thin address bar at the top.

#### Install on the phone (about 5 minutes)
1. On the Pixel, open Chrome and go to **github.com/mvanhalteren23/memento/releases**. Open the newest **Memento Android** release and tap the `.apk` file under **Assets**.
2. Tap **Download**, then **Open**. If Android says Chrome isn't allowed to install apps, tap **Settings**, turn on **Allow from this source**, go back and tap **Install**. If Play Protect warns about an unknown app, tap **More details → Install anyway**.
3. Open **Memento** from your apps. It's the same site, so you're probably already signed in. If not, sign in with Google.
4. If you installed Memento from Chrome before (the home-screen web app), long-press that old icon and **Uninstall** it, so you don't get two icons or double notifications.
5. In Memento, go to **Settings → Turn on notifications**, allow them, then tap **Send a test**. Reminders still have **Done** and **Snooze 1h** buttons, and they work from the notification.
6. Still in **Settings**, under **Android app**, tap **Connect Android app**. The phone switches to a screen that says **Connected as Matt**. (If nothing happens, tap **Didn't switch? Open the Memento app**.) The phone is now listed under Android app, where you can **Disconnect** it any time.
7. Add the quick-capture shortcuts you want:
   - **Quick Settings tile:** swipe down twice, tap the pencil, drag **Memento** up into your tiles.
   - **Widget:** long-press the home screen → **Widgets** → **Memento**.
   - **Quick Tap:** Android **Settings → System → Gestures → Quick Tap → Open app → Memento Capture**. Double-tap the back of the phone to capture.
8. **Texts (Matt only):** on the "Connected" screen tap **Set up message reading** (or long-press the Memento icon → **Phone settings**). Read the explanation, tap **Turn on**, then **Allow notification access** and switch Memento on.
   - If Android says it's a **restricted setting**: open **Settings → Apps → Memento**, tap **⋮** (top right) → **Allow restricted settings**, then try again. Android does this for apps not installed from the Play Store.
   - You can switch off Google Messages, WhatsApp or WhatsApp Business separately, or turn reading off entirely.
9. **Which contact is Naomi:** in Memento's web **Settings → Texts from Naomi**, list the names she appears under in your Messages / WhatsApp contacts (for example `Naomi, Wife`). Empty means her Memento name. Emoji are ignored.

**Updating:** install the newer APK from Releases the same way; it installs over the old one. (Coming from 1.0.1 or 1.0.3, which crashed on launch: those were signed with an older debug key, so **uninstall Memento first**, then install the new one and tap **Connect Android app** again. After that, updates install over each other.)

**If Memento ever crashes:** the next time you open it, it shows **Memento crashed last time** with **Copy details**. Tap it and paste the text to whoever is helping. The report stays on the phone and holds only the app and Android version, the phone model and the technical error. If Android says the app "conflicts with an existing package", the signing key changed (see below): uninstall Memento first, install, and tap **Connect Android app** again.

#### Amazfit Balance (Zepp)
Reminders now come from the **Memento** app rather than Chrome, so tell Zepp to pass them on:
1. Open **Zepp → Profile** (bottom right) → **Amazfit Balance** → **Notifications** (on some versions **App alerts** or **Notifications and reminders**), and make sure app alerts are on.
2. Open the app list (**Manage apps**), find **Memento** and switch it on.
3. If nothing arrives: in Android **Settings → Notifications → Device & app notifications**, check **Zepp** has access, and in **Settings → Apps → Zepp → App battery usage** choose **Unrestricted**.
4. Test it: Memento **Settings → Send a test**. The watch should buzz.

**Capturing from the watch:** if a Zepp notification starts with `todo:` or `memento:`, the Memento app saves the rest (notification access needed). Other Zepp notifications are left alone.

#### Release signing key (one time, on the Mac)
Without these secrets, GitHub builds a **debug-signed** APK (named `…-DEBUG-SIGNED.apk`), always with the same debug key kept in GitHub's build cache (a weekly job keeps it from expiring once this is merged to `main`). If that cache is ever lost, the build says so, the key changes and the next update must be installed fresh. A release key avoids that for good.
1. In Terminal (needs Java; if it says "Unable to locate a Java Runtime", run `brew install --cask temurin` first):
   ```bash
   keytool -genkeypair -v -keystore memento-release.jks -alias memento -keyalg RSA -keysize 4096 -validity 10000
   ```
   Choose a strong password. The name questions can be anything.
2. Save `memento-release.jks` and the password in your password manager. If you lose them, updates need an uninstall and reinstall.
3. Copy the key as text: `base64 -i memento-release.jks | pbcopy`
4. On GitHub: the repo → **Settings → Secrets and variables → Actions → New repository secret**. Add four secrets:
   - `MEMENTO_KEYSTORE_BASE64`: paste (from step 3)
   - `MEMENTO_KEYSTORE_PASSWORD`: the password
   - `MEMENTO_KEY_ALIAS`: `memento`
   - `MEMENTO_KEY_PASSWORD`: the key password (the same one, if you just pressed Enter when asked)
5. Run the build: **Actions → Android → Run workflow**. The new release says **Release-signed**.
6. Copy that release's certificate SHA-256 into Vercel's `ANDROID_CERT_SHA256` and redeploy.
7. On the phone, uninstall the debug-signed Memento once, install the release one, and tap **Connect Android app** again. From then on, updates install over each other.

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
| `ANDROID_PACKAGE_NAME` | for the Android app | `io.github.mvanhalteren23.memento`. Served in `/.well-known/assetlinks.json` and used by "Connect Android app" |
| `ANDROID_CERT_SHA256` | for the Android app | The APK's signing-certificate SHA-256, `AB:CD:…` (comma-separate several). Shown on each GitHub Release and in the Actions run summary. Not a secret |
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
- `src/lib/repeat.ts`: repeating to-dos (next one on Done; missed ones move instead of piling up).
- `src/lib/today/`: Today selection, rollover and drafting.
- `src/lib/ai/`: all prompts and model calls.
- `src/lib/visibility.ts`: who can see what.
- `src/lib/reminders.ts`, `src/lib/qstash.ts`, `src/lib/push.ts`: reminders and notifications.
- `public/sw.js`: offline shell, push display, and the Done / Snooze 1h notification actions.
- `src/lib/suggest/`: email extraction (email text is treated as untrusted), calendar busy-time and meeting prep, the calendar outbox, ingest, and accept/dismiss.
- `apps-script/`: the Google Apps Script (`Code.gs`, `appsscript.json`) and its setup guide.
- `src/lib/devices.ts`: linked Android phones (hashed tokens, revoke).
- `src/lib/suggest/message.ts`, `messages-ingest.ts`: texts from the phone (Naomi → Inbox, others → Suggested).
- `src/lib/android/`: the widget's focus item and `assetlinks.json`.
- `android/`: the Android app (Kotlin). `.github/workflows/android.yml` builds it and publishes the APK.

## Roadmap (deferred, not built)

- Gemini / Claude capture connectors.

## Five-minute trial checklist (Pixel)

1. Open the production URL in Chrome, sign in, then go to **⋮ → Install app**.
2. Open Memento from the home screen, then **Settings → Turn on notifications → Send a test**. The notification should appear, and the watch should buzz via Zepp.
3. Tap **+** and say or type "remind me to call the dentist tomorrow at 10". It should show in the Inbox as a follow-up for tomorrow at 10:00 a.m. The notification arrives at 10:00 with **Done** and **Snooze 1h** buttons.
4. In Chrome, open any page, then **Share → Memento**. You should see "Saved to Inbox".
5. Turn on airplane mode, add an item, then turn it off. The item syncs.
6. **Today → Draft my day**. Tap **Done** on the focus item, and drag one of the others.
7. **Ideas**: add "Idea: …", search for it with different words, then tap **Make it a to-do**.
8. Tomorrow at about 07:00, "Your list is ready" should arrive and open the review screen.
