import { describe, expect, it } from "vitest";
import { firstDate, nextAfterDone, parseRepeat, rollForward, step } from "@/lib/repeat";
import { parseWhen } from "@/lib/dates";
import { at, dateKey, startOfDay } from "@/lib/time";

const now = at("2026-12-24", 10); // a Thursday
const day = (d: Date | null) => (d ? dateKey(d) : null);

describe("parseRepeat: only clear wording repeats", () => {
  it.each([
    ["take vitamins every morning", "daily"],
    ["water plants daily", "daily"],
    ["put the bins out every Tuesday", "weekly"],
    ["team report every Fri at 3", "weekly"],
    ["weekly review", "weekly"],
    ["stretch every weekday", "weekdays"],
    ["recycling every other Thursday", "biweekly"],
    ["payroll biweekly", "biweekly"],
    ["pay rent every month", "monthly"],
    ["renew insurance every year", "yearly"],
  ])("%s", (t, r) => expect(parseRepeat(t)).toBe(r));
  it.each(["call mom on Monday", "read everyday carry article", "email everyone on Friday", "book every room at the hotel", "check each other's work", "gym every other day", "text every Montreal client"])("not: %s", (t) =>
    expect(parseRepeat(t)).toBeNull(),
  );
});

describe("dates", () => {
  it("steps months without drifting off the 31st", () => {
    expect(step("2027-01-31", "monthly", 31)).toBe("2027-02-28");
    expect(step("2027-02-28", "monthly", 31)).toBe("2027-03-31");
    expect(step("2026-12-15", "monthly")).toBe("2027-01-15");
    expect(step("2028-02-29", "yearly", 29)).toBe("2029-02-28");
    expect(step("2026-12-25", "weekdays")).toBe("2026-12-28");
  });
  it("Done early, on time or late always lands after today, same clock time", () => {
    const r = nextAfterDone({ dueAt: null, remindAt: at("2026-12-24", 9, 30), repeat: "weekly" }, now);
    expect(r.remindAt).toEqual(at("2026-12-31", 9, 30));
    expect(nextAfterDone({ dueAt: null, remindAt: at("2026-12-01", 9), repeat: "weekly" }, now).remindAt).toEqual(at("2026-12-29", 9));
    expect(day(nextAfterDone({ dueAt: startOfDay("2026-12-28"), remindAt: null, repeat: "weekly" }, now).dueAt)).toBe("2027-01-04");
    expect(day(nextAfterDone({ dueAt: null, remindAt: null, repeat: "daily" }, now).dueAt)).toBe("2026-12-25");
  });
  it("missed: moves to the latest occurrence not in the future, or stays", () => {
    expect(rollForward({ dueAt: null, remindAt: at("2026-12-20", 8), repeat: "daily" }, now)?.remindAt).toEqual(at("2026-12-24", 8));
    expect(rollForward({ dueAt: startOfDay("2026-12-22"), remindAt: null, repeat: "weekly" }, now)).toBeNull();
    expect(day(rollForward({ dueAt: startOfDay("2026-12-08"), remindAt: null, repeat: "weekly" }, now)!.dueAt)).toBe("2026-12-22");
    expect(rollForward({ dueAt: startOfDay("2026-12-30"), remindAt: null, repeat: "weekly" }, now)).toBeNull();
  });
  it("weekday repeats never start on a weekend", () => {
    expect(day(firstDate({ dueAt: startOfDay("2026-12-26"), remindAt: null }, "weekdays", now).dueAt)).toBe("2026-12-28");
  });
});

describe("morning / night with a bare hour", () => {
  const afternoon = at("2026-12-24", 15);
  it.each([
    ["take my vitamins every morning at 8", at("2026-12-25", 8)],
    ["tomorrow morning at 6", at("2026-12-25", 6)],
    ["every night at 9", at("2026-12-24", 21)],
    ["at 8", at("2026-12-24", 20)],
  ])("%s", (t, d) => expect(parseWhen(t, afternoon).remindAt).toEqual(d));
});
