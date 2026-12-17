/**
 * Memento <-> Google sync. Runs in Matt's own Google account every 10 minutes.
 *
 *  1. Gmail (read-only): new Primary-tab mail -> Memento, which turns real asks into
 *     *suggestions* he approves. Nothing is ever sent, labelled, archived or deleted.
 *  2. Calendar read: next 14 days from his calendars (not "Memento") -> Memento.
 *  3. Calendar write: Memento's timed items -> events on a calendar named "Memento".
 *     Only that calendar is ever written to.
 *  4. Sent replies (read-only): when Matt replies in a Gmail thread that one of his open
 *     email-derived to-dos came from, that reply goes to Memento, which may *suggest*
 *     closing the to-do. Replies in any other thread are never sent.
 *  5. Waiting on (read-only): mail Matt sends (his own words only, about 2,000 characters,
 *     attachment *names* only) goes to Memento, which may *suggest* "Waiting on Dave: quote".
 *     Sent with new email, under the same 30-minute gap. When Dave's reply later arrives in
 *     the Primary tab, Memento suggests "Dave replied — close?". Still gmail.readonly only.
 *
 * Saving database hours: Memento's database (Neon Free) sleeps after 5 idle minutes and
 * every call from this script wakes it. So each 10-minute run first looks at Gmail and
 * Calendar on Google's side only, and calls Memento only when there is something to send:
 *   - email: new Primary mail or newly sent mail (at most every EMAIL_MIN_GAP_MIN minutes,
 *     default 30), or a reply in a tracked thread
 *   - calendar read: checked at most hourly; sent only when the events changed (or every 6 h)
 *   - calendar write: at most hourly, and only in a run that is calling Memento anyway
 *     (or after 6 h)
 * Once one call is made the database is awake for a few minutes, so everything else that is
 * due goes in the same run.
 *
 * Script properties (Project Settings -> Script properties):
 *   MEMENTO_URL    e.g. https://memento-xxxx.vercel.app   (no trailing slash)
 *   MEMENTO_TOKEN  the same value as GOOGLE_SCRIPT_TOKEN in Vercel
 *   EMAIL_MIN_GAP_MIN  optional: minutes between email sends (default 30; 0 = every run)
 * Everything else in Script properties is bookkeeping the script writes itself.
 *
 * Logs contain counts only, never email or event content.
 */

var CAL_NAME = 'Memento';
var TZ = 'America/Vancouver';
var FIRST_RUN_LOOKBACK_MS = 24 * 3600 * 1000;
var EMAIL_BATCH = 10;          // server accepts at most 10 per call
var MAX_EMAILS_PER_RUN = 30;
var BODY_CHARS = 6000;
var CAL_DAYS = 14;
var TRIGGER_FN = 'sync';
var MAX_SENT_PER_RUN = 20;
var REPLY_CHARS = 4000;
var HOUR_MS = 3600 * 1000;
var DEFAULT_EMAIL_GAP_MIN = 30;
var CAL_CHECK_MS = HOUR_MS;        // read Google Calendar at most hourly
var CAL_HEARTBEAT_MS = 6 * HOUR_MS; // ...and post it at least every 6 h even if unchanged
var OUTBOX_MIN_MS = HOUR_MS;        // calendar write at most hourly
var OUTBOX_MAX_MS = 6 * HOUR_MS;    // ...and at least every 6 h
var MAX_TRACKED = 450;              // thread ids kept in Script properties (9 kB limit)
var MAX_ASKS_PER_RUN = 20;
var ASK_CHARS = 2000;

/** Run once by hand after setting the two script properties. Safe to run again. */
function setup() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('MEMENTO_URL') || !p.getProperty('MEMENTO_TOKEN')) {
    throw new Error('Set MEMENTO_URL and MEMENTO_TOKEN in Project Settings -> Script properties first.');
  }
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === TRIGGER_FN) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(TRIGGER_FN).timeBased().everyMinutes(10).create();
  ensureMementoCalendar_();
  console.log('Memento: trigger installed (every 10 minutes). Running a first sync now.');
  runOnce();
}

/** Manual test run: sends everything now, ignoring the hourly limits. */
function runOnce() {
  sync_(true);
}

