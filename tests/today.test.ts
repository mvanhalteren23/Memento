import { describe, expect, it } from "vitest";
import { applyAiOrder, Candidate, selectToday } from "@/lib/today/select";
import { rolloverIds } from "@/lib/today/rollover";
import { keyToDbDate, startOfDay, zonedToUtc } from "@/lib/time";

const MATT = "m";
const NAOMI = "n";
const TODAY = "2026-12-04";
let n = 0;
const c = (o: Partial<Candidate>): Candidate => ({
  id: `i${++n}`,
  title: "t",
  kind: "todo",
  status: "inbox",
  ownerId: MATT,
  assigneeId: null,
  visibility: "private",
  person: null,
  dueAt: null,
  remindAt: null,
  todayDate: null,
  createdAt: new Date(Date.UTC(2026, 11, 1) + n * 1000),
  ...o,
});

describe("selectToday", () => {
  it("ranks reminders, due today, carried over, Naomi's, follow-ups, then at most 2 inbox", () => {
    const items = [
      c({ id: "inbox1" }),
      c({ id: "inbox2" }),
      c({ id: "inbox3" }),
      c({ id: "follow", kind: "followup", person: "Sonia" }),
      c({ id: "fromNaomi", ownerId: NAOMI, assigneeId: MATT, ownerName: "Naomi" }),
      c({ id: "carried", todayDate: keyToDbDate("2026-12-03") }),
      c({ id: "due", dueAt: startOfDay(TODAY) }),
      c({ id: "remind", remindAt: zonedToUtc(2026, 12, 4, 10) }),
    ];
    const picks = selectToday(items, { userId: MATT, todayKey: TODAY, size: 10 });
    expect(picks.map((p) => p.id)).toEqual(["remind", "due", "carried", "fromNaomi", "follow", "inbox3", "inbox2"]);
    expect(picks.find((p) => p.id === "fromNaomi")!.reason).toBe("Naomi sent this");
    expect(picks[0].reason).toMatch(/^Reminder at 10:00/);
  });

  it("respects the draft size", () => {
    const items = Array.from({ length: 12 }, () => c({ kind: "followup", person: "x" }));
    expect(selectToday(items, { userId: MATT, todayKey: TODAY, size: 5 })).toHaveLength(5);
  });

  it("never picks ideas, notes, done items, or other people's private items", () => {
    const items = [
      c({ kind: "idea" }),
      c({ kind: "note" }),
      c({ status: "done" }),
      c({ ownerId: NAOMI }),
      c({ ownerId: NAOMI, assigneeId: NAOMI, visibility: "shared_home", dueAt: startOfDay(TODAY) }),
    ];
    expect(selectToday(items, { userId: MATT, todayKey: TODAY, size: 5 })).toEqual([]);
  });

  it("includes unassigned shared Home items only when due today", () => {
    const items = [
      c({ id: "homeDue", ownerId: NAOMI, visibility: "shared_home", dueAt: startOfDay(TODAY) }),
      c({ id: "homeLater", ownerId: NAOMI, visibility: "shared_home", dueAt: startOfDay("2026-12-09") }),
    ];
    expect(selectToday(items, { userId: MATT, todayKey: TODAY, size: 5 }).map((p) => p.id)).toEqual(["homeDue"]);
  });
});

describe("applyAiOrder", () => {
  const picks = [
    { id: "a", reason: "Reminder at 10:00 a.m.", score: 100 },
    { id: "b", reason: "x", score: 50 },
  ];
  const pool = [...picks, { id: "c", reason: "From your inbox", score: 10 }];
  it("ignores unknown ids and keeps timed reminders", () => {
    const out = applyAiOrder(picks, pool, [{ id: "zzz" }, { id: "c", reason: "Quick win" }, { id: "b" }], 2);
    expect(out.map((p) => p.id)).toEqual(["c", "b", "a"]);
    expect(out[0].reason).toBe("Quick win");
  });
  it("falls back when the AI returns nothing", () => {
    expect(applyAiOrder(picks, pool, null, 5)).toBe(picks);
  });
});

describe("rolloverIds", () => {
  it("returns only unfinished Today items from earlier days", () => {
    const items = [
      { id: "old", status: "today", todayDate: keyToDbDate("2026-12-03") },
      { id: "current", status: "today", todayDate: keyToDbDate(TODAY) },
      { id: "doneOld", status: "done", todayDate: keyToDbDate("2026-12-03") },
      { id: "noDate", status: "today", todayDate: null },
      { id: "inbox", status: "inbox", todayDate: null },
    ];
    expect(rolloverIds(items, TODAY)).toEqual(["old", "noDate"]);
  });
});
