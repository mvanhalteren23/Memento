/** Regressions from the Dec 24 review: lost captures, vanished reminders, undo, repeats, search, watch buttons. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.ALLOWED_EMAILS = "matt@example.test,naomi@example.test";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.QSTASH_TOKEN;

describe.skipIf(!url)("review fixes (database)", async () => {
  const { prisma } = await import("@/lib/db");
  const { prismaCaptureRepo } = await import("@/lib/capture-repo");
  const { saveCapture, sortCapture } = await import("@/lib/capture");
  const { markDone, updateItem, snooze } = await import("@/lib/items");
  const { rollRepeats } = await import("@/lib/daily");
  const { searchEverything } = await import("@/lib/vault");
  const { draftToday } = await import("@/lib/today/draft");
  const { dismissSuggestion, restoreSuggestion } = await import("@/lib/suggest/decide");
  const { addDays, at, dateKey, startOfDay } = await import("@/lib/time");

  let matt: Awaited<ReturnType<typeof prisma.user.create>>;
  let naomi: Awaited<ReturnType<typeof prisma.user.create>>;
  let n = 0;
  const today = dateKey(new Date());
  const make = async (data: Record<string, unknown> = {}) => {
    const ownerId = (data.ownerId as string) ?? matt.id;
    const cap = await prisma.capture.create({ data: { userId: ownerId, clientId: `m-${++n}`, rawText: "x", source: "phone", sortState: "sorted" } });
    return prisma.item.create({ data: { ownerId, captureId: cap.id, title: "Thing", kind: "todo", needsCheck: false, ...data } as never });
  };
  const get = (id: string) => prisma.item.findUniqueOrThrow({ where: { id } });

  beforeEach(async () => {
    await prisma.suggestion.deleteMany();
    await prisma.item.deleteMany();
    await prisma.capture.deleteMany();
    await prisma.draftRun.deleteMany();
    await prisma.user.deleteMany();
    matt = await prisma.user.create({ data: { email: "matt@example.test", name: "Matt", role: "owner" } });
    naomi = await prisma.user.create({ data: { email: "naomi@example.test", name: "Naomi", role: "partner" } });
  });
  afterAll(() => prisma.$disconnect());

  it("a timed capture still gets the AI's tidy title after its reminder is queued", async () => {
    const { capture } = await saveCapture(prismaCaptureRepo, { userId: matt.id, clientId: `r-${++n}`, rawText: "um remind me to call the dentist tomorrow at 10 thanks", source: "voice" });
    const ph = await prisma.item.findFirstOrThrow({ where: { captureId: capture.id } });
    // What queuing the reminder does: a later write to the same row.
    await new Promise((r) => setTimeout(r, 1100));
    await prisma.item.update({ where: { id: ph.id }, data: { reminderJobId: "msg_1" } });
    const res = await sortCapture(prismaCaptureRepo, async () => [{ title: "Call the dentist", kind: "todo", when_phrase: "tomorrow at 10", confidence: 0.95 }] as never, capture.id);
    expect(res.ok).toBe(true);
    expect((await prisma.item.findMany({ where: { captureId: capture.id, status: { not: "dropped" } } })).map((i) => i.title)).toEqual(["Call the dentist"]);
  });

  it("an item the user already edited is not overwritten by a late sort", async () => {
    const { capture } = await saveCapture(prismaCaptureRepo, { userId: matt.id, clientId: `r-${++n}`, rawText: "buy lumber", source: "phone" });
    const ph = await prisma.item.findFirstOrThrow({ where: { captureId: capture.id } });
    await updateItem(matt, ph.id, { title: "Buy cedar" });
    await sortCapture(prismaCaptureRepo, async () => [{ title: "Buy lumber", kind: "todo", confidence: 0.9 }] as never, capture.id);
    expect((await get(ph.id)).title).toBe("Buy cedar");
  });

  it("a reminder from an earlier day that wasn't done is picked for Today", async () => {
    for (let i = 0; i < 12; i++) await make({ title: `Filler ${i}` });
    const missed = await make({ title: "Call the bank", remindAt: at(addDays(today, -1), 15), reminderSentAt: new Date() });
    const later = await make({ title: "Next week", dueAt: startOfDay(addDays(today, 9)) });
    const ids = await draftToday(matt, today, { useAi: false });
    expect(ids).toContain(missed.id);
    expect(ids).not.toContain(later.id);
  });

  it("Done can be undone, back on top of Today", async () => {
    const a = await make({ status: "today", focusOrder: 3 });
    const b = await make({ status: "today", focusOrder: 4 });
    await markDone(matt, a.id);
    const back = await updateItem(matt, a.id, { status: "today" });
    expect(back.doneAt).toBeNull();
    expect(back.doneById).toBeNull();
    expect(back.focusOrder!).toBeLessThan((await get(b.id)).focusOrder!);
  });

  it("repeating: Done makes the next one, once; Undo takes it back", async () => {
    const i = await make({ title: "Bins out", repeat: "weekly", remindAt: at(today, 19) });
    await Promise.all([markDone(matt, i.id), markDone(matt, i.id)]);
    const open = () => prisma.item.findMany({ where: { title: "Bins out", status: "inbox" } });
    expect((await open()).map((x) => x.remindAt)).toEqual([at(addDays(today, 7), 19)]);
    await updateItem(matt, i.id, { status: "inbox" });
    expect((await open()).map((x) => x.id)).toEqual([i.id]);
    await markDone(matt, i.id);
    expect(await open()).toHaveLength(1);
  });

  it("repeating: turning it on without a date starts today; missed ones move, not multiply", async () => {
    const i = await make({ title: "Vitamins" });
    expect(dateKey((await updateItem(matt, i.id, { repeat: "daily" })).dueAt!)).toBe(today);
    await prisma.item.update({ where: { id: i.id }, data: { dueAt: startOfDay(addDays(today, -3)) } });
    expect(await rollRepeats()).toBe(1);
    expect(await rollRepeats()).toBe(0);
    expect(dateKey((await get(i.id)).dueAt!)).toBe(today);
    expect(await prisma.item.count()).toBe(1);
  });

  it("changing to an idea, or handing it over, takes it off Today; snooze moves it to the end", async () => {
    const a = await make({ status: "today", focusOrder: 1 });
    expect((await updateItem(matt, a.id, { kind: "idea" })).status).toBe("inbox");
    const b = await make({ status: "today", focusOrder: 1 });
    expect((await updateItem(matt, b.id, { assigneeId: naomi.id })).status).toBe("inbox");
    const c = await make({ status: "today", focusOrder: 1 });
    const d = await make({ status: "today", focusOrder: 2 });
    await snooze(matt, c.id, 15);
    expect((await get(c.id)).focusOrder!).toBeGreaterThan((await get(d.id)).focusOrder!);
  });

  it("search: to-dos and finished items by word, by meaning when no words match, never someone else's", async () => {
    const done = await make({ title: "Renew car insurance", status: "done", doneAt: new Date() });
    const idea = await make({ title: "Charge clinics a flat monthly rate", kind: "idea" });
    const hers = await make({ ownerId: naomi.id, title: "Insurance surprise gift" });
    expect((await searchEverything(matt.id, "insurance", null)).map((i) => i.id)).toEqual([done.id]);
    let offered: string[] = [];
    const hits = await searchEverything(matt.id, "receptionist pricing thought", async (_q, docs) => {
      offered = docs.map((d) => d.id);
      return [idea.id];
    });
    expect(hits.map((i) => i.id)).toEqual([idea.id]);
    expect(offered).not.toContain(hers.id);
    const down = await searchEverything(matt.id, "insurance", async () => {
      throw new Error("AI down");
    });
    expect(down.map((i) => i.id)).toEqual([done.id]);
  });

  it("watch: unknown source labels are kept, and Done / Snooze act on the item it was showing", async () => {
    const { createDevice } = await import("@/lib/devices");
    const { POST: act } = await import("@/app/api/android/focus/action/route");
    const { GET: focus } = await import("@/app/api/android/focus/route");
    const { token } = await createDevice(matt, "Watch");
    const { keyToDbDate } = await import("@/lib/time");
    const a = await make({ title: "First", status: "today", todayDate: keyToDbDate(today), focusOrder: 1 });
    const b = await make({ title: "Second", status: "today", todayDate: keyToDbDate(today), focusOrder: 2 });
    const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    expect(await (await focus(new Request("http://x/api/android/focus", { headers: h }))).json()).toMatchObject({ title: "First", count: 2 });
    const post = async (body: unknown) => (await act(new Request("http://x/api/android/focus/action", { method: "POST", headers: h, body: JSON.stringify(body) }))).json();
    expect(await post({ action: "snooze_15m" })).toMatchObject({ title: "Second", count: 2 });
    expect(await post({ action: "done", itemId: a.id })).toMatchObject({ title: "Second" }); // stale screen: nothing changes
    expect((await get(a.id)).status).toBe("today");
    expect(await post({ action: "done" })).toMatchObject({ title: "First", count: 1 });
    expect((await get(b.id)).status).toBe("done");
  });

  it("a dismissed suggestion can be brought back, but only by its owner", async () => {
    const s = await prisma.suggestion.create({ data: { userId: matt.id, source: "email", sourceRef: "m1", title: "Reply to Sam", kind: "todo", reason: "asked" } });
    await dismissSuggestion(matt, s.id);
    await expect(restoreSuggestion(naomi, s.id)).rejects.toThrow();
    await restoreSuggestion(matt, s.id);
    expect((await prisma.suggestion.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("pending");
  });
});