/** Remove the trigger (pauses everything from the Google side). */
function uninstall() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === TRIGGER_FN) ScriptApp.deleteTrigger(t);
  });
  console.log('Memento: trigger removed.');
}

/** The 10-minute trigger. */
function sync() {
  sync_(false);
}

function now_() {
  return Date.now();
}

function sync_(force) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return; // previous run still going
  try {
    var props = PropertiesService.getScriptProperties();
    var t = now_();
    var num = function (k) { return Number(props.getProperty(k) || 0); };

    // 1. Look on Google's side only. Nothing here calls Memento.
    var email = safe_('email check', checkEmail_) || { msgs: [], cursor: 0, failed: true };
    var sent = safe_('sent check', function () { return checkSent_(t); }) || { refs: [], cursor: 0, failed: true };
    var asks = safe_('sent-mail check', function () { return checkAsks_(t); }) || { refs: [], cursor: 0, failed: true };
    var cal = null;
    if (force || t - num('CAL_CHECKED_MS') >= CAL_CHECK_MS) cal = safe_('calendar check', checkCalendar_);
    var calPost = !!cal && (force || cal.hash !== props.getProperty('CAL_HASH') || t - num('CAL_POSTED_MS') >= CAL_HEARTBEAT_MS);
    if (cal) props.setProperty('CAL_CHECKED_MS', String(t));

    var gap = props.getProperty('EMAIL_MIN_GAP_MIN');
    var gapMs = (gap === null || gap === '' || isNaN(Number(gap)) ? DEFAULT_EMAIL_GAP_MIN : Math.max(0, Number(gap))) * 60000;
    var emailDue = email.msgs.length + asks.refs.length > 0 && (force || t - num('EMAIL_POSTED_MS') >= gapMs);
    var outboxDue = force || t - num('OUTBOX_MS') >= OUTBOX_MAX_MS;

    if (!(emailDue || sent.refs.length || calPost || outboxDue)) {
      // Quiet run: Memento (and its database) is not contacted at all.
      if (!email.failed && !email.msgs.length) props.setProperty('GMAIL_CURSOR_MS', String(email.cursor));
      if (!sent.failed) props.setProperty('GMAIL_SENT_CURSOR_MS', String(sent.cursor));
      if (!asks.failed && !asks.refs.length) props.setProperty('GMAIL_ASKS_CURSOR_MS', String(asks.cursor));
      var waitingMail = email.msgs.length + asks.refs.length;
      console.log('Memento: nothing to send' + (waitingMail ? ' yet (' + waitingMail + ' new email waiting for the next send)' : '') + '; server not contacted.');
      return;
    }

    // 2. Memento's database is now awake anyway, so send everything that is due.
    if (!email.failed) safe_('email', function () { return postEmail_(email); });
    if (!asks.failed) safe_('sent mail', function () { return postAsks_(asks); });
    var tracked = safe_('tracked threads', refreshTracked_);
    if (tracked) sent = safe_('sent check', function () { return checkSent_(t); }) || sent; // again, with the fresh list
    if (!sent.failed) safe_('sent replies', function () { return postSent_(sent, tracked); });
    if (calPost) safe_('calendar read', function () { return postCalendar_(cal); });
    if (force || t - num('OUTBOX_MS') >= OUTBOX_MIN_MS) safe_('calendar write', syncCalendarWrite_);
  } finally {
    lock.releaseLock();
  }
}

function safe_(name, fn) {
  try {
    var r = fn();
    if (r && r.log !== false) console.log('Memento ' + name + ': ' + JSON.stringify(r.log || r));
    return r;
  } catch (e) {
    // Message only: never log email or event content.
    console.error('Memento ' + name + ' failed: ' + (e && e.message ? String(e.message).slice(0, 200) : 'unknown'));
    return null;
  }
}

/* ---------------- HTTP ---------------- */

function api_(method, path, body) {
  var p = PropertiesService.getScriptProperties();
  var url = String(p.getProperty('MEMENTO_URL')).replace(/\/$/, '') + path;
  var opts = {
    method: method,
    muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + p.getProperty('MEMENTO_TOKEN') },
    contentType: 'application/json',
  };
  if (body) opts.payload = JSON.stringify(body);
  var res = UrlFetchApp.fetch(url, opts);
  var code = res.getResponseCode();
  if (code < 200 || code >= 300) throw new Error(method + ' ' + path + ' -> HTTP ' + code);
  return JSON.parse(res.getContentText() || '{}');
}

