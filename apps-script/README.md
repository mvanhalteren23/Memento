# Memento Google sync: setup (about 10 minutes, on the Mac)

This script runs **inside your own Google account**, not on Memento's server. Every 10 minutes it checks for changes on Google's side and, only when there's something new, it:

1. **Reads** new mail in your Gmail **Primary** tab and sends it to Memento. Memento turns real asks, bills and appointments into **suggestions** for you to approve.
   - The script only has read-only Gmail access.
   - It never sends, labels, archives or deletes mail.
2. **Reads** the next 14 days of your calendars, so the Today screen shows your day and the morning list shrinks on heavy meeting days.
3. **Writes** your timed Memento reminders onto a separate calendar called **Memento**. It never touches any other calendar.
4. **Notices your replies.** When you reply in a Gmail thread that one of your open email to-dos came from, the script sends that reply to Memento, which may suggest **"Looks done?"**.
   - Only replies in those tracked threads are sent. Your other sent mail is never read in full or sent.
   - Quoted history is cut off, so only your own words go.
5. **Notices what you're waiting on.** New mail you **send** goes to Memento (your own words only, about 2,000 characters, plus attachment *names*, never their content), together with new email under the same 30-minute gap. Memento's AI decides whether you asked someone for something and, if so, suggests **"Waiting on Dave: quote"** under Suggested. It never adds it by itself.
   - When Dave's reply arrives (Primary tab) in that thread, Memento suggests **"Dave replied — close?"**. It never closes anything by itself.
   - Sent mail has no Primary/Promotions tabs in Gmail, so "sent" here means everything you send except chats and drafts. Mail you send only to yourself is ignored.

Before you start, have these two things ready:
- your Memento web address, for example `https://memento-xxxx.vercel.app`
- the `GOOGLE_SCRIPT_TOKEN` value set in Vercel

Also sign in to Memento once first, so your account exists.

## Steps

1. **Use the right Google account.** In Chrome, open https://script.google.com.
   - Check the profile picture at top right shows your **personal Gmail**.
   - If not, click it and switch accounts.
2. **Create the project.** Click **New project**, then click "Untitled project" at the top and rename it **Memento sync**.
3. **Paste the code.**
   - In the left panel, click `Code.gs`, select everything in the editor and delete it.
   - Paste in the whole contents of `apps-script/Code.gs` from this repo. Press **⌘S**.
4. **Paste the manifest.**
   - Click the **gear icon (Project Settings)** on the far left.
   - Tick **Show "appsscript.json" manifest file in editor**.
   - Go back to the **Editor** (the `< >` icon) and click `appsscript.json`.
   - Replace everything in it with the contents of `apps-script/appsscript.json`. Press **⌘S**.
5. **Turn on the two Google services.** In the editor's left panel, click **+** next to **Services**:
   - Choose **Gmail API** and click **Add**.
   - Click **+** again, choose **Google Calendar API** and click **Add**.

   (The manifest you pasted already lists them. If they show up under Services, they're on.)
6. **Add your address and token.** Click **Project Settings** (gear), scroll to **Script Properties**, then **Add script property**:
   - Property `MEMENTO_URL`, value: your Memento address, with no slash at the end.
   - Property `MEMENTO_TOKEN`, value: the same token as `GOOGLE_SCRIPT_TOKEN` in Vercel.
   - Click **Save script properties**.
7. **Run setup.**
   - Back in the **Editor**, open `Code.gs`. In the toolbar's function dropdown, choose **setup**, then click **Run**.
   - Google asks for permission: click **Review permissions** and choose your personal Gmail.
   - You'll see **"Google hasn't verified this app."** That's expected, because it's your own script. Click **Advanced**, then **Go to Memento sync (unsafe)**.
   - Check the list. It should only ask to:
     - read your email (not send, delete or change it)
     - see your calendars and their events
     - make and manage a calendar it creates
     - connect to an external service
     - manage its own trigger
   - Click **Allow**.
8. **Check it worked.**
   - The **Execution log** at the bottom should show lines like `Memento email: {"checked":3,...}`.
   - In Google Calendar you'll now have a calendar called **Memento**.
   - In the Memento app, **Settings → Gmail and Calendar** shows "Email checked just now".

That's it. It now runs every 10 minutes by itself.

## Updating the script

This version adds the "Looks done?" step (4 above) and **saves database hours**: each 10-minute run now checks Gmail and Calendar on Google's side first and only calls Memento when there's something to send (see "Saving database hours" in the main README). To update an existing install:

1. Open **Memento sync** at https://script.google.com.
2. Replace everything in `Code.gs` with the new file and press **⌘S**.
   - If your copy has extra lines in `setup()` that fill in `MEMENTO_URL` / `MEMENTO_TOKEN`, put them back the same way. `setup()` still checks those two properties first, and every property name is unchanged.
3. Done. The 10-minute trigger picks up the new code by itself. You don't need to run `setup` again.

**No new permissions.** `appsscript.json` is unchanged. Reading your Sent mail uses the read-only Gmail access you already granted (`gmail.readonly` covers every label, including Sent), and the change check uses only the script's own storage. Google only asks for approval again when a script's permissions change, so you won't see the "Google hasn't verified this app" screen again.

**What you'll see in the logs:** most runs now log `Memento: nothing to send; server not contacted.` That's the point. **runOnce** still sends everything straight away, for testing.

**Optional:** to change how often new email is sent, add the script property `EMAIL_MIN_GAP_MIN` (minutes, default `30`; `0` sends on every run).

## Updating for "Waiting on" (December 2026)

Replace `Code.gs` with the new file as above and press **⌘S**. `appsscript.json` is unchanged and the script still uses **read-only Gmail** (`gmail.readonly` covers Sent), so Google won't ask for permission again. The new bookkeeping property `GMAIL_ASKS_CURSOR_MS` is written by the script itself; on its first run it looks back 24 hours of sent mail.

## Good to know
- **First run:** it only looks at the last 24 hours of email, so there's no flood of old mail.
- **What's sent to Memento:**
  - Incoming email: sender, subject, date, a snippet and up to about 6,000 characters of the text.
  - Your replies in tracked threads: recipient, subject, date, your reply text (up to about 4,000 characters) and attachment file names.
  - Mail you send (for "Waiting on"): recipients, subject, date, your own text (up to about 2,000 characters) and attachment file names.
  - Memento stores only the suggestion (title, one-line reason, sender, subject and a link back to Gmail), never the email or reply text.
- **First run of the reply step:** it looks back 24 hours, tracked in its own `GMAIL_SENT_CURSOR_MS` property.
- **Pausing:**
  - In the app, use **Settings → Gmail and Calendar** to pause email or calendar.
  - To stop the script itself, run **uninstall** from the function dropdown.
- **Test run:** choose **runOnce** and click **Run**.
- **Logs** show only counts, never email or event content: **Executions** in the left panel.
- **If calendar writing fails** with an "insufficient permission" error, your Google account may not offer the narrow `calendar.app.created` permission. In `appsscript.json`:
  - replace the three `calendar…` scopes with `"https://www.googleapis.com/auth/calendar"`
  - run **setup** again and approve.
