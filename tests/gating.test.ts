/**
 * Database-hours rules on the server: bad or missing tokens are refused before any database
 * work, and /api/health and /.well-known/assetlinks.json never touch the database.
 *
 * DATABASE_URL points at a closed port here, so any database call would fail with a 500.
 */
import { describe, expect, it, vi } from "vitest";

// The session helper needs a real Next request; here it simply finds nobody signed in.
vi.mock("@/auth", () => ({ auth: async () => null, handlers: {}, signIn: async () => {}, signOut: async () => {} }));

process.env.DATABASE_URL = "postgresql://nobody:nothing@127.0.0.1:9/none?connect_timeout=1";
process.env.GOOGLE_SCRIPT_TOKEN = "test-script-token-0123456789abcdef";
process.env.ALLOWED_EMAILS = "matt@example.test,naomi@example.test";

const req = (path: string, auth: string | null, body?: unknown) =>
  new Request(`http://localhost${path}`, {
    method: body ? "POST" : "GET",
    headers: { ...(auth ? { authorization: auth } : {}), "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

describe("server gating (no database)", async () => {
  const routes = {
    email: (await import("@/app/api/ingest/email/route")).POST,
    calendar: (await import("@/app/api/ingest/calendar/route")).POST,
    sent: (await import("@/app/api/ingest/sent/route")).POST,
    threads: (await import("@/app/api/email/open-threads/route")).GET,
    outbox: (await import("@/app/api/calendar/outbox/route")).GET,
    messages: (await import("@/app/api/ingest/messages/route")).POST,
    focus: (await import("@/app/api/android/focus/route")).GET,
    focusAction: (await import("@/app/api/android/focus/action/route")).POST,
    me: (await import("@/app/api/android/me/route")).GET,
    captures: (await import("@/app/api/captures/route")).POST,
    asks: (await import("@/app/api/ingest/asks/route")).POST,
    places: (await import("@/app/api/android/places/route")).GET,
    fired: (await import("@/app/api/android/places/fired/route")).POST,
    placesApi: (await import("@/app/api/places/route")).GET,
    done: (await import("@/app/api/items/[id]/done/route")).POST,
  };
  const { GET: health } = await import("@/app/api/health/route");
  const { GET: assetlinks } = await import("@/app/api/android/assetlinks/route");

  it("Apps Script routes: missing or wrong token -> 401 without touching the database", async () => {
    for (const auth of [null, "Bearer wrong-token-wrong-token-wrong", "Basic abc"]) {
      expect((await routes.email(req("/api/ingest/email", auth, { messages: [] }))).status).toBe(401);
      expect((await routes.calendar(req("/api/ingest/calendar", auth, { events: [] }))).status).toBe(401);
      expect((await routes.sent(req("/api/ingest/sent", auth, { messages: [] }))).status).toBe(401);
      expect((await routes.threads(req("/api/email/open-threads", auth))).status).toBe(401);
      expect((await routes.outbox(req("/api/calendar/outbox", auth))).status).toBe(401);
      expect((await routes.asks(req("/api/ingest/asks", auth, { messages: [] }))).status).toBe(401);
    }
  });

  it("device routes: malformed device tokens -> 401 without touching the database", async () => {
    for (const auth of [null, "Bearer nope", "Bearer mdt1_short", `Bearer mdt1_${"x".repeat(42)}!`, "Bearer test-script-token-0123456789abcdef"]) {
      expect((await routes.messages(req("/api/ingest/messages", auth, { messages: [] }))).status).toBe(401);
      expect((await routes.focus(req("/api/android/focus", auth))).status).toBe(401);
      expect((await routes.focusAction(req("/api/android/focus/action", auth, { action: "done" }))).status).toBe(401);
      expect((await routes.me(req("/api/android/me", auth))).status).toBe(401);
      if (auth) expect((await routes.captures(req("/api/captures", auth, { clientId: "c1", text: "x" }))).status).toBe(401);
      expect((await routes.places(req("/api/android/places", auth))).status).toBe(401);
      expect((await routes.fired(req("/api/android/places/fired", auth, { placeId: "p", at: new Date().toISOString() }))).status).toBe(401);
      if (auth) {
        expect((await routes.placesApi(req("/api/places", auth))).status).toBe(401);
        expect((await routes.done(req("/api/items/x/done", auth, {}), { params: Promise.resolve({ id: "x" }) })).status).toBe(401);
      }
    }
  });

  it("new signed-in routes (shopping, places, build queue): no session -> 401 without touching the database", async () => {
    const ctx = { params: Promise.resolve({ id: "x" }) };
    const checks: [string, Promise<Response>][] = [
      ["clear", (await import("@/app/api/shopping/clear/route")).POST(req("/api/shopping/clear", null, {}))],
      ["places", (await import("@/app/api/places/route")).GET(req("/api/places", null))],
      ["places POST", (await import("@/app/api/places/route")).POST(req("/api/places", null, { name: "Home", lat: 1, lng: 1 }))],
      ["place PATCH", (await import("@/app/api/places/[id]/route")).PATCH(req("/api/places/x", null, { name: "y" }), ctx)],
      ["build GET", (await import("@/app/api/build/projects/[id]/route")).GET(req("/api/build/projects/x", null), ctx)],
      ["build split", (await import("@/app/api/build/projects/[id]/split/route")).POST(req("/api/build/projects/x/split", null, { text: "abc" }), ctx)],
      ["build order", (await import("@/app/api/build/projects/[id]/order/route")).PATCH(req("/api/build/projects/x/order", null, { ids: ["a"] }), ctx)],
      ["build push", (await import("@/app/api/build/projects/[id]/push/route")).POST(req("/api/build/projects/x/push", null, { ids: ["a"] }), ctx)],
      ["prompt PATCH", (await import("@/app/api/build/prompts/[id]/route")).PATCH(req("/api/build/prompts/x", null, { title: "t" }), ctx)],
      ["suggestion restore", (await import("@/app/api/suggestions/[id]/restore/route")).POST(req("/api/suggestions/x/restore", null, {}), ctx)],
      ["done", (await import("@/app/api/items/[id]/done/route")).POST(req("/api/items/x/done", null, {}), ctx)],
    ];
    for (const [name, p] of checks) expect([name, (await p).status]).toEqual([name, 401]);
  });

  it("/api/health and assetlinks answer without the database", async () => {
    const h = await health();
    expect(h.status).toBe(200);
    expect((await h.json()).ok).toBe(true);
    const a = await assetlinks();
    expect(a.status).toBe(200);
    expect(Array.isArray(await a.json())).toBe(true);
  });
});