/* ---------------- Gmail (read-only) ---------------- */

/** New Primary mail since the cursor (Google side only). */
function checkEmail_() {
  var props = PropertiesService.getScriptProperties();
  var cursor = Number(props.getProperty('GMAIL_CURSOR_MS') || 0);
  if (!cursor) cursor = now_() - FIRST_RUN_LOOKBACK_MS; // first run: last 24h only
  var me = myAddress_();

  var q = 'category:primary -in:chats -from:me after:' + Math.floor(cursor / 1000 - 60);
  var ids = [];
  var pageToken = null;
  do {
    var list = Gmail.Users.Messages.list('me', { q: q, maxResults: 100, pageToken: pageToken });
    (list.messages || []).forEach(function (m) { ids.push(m.id); });
    pageToken = list.nextPageToken;
  } while (pageToken && ids.length < 200);

  var msgs = [];
  ids.forEach(function (id) {
    var m = Gmail.Users.Messages.get('me', id, { format: 'full' });
    var internal = Number(m.internalDate);
    if (!(internal > cursor)) return;
    var labels = m.labelIds || [];
    if (labels.indexOf('SENT') >= 0 || labels.indexOf('DRAFT') >= 0 || labels.indexOf('SPAM') >= 0 || labels.indexOf('TRASH') >= 0) return;
    var from = header_(m, 'From');
    if (me && from.toLowerCase().indexOf(me) >= 0) return;
    msgs.push({ raw: m, internal: internal, from: from });
  });
  msgs.sort(function (a, b) { return a.internal - b.internal; });
  return { msgs: msgs.slice(0, MAX_EMAILS_PER_RUN), cursor: cursor, log: { newEmail: msgs.length } };
}

function postEmail_(email) {
  var props = PropertiesService.getScriptProperties();
  var msgs = email.msgs;
  var cursor = email.cursor;
  if (!msgs.length) {
    props.setProperty('GMAIL_CURSOR_MS', String(cursor));
    return { log: false };
  }
  props.setProperty('EMAIL_POSTED_MS', String(now_()));
  var sent = 0, created = 0, paused = false;
  for (var i = 0; i < msgs.length; i += EMAIL_BATCH) {
    var batch = msgs.slice(i, i + EMAIL_BATCH);
    var res = api_('post', '/api/ingest/email', {
      messages: batch.map(function (x) {
        var m = x.raw;
        return {
          id: m.id,
          threadId: m.threadId,
          from: x.from,
          subject: header_(m, 'Subject'),
          date: new Date(x.internal).toISOString(),
          snippet: m.snippet || '',
          bodyText: bodyText_(m.payload).slice(0, BODY_CHARS),
          link: 'https://mail.google.com/mail/u/0/#all/' + m.threadId,
        };
      }),
    });
    paused = !!res.paused;
    created += res.created || 0;
    var done = {};
    (res.done || []).forEach(function (id) { done[id] = true; });
    // Advance the cursor only past messages the server has finished with, in order.
    for (var j = 0; j < batch.length; j++) {
      if (!done[batch[j].raw.id]) {
        props.setProperty('GMAIL_CURSOR_MS', String(cursor));
        return { checked: msgs.length, sent: sent, suggestions: created, retryLater: batch.length - j };
      }
      cursor = Math.max(cursor, batch[j].internal);
      sent++;
    }
    props.setProperty('GMAIL_CURSOR_MS', String(cursor));
  }
  return { checked: msgs.length, sent: sent, suggestions: created, paused: paused };
}

function myAddress_() {
  var props = PropertiesService.getScriptProperties();
  var me = props.getProperty('MY_ADDRESS');
  if (!me) {
    me = String(Gmail.Users.getProfile('me').emailAddress || '').toLowerCase();
    props.setProperty('MY_ADDRESS', me);
  }
  return me;
}

