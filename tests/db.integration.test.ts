/**
 * Runs against a real Postgres when TEST_DATABASE_URL is set (CI starts one; see .github/workflows/ci.yml).
 * Skipped otherwise. Uses the real Prisma code paths: repo, visibleTo, full-text search, Today draft, rollover.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
delete process.env.ANTHROPIC_API_KEY; // never call the real API from tests
delete process.env.QSTASH_TOKEN;

describe.skipIf(!url)("database integration", async () => {
  const { prisma } = await import("@/lib/db");
  const { prismaCaptureRepo } = await import("@/lib/capture-repo");
  const { saveCapture, sortCapture } = await import("@/lib/capture");
  const { visibleTo } = await import("@/lib/visibility");
  const { listItems, loadVisible, markDone, updateItem } = await import("@/lib/items");
  const { searchEverything } = await import("@/lib/vault");
  const { draftToday, mineForToday } = await import("@/lib/today/draft");
  const { rolloverAll } = await import("@/lib/today/rollover-db");
  const { addDays, dateKey, keyToDbDate, zonedToUtc } = await import("@/lib/time");

  let matt: Awaited<ReturnType<typeof prisma.user.create>>;
  let naomi: Awaited<ReturnType<typeof prisma.user.create>>;
  let n = 0;
  const cid = () => `test-${Date.now()}-${++n}`;

  async function capture(userId: string, text: string, extra: Record<string, unknown> = {}) {
    const { capture } = await saveCapture(prismaCaptureRepo, { userId, clientId: cid(), rawText: text, source: "phone", ...extra });
    return capture;
  }

  beforeAll(async () => {
    await prisma.$connect();
  });
  beforeEach(async () => {
    await prisma.item.deleteMany();
    await prisma.capture.deleteMany();
    await prisma.draftRun.deleteMany();
    await prisma.project.deleteMany();
    await prisma.user.deleteMany();
    matt = await prisma.user.create({ data: { email: "matt@example.test", name: "Matt", role: "owner" } });
    naomi = await prisma.user.create({ data: { email: "naomi@example.test", name: "Naomi", role: "partner", todayDraftEnabled: false } });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("saves the capture and placeholder, and keeps them when AI sorting fails", async () => {
    const cap = await capture(matt.id, "remind me to call the dentist tomorrow at 10");
    const res = await sortCapture(prismaCaptureRepo, async () => {
      throw new Error("AI down");
    }, cap.id);
    expect(res.ok).toBe(false);
    const row = await prisma.capture.findUniqueOrThrow({ where: { id: cap.id }, include: { items: true } });
    expect(row.sortState).toBe("failed");
    expect(row.items).toHaveLength(1);
    expect(row.items[0].needsCheck).toBe(true);
    expect(row.items[0].remindAt).not.toBeNull();
  });

  it("splits a capture into several items and updates the placeholder in place", async () => {
    const cap = await capture(matt.id, "send Dave the quote friday, buy dog food, idea: ramps");
    const placeholder = await prisma.item.findFirstOrThrow({ where: { captureId: cap.id } });
    const res = await sortCapture(prismaCaptureRepo, async () => [
      { title: "Send Dave the quote", kind: "followup", person: "Dave", when_phrase: "friday", confidence: 0.9 },
      { title: "Buy dog food", kind: "todo", area: "home", confidence: 0.9 },
      { title: "Ramps for the kart game", kind: "idea", confidence: 0.9 },
    ], cap.id);
    expect(res.ok).toBe(true);
    expect(res.itemIds[0]).toBe(placeholder.id);
    const items = await prisma.item.findMany({ where: { captureId: cap.id }, orderBy: { createdAt: "asc" } });
    expect(items.map((i) => i.kind)).toEqual(["followup", "todo", "idea"]);
    expect(items[0].dueAt).not.toBeNull();
  });

  it("stores duplicate submissions once (same clientId, and a racing pair)", async () => {
    const input = { userId: matt.id, clientId: "dup-1", rawText: "buy milk", source: "phone" as const };
    const [a, b] = await Promise.all([saveCapture(prismaCaptureRepo, input), saveCapture(prismaCaptureRepo, input)]);
    expect(a.capture.id).toBe(b.capture.id);
    await saveCapture(prismaCaptureRepo, input);
    expect(await prisma.capture.count()).toBe(1);
    expect(await prisma.item.count()).toBe(1);
  });

  it("neither user can read the other's private items", async () => {
    await capture(matt.id, "matt private");
    await capture(naomi.id, "naomi private");
    await capture(naomi.id, "naomi for matt", { forUserId: matt.id });
    await capture(naomi.id, "milk for the house", { shared: true });

    const titles = async (uid: string) => (await prisma.item.findMany({ where: visibleTo(uid) })).map((i) => i.body).sort();
    expect(await titles(matt.id)).toEqual(["matt private", "milk for the house", "naomi for matt"]);
    expect(await titles(naomi.id)).toEqual(["milk for the house", "naomi for matt", "naomi private"]);

    const naomiPrivate = await prisma.item.findFirstOrThrow({ where: { body: "naomi private" } });
    await expect(loadVisible(matt.id, naomiPrivate.id)).rejects.toMatchObject({ status: 404 });
    await expect(updateItem(matt, naomiPrivate.id, { title: "hacked" })).rejects.toMatchObject({ status: 404 });
    await expect(markDone(matt, naomiPrivate.id)).rejects.toMatchObject({ status: 404 });
    expect((await listItems(matt.id, {})).some((i) => i.id === naomiPrivate.id)).toBe(false);
  });

  it("'For Matt' items land in Matt's inbox tagged from Naomi; shared items show who finished them", async () => {
    await capture(naomi.id, "pick up the dry cleaning", { forUserId: matt.id });
    const inbox = await listItems(matt.id, { status: "inbox", OR: [{ visibility: "private" }, { assigneeId: matt.id }] });
    expect(inbox).toHaveLength(1);
    expect(inbox[0].owner.name).toBe("Naomi");

    await capture(naomi.id, "buy eggs", { shared: true });
    const eggs = await prisma.item.findFirstOrThrow({ where: { body: "buy eggs" } });
    expect(eggs).toMatchObject({ visibility: "shared_home", area: "home" });
    await markDone(matt, eggs.id); // push is a no-op without VAPID keys
    const done = await prisma.item.findUniqueOrThrow({ where: { id: eggs.id }, include: { doneBy: true, owner: true } });
    expect(done.doneBy?.name).toBe("Matt");
    expect(done.owner.name).toBe("Naomi");
  });

  it("vault search uses full-text search and never returns another user's private ideas", async () => {
    for (const [uid, text] of [
      [matt.id, "idea: ramps and jumps for the kart game"],
      [matt.id, "idea: chicken coop with solar door"],
      [naomi.id, "idea: kart racing birthday party"],
    ] as const) {
      const cap = await capture(uid, text);
      await prisma.item.updateMany({ where: { captureId: cap.id }, data: { kind: "idea" } });
    }
    const hits = await searchEverything(matt.id, "kart");
    expect(hits.map((h) => h.body)).toEqual(["idea: ramps and jumps for the kart game"]);
    expect((await searchEverything(naomi.id, "kart")).map((h) => h.body)).toEqual(["idea: kart racing birthday party"]);
  });

  it("drafts Today, then rolls unfinished items back the next day", async () => {
    const today = dateKey(new Date());
    const due = await capture(matt.id, "renew passport");
    await prisma.item.updateMany({ where: { captureId: due.id }, data: { dueAt: zonedToUtc(...(today.split("-").map(Number) as [number, number, number]), 0, 0) } });
    for (let i = 0; i < 6; i++) await capture(matt.id, `inbox thing ${i}`);
    const ids = await draftToday(matt, today, { useAi: false });
    expect(ids.length).toBe(3); // due item + 2 inbox picks
    const onToday = await prisma.item.findMany({ where: { AND: [mineForToday(matt.id), { status: "today" }] }, orderBy: { focusOrder: "asc" } });
    expect(onToday[0].body).toBe("renew passport");
    expect(onToday[0].todayReason).toBe("You said today");

    const tomorrow = addDays(today, 1);
    expect(await rolloverAll(tomorrow)).toBe(3);
    const after = await prisma.item.findMany({ where: { id: { in: ids } } });
    expect(after.every((i) => i.status === "inbox" && i.todayDate?.getTime() === keyToDbDate(today).getTime())).toBe(true);
  });
});
