/** Shopping, waiting-on, places and Build Queue against real Postgres. AI and GitHub are faked. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.QSTASH_TOKEN;
process.env.ALLOWED_EMAILS = "matt@example.test,naomi@example.test";
process.env.OWNER_EMAIL = "matt@example.test";

describe.skipIf(!url)("new features (database)", async () => {
  const { prisma } = await import("@/lib/db");
  const { prismaCaptureRepo } = await import("@/lib/capture-repo");
  const { saveCapture, sortCapture } = await import("@/lib/capture");
  const { ingestMessages } = await import("@/lib/suggest/messages-ingest");
  const { ingestAsks, ingestEmails, openEmailThreads } = await import("@/lib/suggest/ingest");
  const { acceptSuggestion, pendingSuggestions } = await import("@/lib/suggest/decide");
  const { clearTickedShopping, markDone, shoppingItems, updateItem } = await import("@/lib/items");
  const { savePlace, geofencesFor, placeFired } = await import("@/lib/places-db");
  const { createDevice } = await import("@/lib/devices");
  const { GET: placesGET } = await import("@/app/api/android/places/route");
  const { POST: firedPOST } = await import("@/app/api/android/places/fired/route");
  const { POST: donePOST } = await import("@/app/api/items/[id]/done/route");
  const build = await import("@/lib/build/queue");

  type U = Awaited<ReturnType<typeof prisma.user.create>>;
  let matt: U;
  let naomi: U;
  let n = 0;
  const cid = () => `t-${Date.now()}-${++n}`;
  const req = (path: string, token: string | null, body?: unknown) =>
    new Request(`http://localhost${path}`, {
      method: body ? "POST" : "GET",
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  async function capture(userId: string, text: string, ai: unknown[], extra: Record<string, unknown> = {}) {
    const { capture: c } = await saveCapture(prismaCaptureRepo, { userId, clientId: cid(), rawText: text, source: "phone", ...extra });
    await sortCapture(prismaCaptureRepo, async () => ai, c.id);
    return c;
  }

  beforeEach(async () => {
    for (const t of ["buildPrompt", "buildRun", "device", "suggestion", "ingestedRef", "item", "capture", "place", "project", "user"] as const) {
      await (prisma[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
    }
    matt = await prisma.user.create({ data: { email: "matt@example.test", name: "Matt", role: "owner" } });
    naomi = await prisma.user.create({ data: { email: "naomi@example.test", name: "Naomi", role: "partner", todayDraftEnabled: false } });
  });
  afterAll(async () => prisma.$disconnect());

  describe("shopping", () => {
    it("a mixed capture splits: groceries to the shared Home list, chores stay private", async () => {
      await capture(matt.id, "buy dog food and call the vet", [
        { title: "Buy dog food", kind: "todo", shopping: true, aisle: "household", confidence: 0.9 },
        { title: "Call the vet", kind: "followup", person: "vet", confidence: 0.9 },
      ]);
      const items = await prisma.item.findMany({ orderBy: { title: "asc" } });
      expect(items.map((i) => [i.title, i.visibility, i.shopping, i.aisle])).toEqual([
        ["Call the vet", "private", false, null],
        ["Dog food", "shared_home", true, "household"],
      ]);
      // Naomi sees the dog food on the shopping list, not Matt's private follow-up.
      expect((await shoppingItems(naomi.id)).map((i) => i.title)).toEqual(["Dog food"]);
    });

    it("Naomi's texted 'grab milk' goes to the shared list, tagged from Naomi", async () => {
      const ids: string[] = [];
      await ingestMessages(matt, [{ id: "msgid0001xyz", app: "messages", conversation: "ab".repeat(16), sender: "Naomi", text: "grab milk", timestamp: new Date().toISOString() }], async () => [], (id) => ids.push(id));
      for (const id of ids) await sortCapture(prismaCaptureRepo, async () => [{ title: "Grab milk", kind: "todo", shopping: true, aisle: "dairy_eggs", confidence: 0.9 }], id);
      const [milk] = await prisma.item.findMany();
      expect(milk).toMatchObject({ title: "Milk", visibility: "shared_home", area: "home", shopping: true, fromName: "Naomi", assigneeId: null });
    });

    it("duplicate guard: 'milk' while an unticked 'milk' exists bumps it to ×2 (quick add and sort)", async () => {
      await capture(naomi.id, "milk", [{ title: "Milk", kind: "todo", shopping: true, aisle: "dairy_eggs", confidence: 0.9 }], { shared: true, context: { shopping: true } });
      // Quick add from the Shopping view: bumped straight away, no second row, nothing to sort.
      const { capture: c2 } = await saveCapture(prismaCaptureRepo, { userId: matt.id, clientId: cid(), rawText: "Milk", source: "phone", shared: true, context: { shopping: true } });
      expect((await prisma.capture.findUniqueOrThrow({ where: { id: c2.id } })).sortState).toBe("sorted");
      // Captured some other way ("grab some milk" in a voice note): merged when sorted.
      await capture(matt.id, "grab some milk", [{ title: "Grab some milk", kind: "todo", shopping: true, confidence: 0.9 }]);
      const open = await prisma.item.findMany({ where: { shopping: true, status: { in: ["inbox", "today"] } } });
      expect(open).toHaveLength(1);
      expect(open[0].qty).toBe(3);
      // Ticked milk doesn't count: a new one is a new row.
      await markDone(matt, open[0].id);
      await capture(matt.id, "milk", [{ title: "Milk", kind: "todo", shopping: true, confidence: 0.9 }], { shared: true, context: { shopping: true } });
      expect(await prisma.item.count({ where: { shopping: true, status: "inbox" } })).toBe(1);
      // Clear ticked: the ticked row leaves the view.
      expect(await clearTickedShopping(naomi.id)).toBe(1);
      expect((await shoppingItems(naomi.id)).map((i) => [i.title, i.status])).toEqual([["Milk", "inbox"]]);
    });

    it("untick puts a row back", async () => {
      await capture(matt.id, "eggs", [{ title: "Eggs", kind: "todo", shopping: true, confidence: 0.9 }], { shared: true, context: { shopping: true } });
      const [eggs] = await prisma.item.findMany();
      await markDone(naomi, eggs.id);
      await updateItem(naomi, eggs.id, { status: "inbox" });
      expect(await prisma.item.findUniqueOrThrow({ where: { id: eggs.id } })).toMatchObject({ status: "inbox", doneAt: null });
    });
  });

  describe("waiting on", () => {
    const sent = { id: "s1", threadId: "th1", to: "Dave Smith <dave@acme.test>", subject: "Deck", date: new Date().toISOString(), bodyText: "Hi Dave, can you send me the quote for the deck by Friday?" };

    it("sent mail -> pending 'Waiting on Dave: quote' suggestion; accept -> waiting item; reply -> 'Dave replied — close?'", async () => {
      let calls = 0;
      const judge = async () => {
        calls++;
        return [{ who: "Dave", who_email: "dave@acme.test", what: "quote", confidence: 0.9, reason: "You asked Dave for the quote" }];
      };
      const r = await ingestAsks(matt, [sent, { ...sent, id: "s2", bodyText: "Thanks!" }], judge);
      expect(r).toMatchObject({ created: 1, done: ["s1", "s2"] });
      expect(calls).toBe(1); // "Thanks!" never reached the AI
      expect(await prisma.item.count()).toBe(0); // suggestion only
      await ingestAsks(matt, [sent], judge); // idempotent
      expect(calls).toBe(1);

      const [s] = await pendingSuggestions(matt.id);
      expect(s).toMatchObject({ kind: "waiting", person: "Dave", personEmail: "dave@acme.test", title: "Quote" });
      const { itemId } = await acceptSuggestion(matt, s.id);
      const item = await prisma.item.findUniqueOrThrow({ where: { id: itemId! } });
      expect(item).toMatchObject({ kind: "waiting", person: "Dave", sourceThreadId: "th1", status: "inbox" });
      expect(item.nudgeAfter!.getTime()).toBeGreaterThan(item.waitingSince!.getTime());

      // Waiting threads aren't tracked for "Looks done?" (that's for Matt's own replies).
      expect((await openEmailThreads(matt)).threadIds).not.toContain("th1");

      // Someone else in the thread: nothing. Dave's reply: a close suggestion, never auto-closed.
      const extract = async () => [];
      await ingestEmails(matt, [{ id: "in1", threadId: "th1", from: "Sonia <sonia@x.test>", subject: "Re: Deck", date: new Date().toISOString(), bodyText: "+1" }], extract);
      expect((await pendingSuggestions(matt.id)).filter((x) => x.type === "close_item")).toHaveLength(0);
      await ingestEmails(matt, [{ id: "in2", threadId: "th1", from: "Dave Smith <dave@acme.test>", subject: "Re: Deck", date: new Date().toISOString(), bodyText: "Quote attached" }], extract);
      const [close] = (await pendingSuggestions(matt.id)).filter((x) => x.type === "close_item");
      expect(close).toMatchObject({ itemId, kind: "waiting", reason: "Dave replied — close?" });
      expect((await prisma.item.findUniqueOrThrow({ where: { id: itemId! } })).status).toBe("inbox");
      await acceptSuggestion(matt, close.id);
      expect((await prisma.item.findUniqueOrThrow({ where: { id: itemId! } })).status).toBe("done");
    });

    it("manual 'waiting on Dave for the quote' works for anyone (Naomi too)", async () => {
      await capture(naomi.id, "waiting on Dave for the quote", [{ title: "Quote", kind: "waiting", person: "Dave", confidence: 0.9 }]);
      const [w] = await prisma.item.findMany();
      expect(w).toMatchObject({ kind: "waiting", person: "Dave", ownerId: naomi.id, visibility: "private" });
      expect(w.nudgeAfter).not.toBeNull();
    });
  });

  describe("places", () => {
    it("'Set this place?' items link when the place is saved; the phone gets geofences with items; firing reports no coordinates", async () => {
      await capture(matt.id, "dog food next time I'm at Costco", [{ title: "Dog food", kind: "todo", place_phrase: "next time I'm at Costco", confidence: 0.9 }]);
      const [it0] = await prisma.item.findMany();
      expect(it0).toMatchObject({ placeId: null, placeName: "Costco", placeTrigger: "arrive" });
      const costco = await savePlace(matt, { name: "Costco", lat: 49.2, lng: -123.1 });
      expect(await prisma.item.findUniqueOrThrow({ where: { id: it0.id } })).toMatchObject({ placeId: costco.id });

      await savePlace(matt, { name: "Home", lat: 49.3, lng: -123.2 });
      await capture(matt.id, "water the plants when I get home", [{ title: "Water the plants", kind: "todo", place_phrase: "when I get home", confidence: 0.9 }]);
      const fences = await geofencesFor(matt.id);
      expect(fences.map((f) => [f.name, f.items.map((i) => i.title)])).toEqual([
        ["Costco", ["Dog food"]],
        ["Home", ["Water the plants"]],
      ]);
      expect(await geofencesFor(naomi.id)).toEqual([]);

      const { token } = await createDevice(matt, "Pixel");
      const viaApi = await (await placesGET(req("/api/android/places", token))).json();
      expect(viaApi.places).toHaveLength(2);
      const fired = await firedPOST(req("/api/android/places/fired", token, { placeId: costco.id, at: new Date().toISOString(), itemIds: [it0.id] }));
      expect(fired.status).toBe(200);
      expect((await prisma.place.findUniqueOrThrow({ where: { id: costco.id } })).lastTriggeredAt).not.toBeNull();
      // Naomi's device can't report Matt's place.
      const nd = await createDevice(naomi, "phone");
      expect((await firedPOST(req("/api/android/places/fired", nd.token, { placeId: costco.id, at: new Date().toISOString() }))).status).toBe(404);
      await expect(placeFired(naomi.id, costco.id, new Date(), [])).rejects.toMatchObject({ status: 404 });

      // Done from the place notification (device token).
      expect((await donePOST(req(`/api/items/${it0.id}/done`, token, {}), { params: Promise.resolve({ id: it0.id }) })).status).toBe(200);
      expect((await prisma.item.findUniqueOrThrow({ where: { id: it0.id } })).status).toBe("done");
    });
  });

  describe("build queue", () => {
    it("owner only; split, reorder and push one run with a mocked GitHub", async () => {
      const project = await prisma.project.create({ data: { ownerId: matt.id, name: "Surf", area: "work" } });
      await expect(build.ownProject(naomi, project.id)).rejects.toMatchObject({ status: 404 });
      await expect(build.splitInto(naomi, project.id, "x", async () => [])).rejects.toMatchObject({ status: 404 });
      await expect(build.setRepo(matt, project.id, "not a repo", null)).rejects.toMatchObject({ status: 400 });
      await build.setRepo(matt, project.id, "https://github.com/mvanhalteren23/surf-game", null);

      await build.splitInto(matt, project.id, "dark mode, theme tokens, fix typo", async () => [
        { title: "Dark mode", prompt: "Add a toggle", depends_on: [1], order: 0 },
        { title: "Theme tokens", prompt: "CSS variables", order: 1 },
        { title: "Fix typo", prompt: "Home page", order: 2 },
      ]);
      const q = await build.queueFor(project.id);
      expect(q.map((p) => p.title)).toEqual(["Theme tokens", "Dark mode", "Fix typo"]);
      expect(q[1].dependsOn).toEqual([q[0].id]);
      await build.reorder(matt, project.id, [q[2].id, q[0].id, q[1].id]);

      const calls: { url: string; body: unknown }[] = [];
      const f = async (u: string, init?: RequestInit) => {
        calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (u.endsWith("/repos/mvanhalteren23/surf-game")) return new Response(JSON.stringify({ default_branch: "main" }));
        return new Response(null, { status: 204 });
      };
      const saved = process.env.GITHUB_BUILD_TOKEN;
      delete process.env.GITHUB_BUILD_TOKEN;
      await expect(build.push(matt, project.id, [q[0].id], f)).rejects.toMatchObject({ status: 503 });
      process.env.GITHUB_BUILD_TOKEN = "github_pat_test";
      try {
        const run = await build.push(matt, project.id, [q[1].id, q[0].id], f);
        const d = calls.find((c) => c.url.endsWith("/dispatches"))!;
        const body = d.body as { ref: string; inputs: { prompt: string; run_id: string } };
        expect(body.ref).toBe("main");
        expect(body.inputs.run_id).toBe(run.id);
        // Queue order, not tick order.
        expect(body.inputs.prompt.indexOf("Theme tokens")).toBeLessThan(body.inputs.prompt.indexOf("Dark mode"));
        expect(JSON.stringify(calls)).not.toContain("github_pat_test");
        expect(await prisma.buildRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "queued", repo: "mvanhalteren23/surf-game", branch: "main" });

        // Opening the screen refreshes status from GitHub.
        const g = async (u: string) => {
          if (u.includes("/runs?")) return new Response(JSON.stringify({ workflow_runs: [{ id: 99, display_title: `Memento build ${run.id}`, status: "completed", conclusion: "success", html_url: "https://github.com/x/y/actions/runs/99" }] }));
          return new Response(JSON.stringify([{ html_url: "https://github.com/mvanhalteren23/surf-game/pull/5" }]));
        };
        await build.refreshRuns(matt, project.id, g);
        expect(await prisma.buildRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "pr_ready", ghRunId: "99", prUrl: "https://github.com/mvanhalteren23/surf-game/pull/5" });
        await expect(build.refreshRuns(naomi, project.id, g)).rejects.toMatchObject({ status: 404 });
      } finally {
        if (saved === undefined) delete process.env.GITHUB_BUILD_TOKEN;
        else process.env.GITHUB_BUILD_TOKEN = saved;
      }
    });
  });
});