function header_(m, name) {
  var hs = (m.payload && m.payload.headers) || [];
  for (var i = 0; i < hs.length; i++) if (hs[i].name.toLowerCase() === name.toLowerCase()) return String(hs[i].value || '');
  return '';
}

function bodyText_(part) {
  var plain = findPart_(part, 'text/plain');
  if (plain) return decode_(plain);
  var html = findPart_(part, 'text/html');
  if (html) {
    return decode_(html)
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n\n')
      .trim();
  }
  return '';
}

function findPart_(part, mime) {
  if (!part) return null;
  if (part.mimeType === mime && part.body && part.body.data) return part;
  var parts = part.parts || [];
  for (var i = 0; i < parts.length; i++) {
    var f = findPart_(parts[i], mime);
    if (f) return f;
  }
  return null;
}

function decode_(part) {
  try {
    var data = part.body.data;
    if (typeof data !== 'string') return Utilities.newBlob(data).getDataAsString('UTF-8');
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(data)).getDataAsString('UTF-8');
  } catch (e) {
    return '';
  }
}

/* ---------------- Sent replies (read-only) ---------------- */

/**
 * Tracked threads are cached in TRACKED_THREADS so a quiet run can decide on Google's side
 * whether there is a reply worth sending. The cache holds threads of Matt's open email
 * to-dos plus threads with a pending email suggestion (which may become a to-do), and is
 * refreshed from Memento in every run that calls Memento anyway.
 */
function trackedCache_() {
  var raw = PropertiesService.getScriptProperties().getProperty('TRACKED_THREADS') || '';
  var set = {};
  raw.split(',').forEach(function (t) { if (t) set[t] = true; });
  return set;
}

/** Sent mail since the sent cursor whose thread is (probably) tracked. Lists ids only: nothing is opened. */
function checkSent_(runStart) {
  var props = PropertiesService.getScriptProperties();
  var cursor = Number(props.getProperty('GMAIL_SENT_CURSOR_MS') || 0);
  if (!cursor) cursor = runStart - FIRST_RUN_LOOKBACK_MS; // first run: last 24h only
  var quietCursor = Math.max(cursor, runStart - 120000);
  var cache = trackedCache_();
  if (!Object.keys(cache).length) return { refs: [], since: cursor, cursor: quietCursor, log: false };

  var q = 'in:sent after:' + Math.floor(cursor / 1000 - 60);
  var refs = [];
  var pageToken = null;
  do {
    var list = Gmail.Users.Messages.list('me', { q: q, maxResults: 100, pageToken: pageToken });
    (list.messages || []).forEach(function (m) { refs.push(m); });
    pageToken = list.nextPageToken;
  } while (pageToken && refs.length < 300);
  var hits = refs.filter(function (r) { return cache[r.threadId]; });
  return { refs: hits, since: cursor, cursor: quietCursor, runStart: runStart, log: { trackedReplies: hits.length } };
}

/** Ask Memento which threads it tracks (only in runs that already call Memento). */
function refreshTracked_() {
  var open = api_('get', '/api/email/open-threads');
  var strict = open.paused ? [] : open.threadIds || [];
  var all = strict.concat(open.paused ? [] : open.watchThreadIds || []);
  var seen = {}, keep = [];
  all.forEach(function (t) {
    if (t && !seen[t] && keep.length < MAX_TRACKED && /^[A-Za-z0-9_-]{1,64}$/.test(t)) {
      seen[t] = true;
      keep.push(t);
    }
  });
  PropertiesService.getScriptProperties().setProperty('TRACKED_THREADS', keep.join(','));
  var strictSet = {};
  strict.forEach(function (t) { strictSet[t] = true; });
  return { strict: strictSet, log: { tracked: strict.length, watching: keep.length - strict.length, paused: !!open.paused } };
}

