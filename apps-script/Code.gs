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
 *
 * Script properties (Project Settings -> Script properties):
 *   MEMENTO_URL    e.g. https://memento-xxxx.vercel.app   (no trailing slash)
 *   MEMENTO_TOKEN  the same value as GOOGLE_SCRIPT_TOKEN in Vercel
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
  sync();
}

/** Manual test run. */
function runOnce() {
  sync();
}

/** Remove the trigger (pauses everything from the Google side). */
function uninstall() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === TRIGGER_FN) ScriptApp.deleteTrigger(t);
  });
  console.log('Memento: trigger removed.');
}

function sync() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return; // previous run still going
  try {
    safe_('email', syncEmail_);
    safe_('sent replies', syncSent_);
    safe_('calendar read', syncCalendarRead_);
    safe_('calendar write', syncCalendarWrite_);
  } finally {
    lock.releaseLock();
  }
}

function safe_(name, fn) {
  try {
    var r = fn();
    console.log('Memento ' + name + ': ' + JSON.stringify(r));
  } catch (e) {
    // Message only: never log email or event content.
    console.error('Memento ' + name + ' failed: ' + (e && e.message ? String(e.message).slice(0, 200) : 'unknown'));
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

function syncEmail_() {
  var props = PropertiesService.getScriptProperties();
  var cursor = Number(props.getProperty('GMAIL_CURSOR_MS') || 0);
  if (!cursor) cursor = Date.now() - FIRST_RUN_LOOKBACK_MS; // first run: last 24h only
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
  msgs = msgs.slice(0, MAX_EMAILS_PER_RUN);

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
  if (!msgs.length) props.setProperty('GMAIL_CURSOR_MS', String(cursor));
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
 * Only replies in threads Memento is tracking (open email-derived to-dos) are read in
 * full and sent. Progress is kept in GMAIL_SENT_CURSOR_MS; nothing in Gmail is changed.
 */
function syncSent_() {
  var props = PropertiesService.getScriptProperties();
  var runStart = Date.now();
  var cursor = Number(props.getProperty('GMAIL_SENT_CURSOR_MS') || 0);
  if (!cursor) cursor = runStart - FIRST_RUN_LOOKBACK_MS; // first run: last 24h only

  var open = api_('get', '/api/email/open-threads');
  var threads = {};
  (open.threadIds || []).forEach(function (t) { threads[t] = true; });
  if (open.paused || !(open.threadIds || []).length) {
    // Nothing tracked: nothing to read. Move on so there's no backlog later.
    props.setProperty('GMAIL_SENT_CURSOR_MS', String(Math.max(cursor, runStart - 120000)));
    return { tracked: 0, sent: 0, paused: !!open.paused };
  }

  var q = 'in:sent after:' + Math.floor(cursor / 1000 - 60);
  var refs = [];
  var pageToken = null;
  do {
    var list = Gmail.Users.Messages.list('me', { q: q, maxResults: 100, pageToken: pageToken });
    (list.messages || []).forEach(function (m) { refs.push(m); });
    pageToken = list.nextPageToken;
  } while (pageToken && refs.length < 300);

  // Keep only tracked threads BEFORE reading anything else.
  var msgs = [];
  refs.forEach(function (ref) {
    if (!threads[ref.threadId]) return;
    var m = Gmail.Users.Messages.get('me', ref.id, { format: 'full' });
    var internal = Number(m.internalDate);
    if (!(internal > cursor)) return;
    if ((m.labelIds || []).indexOf('SENT') < 0) return;
    msgs.push({ raw: m, internal: internal });
  });
  msgs.sort(function (a, b) { return a.internal - b.internal; });
  msgs = msgs.slice(0, MAX_SENT_PER_RUN);

  var sent = 0, created = 0;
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
        return { tracked: open.threadIds.length, sent: sent, suggestions: created, retryLater: batch.length - j };
      }
      cursor = Math.max(cursor, batch[j].internal);
      sent++;
    }
  }
  // Everything relevant is handled (more than MAX_SENT_PER_RUN waits for the next run).
  if (msgs.length < MAX_SENT_PER_RUN) cursor = Math.max(cursor, runStart - 120000);
  props.setProperty('GMAIL_SENT_CURSOR_MS', String(cursor));
  return { tracked: open.threadIds.length, sent: sent, suggestions: created };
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

function syncCalendarRead_() {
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
  var r = api_('post', '/api/ingest/calendar', { windowStart: from.toISOString(), windowEnd: to.toISOString(), events: events.slice(0, 500) });
  return { calendars: cals.length - 1, events: events.length, prep: r.prep || 0, paused: !!r.paused };
}

/** Reconcile the "Memento" calendar to Memento's outbox. Only ever touches that one calendar. */
function syncCalendarWrite_() {
  var out = api_('get', '/api/calendar/outbox');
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
