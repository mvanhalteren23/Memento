/**
 * Runs apps-script/Code.gs in a sandbox with fake Google services, to check the sync logic:
 * read-only Gmail use, cursor handling, and that only the "Memento" calendar is written.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

const CODE = readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8");

type Call = { svc: string; args: unknown[] };

function sandbox(opts: { gmail?: { id: string; internalDate: number; from?: string; labels?: string[] }[]; server: (method: string, path: string, body: any) => any; calendars?: any[]; memEvents?: any[] }) {
  const props: Record<string, string> = { MEMENTO_URL: "https://memento.example", MEMENTO_TOKEN: "tok" };
  const calls: Call[] = [];
  const memEvents = opts.memEvents ?? [];
  const writes: Call[] = [];
  const b64 = (s: string) => Buffer.from(s).toString("base64url");
  const forbid = (name: string) => () => {
    throw new Error(`forbidden call ${name}`);
  };
  const ctx: Record<string, unknown> = {
    console: { log: () => {}, error: (m: string) => calls.push({ svc: "error", args: [m] }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => (props[k] = v) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger: () => {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => {} }) }) }) },
    Utilities: {
      formatDate: (d: Date, _tz: string, fmt: string) =>
        fmt === "yyyy-MM-dd" ? new Date(d.getTime() - 7 * 3600e3).toISOString().slice(0, 10) : new Date(d.getTime() - 7 * 3600e3).toISOString().slice(0, 19) + "-07:00",
      base64DecodeWebSafe: (s: string) => Buffer.from(s, "base64url"),
      newBlob: (bytes: Buffer) => ({ getDataAsString: () => Buffer.from(bytes).toString("utf8") }),
    },
    UrlFetchApp: {
      fetch: (url: string, o: any) => {
        const p = url.replace("https://memento.example", "");
        calls.push({ svc: "fetch", args: [o.method, p, o.payload ? JSON.parse(o.payload) : null, o.headers.Authorization] });
        const res = opts.server(o.method, p, o.payload ? JSON.parse(o.payload) : null);
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(res) };
      },
    },
    Gmail: {
      Users: {
        getProfile: () => ({ emailAddress: "Me@Example.test" }),
        Messages: {
          list: (_u: string, q: any) => {
            calls.push({ svc: "gmail.list", args: [q.q] });
            return { messages: (opts.gmail ?? []).map((m) => ({ id: m.id })) };
          },
          get: (_u: string, id: string) => {
            const m = (opts.gmail ?? []).find((x) => x.id === id)!;
            return {
              id, threadId: `t${id}`, internalDate: String(m.internalDate), labelIds: m.labels ?? ["INBOX"], snippet: "snip",
              payload: { headers: [{ name: "From", value: m.from ?? "Dave <dave@x.test>" }, { name: "Subject", value: `S${id}` }], mimeType: "text/plain", body: { data: b64(`body ${id}`) } },
            };
          },
          modify: forbid("modify"), trash: forbid("trash"), delete: forbid("delete"), send: forbid("send"),
        },
        Drafts: { create: forbid("drafts.create") },
        Labels: { create: forbid("labels.create") },
      },
    },
    Calendar: {
      Calendars: {
        get: (id: string) => {
          if (id !== "mem") throw new Error("not found");
          return { id };
        },
        insert: () => {
          writes.push({ svc: "calendars.insert", args: [] });
          return { id: "mem" };
        },
      },
      CalendarList: { list: () => ({ items: opts.calendars ?? [{ id: "primary", summary: "me" }, { id: "mem", summary: "Memento" }] }) },
      Events: {
        list: (calId: string) => {
          if (calId === "mem") return { items: memEvents };
          return { items: [{ id: "e1", summary: "Standup", start: { dateTime: "2026-12-04T09:00:00-07:00" }, end: { dateTime: "2026-12-04T09:15:00-07:00" }, attendees: [{ email: "a" }, { email: "b", self: true, responseStatus: "accepted" }] }, { id: "declined", summary: "x", start: { dateTime: "2026-12-04T10:00:00-07:00" }, end: { dateTime: "2026-12-04T11:00:00-07:00" }, attendees: [{ self: true, responseStatus: "declined" }] }] };
        },
        insert: (body: any, calId: string) => writes.push({ svc: "insert", args: [calId, body.extendedProperties.private.mementoItemId] }),
        patch: (_b: any, calId: string, evId: string) => writes.push({ svc: "patch", args: [calId, evId] }),
        remove: (calId: string, evId: string) => writes.push({ svc: "remove", args: [calId, evId] }),
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  return { ctx: ctx as any, props, calls, writes };
}

const OUTBOX = (items: any[]) => ({ paused: false, windowStart: "2026-12-03T00:00:00Z", windowEnd: "2027-02-01T00:00:00Z", items });

describe("Apps Script", () => {
  let server: (m: string, p: string, b: any) => any;
  beforeEach(() => {
    server = (_m, p, b) =>
      p === "/api/ingest/email" ? { done: b.messages.map((x: any) => x.id), created: 0 } : p === "/api/calendar/outbox" ? OUTBOX([]) : { prep: 0 };
  });

  it("first run looks back 24h only, skips own mail and sent items, and advances the cursor", () => {
    const now = Date.now();
    const s = sandbox({
      gmail: [
        { id: "old", internalDate: now - 30 * 3600e3 },
        { id: "a", internalDate: now - 3600e3 },
        { id: "mine", internalDate: now - 1800e3, from: "Me <me@example.test>" },
        { id: "sent", internalDate: now - 1200e3, labels: ["SENT"] },
        { id: "b", internalDate: now - 600e3 },
      ],
      server: (...a) => server(...a),
    });
    s.ctx.runOnce();
    const q = s.calls.find((c) => c.svc === "gmail.list")!.args[0] as string;
    expect(q).toMatch(/^category:primary .*-from:me after:\d+$/);
    const post = s.calls.find((c) => c.svc === "fetch" && c.args[1] === "/api/ingest/email")!;
    expect((post.args[2] as any).messages.map((m: any) => m.id)).toEqual(["a", "b"]);
    expect((post.args[2] as any).messages[0].bodyText).toBe("body a");
    expect(post.args[3]).toBe("Bearer tok");
    expect(Number(s.props.GMAIL_CURSOR_MS)).toBe(now - 600e3);
  });

  it("stops the cursor at the first message the server hasn't finished", () => {
    const now = Date.now();
    server = (_m, p, b) => (p === "/api/ingest/email" ? { done: [b.messages[0].id] } : p === "/api/calendar/outbox" ? OUTBOX([]) : {});
    const s = sandbox({ gmail: [{ id: "a", internalDate: now - 3000e3 }, { id: "b", internalDate: now - 2000e3 }, { id: "c", internalDate: now - 1000e3 }], server: (...a) => server(...a) });
    s.ctx.runOnce();
    expect(Number(s.props.GMAIL_CURSOR_MS)).toBe(now - 3000e3);
  });

  it("sends other calendars' events, skipping declined ones and the Memento calendar", () => {
    let sent: any = null;
    server = (_m, p, b) => {
      if (p === "/api/ingest/calendar") sent = b;
      return p === "/api/calendar/outbox" ? OUTBOX([]) : { done: [] };
    };
    const s = sandbox({ server: (...a) => server(...a) });
    s.props.MEMENTO_CAL_ID = "mem";
    s.ctx.runOnce();
    expect(sent.events.map((e: any) => [e.id, e.calendarId, e.attendeeCount])).toEqual([["e1", "primary", 2]]);
  });

  it("reconciles only the Memento calendar: insert, patch, delete tombstones and orphans", () => {
    const at = "2026-12-05T17:00:00.000Z";
    const end = "2026-12-05T17:15:00.000Z";
    const tagged = (evId: string, itemId: string, summary: string, s = at, e = end) => ({
      id: evId, summary, start: { dateTime: s }, end: { dateTime: e }, extendedProperties: { private: { mementoItemId: itemId } },
    });
    server = (_m, p) =>
      p === "/api/calendar/outbox"
        ? OUTBOX([
            { id: "new", title: "New", remindAt: at, durationMin: 15, tombstone: false },
            { id: "same", title: "Same", remindAt: at, durationMin: 15, tombstone: false },
            { id: "renamed", title: "Renamed", remindAt: at, durationMin: 15, tombstone: false },
            { id: "gone", title: "Done", remindAt: at, durationMin: 15, tombstone: true },
          ])
        : { done: [] };
    const s = sandbox({
      server: (...a) => server(...a),
      memEvents: [tagged("ev-same", "same", "Same"), tagged("ev-ren", "renamed", "Old name"), tagged("ev-gone", "gone", "Done"), tagged("ev-orphan", "orphan", "No longer timed"), { id: "manual", summary: "Matt's own event", start: { dateTime: at }, end: { dateTime: end } }],
    });
    s.props.MEMENTO_CAL_ID = "mem";
    s.ctx.runOnce();
    expect(s.writes.map((w) => [w.svc, ...w.args])).toEqual([
      ["insert", "mem", "new"],
      ["patch", "mem", "ev-ren"],
      ["remove", "mem", "ev-gone"],
      ["remove", "mem", "ev-orphan"],
    ]);
    expect(s.writes.every((w) => w.args[0] === "mem")).toBe(true);
    expect(s.calls.filter((c) => c.svc === "error")).toEqual([]);
  });
});