/** Read and send only replies in threads Memento confirmed it tracks right now. */
function postSent_(sent, tracked) {
  var props = PropertiesService.getScriptProperties();
  if (!tracked) return { log: false }; // couldn't refresh: keep the cursor, try next time
  var cursor = sent.since;
  var threads = tracked.strict;
  var msgs = [];
  sent.refs.forEach(function (ref) {
    if (!threads[ref.threadId]) return;
    var m = Gmail.Users.Messages.get('me', ref.id, { format: 'full' });
    var internal = Number(m.internalDate);
    if (!(internal > cursor)) return;
    if ((m.labelIds || []).indexOf('SENT') < 0) return;
    msgs.push({ raw: m, internal: internal });
  });
  msgs.sort(function (a, b) { return a.internal - b.internal; });
  msgs = msgs.slice(0, MAX_SENT_PER_RUN);

  var count = 0, created = 0;
  for (var i = 0; i < msgs.length; i += EMAIL_BATCH) {
    var batch = msgs.slice(i, i + EMAIL_BATCH);
    var res = api_('post', '/api/ingest/sent', {
      messages: batch.map(function (x) {
        var m = x.raw;
        return {
          id: m.id,
          threadId: m.threadId,
          to: header_(m, 'To'),
          subject: header_(m, 'Subject'),
          date: new Date(x.internal).toISOString(),
          bodyText: stripQuoted_(bodyText_(m.payload)).slice(0, REPLY_CHARS),
          attachmentNames: attachmentNames_(m.payload),
        };
      }),
    });
    created += res.created || 0;
    var done = {};
    (res.done || []).forEach(function (id) { done[id] = true; });
    for (var j = 0; j < batch.length; j++) {
      if (!done[batch[j].raw.id]) {
        props.setProperty('GMAIL_SENT_CURSOR_MS', String(cursor));
        return { sent: count, suggestions: created, retryLater: batch.length - j };
      }
      cursor = Math.max(cursor, batch[j].internal);
      count++;
    }
  }
  // Everything relevant is handled (more than MAX_SENT_PER_RUN waits for the next run).
  if (msgs.length < MAX_SENT_PER_RUN) cursor = Math.max(cursor, sent.cursor);
  props.setProperty('GMAIL_SENT_CURSOR_MS', String(cursor));
  return msgs.length ? { sent: count, suggestions: created } : { log: false };
}

/* ---------------- Waiting on: mail Matt sent (read-only) ---------------- */

/** Sent mail since the asks cursor. Lists ids only: nothing is opened until a run calls Memento. */
function checkAsks_(runStart) {
  var props = PropertiesService.getScriptProperties();
  var cursor = Number(props.getProperty('GMAIL_ASKS_CURSOR_MS') || 0);
  if (!cursor) cursor = runStart - FIRST_RUN_LOOKBACK_MS; // first run: last 24h only
  var q = 'in:sent -in:chats -in:drafts after:' + Math.floor(cursor / 1000 - 60);
  var refs = [];
  var pageToken = null;
  do {
    var list = Gmail.Users.Messages.list('me', { q: q, maxResults: 100, pageToken: pageToken });
    (list.messages || []).forEach(function (m) { refs.push(m); });
    pageToken = list.nextPageToken;
  } while (pageToken && refs.length < 200);
  return { refs: refs, since: cursor, cursor: Math.max(cursor, runStart - 120000), log: refs.length ? { sentMail: refs.length } : false };
}

/** Send Matt's own words from new sent mail (quoted history cut, ~2,000 chars, attachment names only). */
function postAsks_(asks) {
  var props = PropertiesService.getScriptProperties();
  if (!asks.refs.length) return { log: false };
  props.setProperty('EMAIL_POSTED_MS', String(now_()));
  var cursor = asks.since;
  var msgs = [];
  asks.refs.forEach(function (ref) {
    var m = Gmail.Users.Messages.get('me', ref.id, { format: 'full' });
    var internal = Number(m.internalDate);
    if (!(internal > cursor)) return;
    var labels = m.labelIds || [];
    if (labels.indexOf('SENT') < 0 || labels.indexOf('DRAFT') >= 0 || labels.indexOf('CHAT') >= 0) return;
    msgs.push({ raw: m, internal: internal });
  });
  msgs.sort(function (a, b) { return a.internal - b.internal; });
  msgs = msgs.slice(0, MAX_ASKS_PER_RUN);

  var count = 0, created = 0, paused = false;
  for (var i = 0; i < msgs.length; i += EMAIL_BATCH) {
    var batch = msgs.slice(i, i + EMAIL_BATCH);
    var res = api_('post', '/api/ingest/asks', {
      messages: batch.map(function (x) {
        var m = x.raw;
        return {
          id: m.id,
          threadId: m.threadId,
          to: [header_(m, 'To'), header_(m, 'Cc')].filter(function (v) { return v; }).join(', '),
          subject: header_(m, 'Subject'),
          date: new Date(x.internal).toISOString(),
          bodyText: stripQuoted_(bodyText_(m.payload)).slice(0, ASK_CHARS),
          attachmentNames: attachmentNames_(m.payload),
        };
      }),
    });
    paused = !!res.paused;
    created += res.created || 0;
    var done = {};
    (res.done || []).forEach(function (id) { done[id] = true; });
    for (var j = 0; j < batch.length; j++) {
      if (!done[batch[j].raw.id]) {
        props.setProperty('GMAIL_ASKS_CURSOR_MS', String(cursor));
        return { sent: count, suggestions: created, retryLater: batch.length - j };
      }
      cursor = Math.max(cursor, batch[j].internal);
      count++;
    }
  }
  if (msgs.length < MAX_ASKS_PER_RUN) cursor = Math.max(cursor, asks.cursor);
  props.setProperty('GMAIL_ASKS_CURSOR_MS', String(cursor));
  return { sent: count, suggestions: created, paused: paused };
}

/** His reply only: cut "On ... wrote:", forwarded/original-message blocks and ">" lines. */
function stripQuoted_(text) {
  var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  var out = [];
  for (var i = 0; i < lines.length; i++) {
    var t = lines[i].trim();
    if (/^-{2,}\s*(original message|forwarded message)\s*-{2,}$/i.test(t)) break;
    if (/^on\b.{0,200}\bwrote:\s*$/i.test(t)) break;
    if (/^on\b.{0,200}$/i.test(t) && /wrote:\s*$/i.test(String(lines[i + 1] || '').trim())) break;
    if (/^_{8,}$/.test(t)) break;
    if (t.charAt(0) === '>') continue;
    out.push(lines[i]);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function attachmentNames_(part) {
  var names = [];
  (function walk(p) {
    if (!p) return;
    if (p.filename) names.push(String(p.filename).slice(0, 200));
    (p.parts || []).forEach(walk);
  })(part);
  return names.slice(0, 20);
}

/* ---------------- Calendar ---------------- */

function ensureMementoCalendar_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('MEMENTO_CAL_ID');
  if (id) {
    try {
      Calendar.Calendars.get(id);
      return id;
    } catch (e) {
      id = null; // deleted by hand: make a new one
    }
  }
  var items = Calendar.CalendarList.list({ minAccessRole: 'owner' }).items || [];
  for (var i = 0; i < items.length; i++) {
    if (items[i].summary === CAL_NAME) {
      id = items[i].id;
      break;
    }
  }
  if (!id) id = Calendar.Calendars.insert({ summary: CAL_NAME, timeZone: TZ, description: 'Timed reminders from Memento. Managed automatically.' }).id;
  props.setProperty('MEMENTO_CAL_ID', id);
  return id;
}

function startOfToday_() {
  var d = new Date();
  var ymd = Utilities.formatDate(d, TZ, 'yyyy-MM-dd').split('-');
  return new Date(Number(ymd[0]), Number(ymd[1]) - 1, Number(ymd[2])); // script time zone is America/Vancouver
}

function iso_(d) {
  return Utilities.formatDate(d, TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function dateOnly_(s) {
  var p = s.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

/** Read the next 14 days (Google side only) and hash them, so unchanged calendars are not re-sent. */
function checkCalendar_() {
  var memId = ensureMementoCalendar_();
  var from = startOfToday_();
  var to = new Date(from.getTime() + CAL_DAYS * 86400000);
  var cals = Calendar.CalendarList.list({ showHidden: false }).items || [];
  var events = [];
  cals.forEach(function (c) {
    if (c.id === memId || c.summary === CAL_NAME || c.selected === false) return;
    var pageToken = null;
    do {
      var res = Calendar.Events.list(c.id, {
        timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 250, pageToken: pageToken,
      });
      (res.items || []).forEach(function (e) {
        if (e.status === 'cancelled' || !e.start) return;
        var me = (e.attendees || []).filter(function (a) { return a.self; })[0];
        if (me && me.responseStatus === 'declined') return;
        var allDay = !!e.start.date;
        events.push({
          id: e.id,
          calendarId: c.id,
          title: e.summary || '(no title)',
          start: allDay ? iso_(dateOnly_(e.start.date)) : e.start.dateTime,
          end: allDay ? iso_(dateOnly_(e.end.date)) : e.end.dateTime,
          allDay: allDay,
          location: e.location ? String(e.location).slice(0, 300) : null,
          attendeeCount: (e.attendees || []).filter(function (a) { return !a.resource; }).length,
          descriptionSnippet: e.description ? String(e.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300) : null,
          link: e.htmlLink || null,
        });
      });
      pageToken = res.nextPageToken;
    } while (pageToken && events.length < 500);
  });
  events = events.slice(0, 500);
  // The hash covers the events only (not the moving window), so a quiet calendar stays quiet.
  var hash = hash_(JSON.stringify(events));
  return { windowStart: from.toISOString(), windowEnd: to.toISOString(), events: events, hash: hash, log: { events: events.length } };
}

function postCalendar_(cal) {
  var props = PropertiesService.getScriptProperties();
  var r = api_('post', '/api/ingest/calendar', { windowStart: cal.windowStart, windowEnd: cal.windowEnd, events: cal.events });
  props.setProperty('CAL_HASH', cal.hash);
  props.setProperty('CAL_POSTED_MS', String(now_()));
  return { events: cal.events.length, prep: r.prep || 0, paused: !!r.paused };
}

function hash_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

/** Reconcile the "Memento" calendar to Memento's outbox. Only ever touches that one calendar. */
function syncCalendarWrite_() {
  var out = api_('get', '/api/calendar/outbox');
  PropertiesService.getScriptProperties().setProperty('OUTBOX_MS', String(now_()));
  if (out.paused) return { paused: true };
  var calId = ensureMementoCalendar_();
  var from = new Date(new Date(out.windowStart).getTime() - 86400000);
  var to = new Date(new Date(out.windowEnd).getTime() + 86400000);

  var existing = {};
  var pageToken = null;
  do {
    var res = Calendar.Events.list(calId, { timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: true, maxResults: 2500, pageToken: pageToken });
    (res.items || []).forEach(function (e) {
      var tag = e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.mementoItemId;
      if (tag && e.status !== 'cancelled') existing[tag] = e;
    });
    pageToken = res.nextPageToken;
  } while (pageToken);

  var created = 0, updated = 0, deleted = 0, wanted = {};
  (out.items || []).forEach(function (it) {
    var ev = existing[it.id];
    if (it.tombstone) {
      if (ev) {
        Calendar.Events.remove(calId, ev.id);
        deleted++;
      }
      return;
    }
    wanted[it.id] = true;
    var start = new Date(it.remindAt);
    var end = new Date(start.getTime() + (it.durationMin || 15) * 60000);
    var body = {
      summary: it.title,
      start: { dateTime: start.toISOString(), timeZone: TZ },
      end: { dateTime: end.toISOString(), timeZone: TZ },
      // Memento already sends the reminder push; no second buzz from Calendar.
      reminders: { useDefault: false, overrides: [] },
      extendedProperties: { private: { mementoItemId: it.id, mementoUpdatedAt: it.updatedAt } },
    };
    if (!ev) {
      Calendar.Events.insert(body, calId);
      created++;
    } else if (
      ev.summary !== it.title ||
      new Date(ev.start.dateTime).getTime() !== start.getTime() ||
      new Date(ev.end.dateTime).getTime() !== end.getTime()
    ) {
      Calendar.Events.patch(body, calId, ev.id);
      updated++;
    }
  });
  // Events we made for items that no longer have a reminder (or aren't Matt's any more).
  Object.keys(existing).forEach(function (itemId) {
    if (!wanted[itemId] && !(out.items || []).some(function (it) { return it.id === itemId; })) {
      Calendar.Events.remove(calId, existing[itemId].id);
      deleted++;
    }
  });
  return { items: (out.items || []).length, created: created, updated: updated, deleted: deleted };
}
