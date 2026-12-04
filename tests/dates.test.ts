import { describe, expect, it } from "vitest";
import { parseWhen, resolveLocal } from "@/lib/dates";
import { addDays, at, dateKey, startOfDay, zonedToUtc, formatTime, __forceStaleTzData, tzOffsetMs } from "@/lib/time";

// Helper: a Vancouver wall-clock instant.
const van = (y: number, mo: number, d: number, h = 0, mi = 0) => zonedToUtc(y, mo, d, h, mi);
const iso = (d?: Date) => d?.toISOString();

describe("zone conversion", () => {
  // B.C. last changed clocks on 2026-03-08 and has stayed on UTC-7 since (tzdata 2026b).
  it("uses UTC-8 for winter 2025 and UTC-7 from March 2026 on, including winter", () => {
    expect(iso(van(2025, 12, 4, 10))).toBe("2025-12-04T18:00:00.000Z");
    expect(iso(van(2026, 7, 4, 10))).toBe("2026-07-04T17:00:00.000Z");
    expect(iso(van(2026, 12, 4, 10))).toBe("2026-12-04T17:00:00.000Z");
  });
  it("moves a time in the spring-forward gap forward an hour", () => {
    // 2026-03-08 02:30 never happened in Vancouver; it becomes 03:30 PDT.
    expect(iso(van(2026, 3, 8, 2, 30))).toBe("2026-03-08T10:30:00.000Z");
  });
  it("picks the first 01:30 on the last fall-back night", () => {
    // 2025-11-02 01:30 happened twice; the first was PDT (UTC-7).
    expect(iso(van(2025, 11, 2, 1, 30))).toBe("2025-11-02T08:30:00.000Z");
  });
  it("day keys follow Vancouver, not UTC", () => {
    // 23:30 Pacific on Dec 4 is already Dec 5 in UTC.
    expect(dateKey(van(2026, 12, 4, 23, 30))).toBe("2026-12-04");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("still uses UTC-7 after March 2026 when the runtime's tz data is stale", () => {
    __forceStaleTzData(true);
    try {
      expect(tzOffsetMs(new Date("2026-12-15T20:00:00Z"))).toBe(-7 * 3600e3);
      expect(iso(van(2026, 12, 4, 10))).toBe("2026-12-04T17:00:00.000Z");
      expect(iso(van(2025, 12, 4, 10))).toBe("2025-12-04T18:00:00.000Z");
    } finally {
      __forceStaleTzData(undefined);
    }
  });
});

describe("parseWhen", () => {
  const thuMorning = van(2026, 12, 3, 8, 15); // Thursday 08:15 PST

  it("tomorrow at 10 -> 10:00 Pacific tomorrow", () => {
    const w = parseWhen("remind me to call the dentist tomorrow at 10", thuMorning);
    expect(iso(w.remindAt)).toBe(iso(van(2026, 12, 4, 10)));
    expect(formatTime(w.remindAt!)).toMatch(/^10:00/);
  });

  it("a day with no time becomes dueAt", () => {
    const w = parseWhen("send Dave the quote Friday", thuMorning);
    expect(w.remindAt).toBeUndefined();
    expect(iso(w.dueAt)).toBe(iso(startOfDay("2026-12-04")));
  });

  it("Friday morning -> 9:00 Friday", () => {
    expect(iso(parseWhen("Friday morning dentist", thuMorning).remindAt)).toBe(iso(van(2026, 12, 4, 9)));
  });

  it("weekday named on the same weekday means next week", () => {
    expect(iso(parseWhen("thursday", thuMorning).dueAt)).toBe(iso(startOfDay("2026-12-10")));
  });

  it("in 2 hours", () => {
    expect(parseWhen("call back in 2 hours", thuMorning).remindAt!.getTime() - thuMorning.getTime()).toBe(2 * 3600e3);
  });

  it("in 2 hours across the fall-back change is 2 real hours", () => {
    const n = van(2025, 11, 2, 0, 30);
    expect(parseWhen("in 2 hours", n).remindAt!.getTime() - n.getTime()).toBe(2 * 3600e3);
  });

  it("tonight defaults to 8pm, tonight at 9 means 21:00", () => {
    expect(iso(parseWhen("take out bins tonight", thuMorning).remindAt)).toBe(iso(van(2026, 12, 3, 20)));
    expect(iso(parseWhen("tonight at 9 call mom", thuMorning).remindAt)).toBe(iso(van(2026, 12, 3, 21)));
  });

  it("midnight is the end of the day it refers to", () => {
    expect(iso(parseWhen("submit form by midnight", thuMorning).remindAt)).toBe(iso(van(2026, 12, 4, 0)));
    expect(iso(parseWhen("tomorrow at midnight", thuMorning).remindAt)).toBe(iso(van(2026, 12, 5, 0)));
  });

  it("said just after midnight, tomorrow means the next calendar day", () => {
    const lateNight = van(2026, 12, 4, 0, 20); // Fri 00:20
    expect(iso(parseWhen("tomorrow at 10", lateNight).remindAt)).toBe(iso(van(2026, 12, 5, 10)));
  });

  it("a bare time already past today rolls forward", () => {
    const afternoon = van(2026, 12, 3, 15, 0);
    // "at 10" at 3pm -> 10pm tonight
    expect(iso(parseWhen("at 10", afternoon).remindAt)).toBe(iso(van(2026, 12, 3, 22)));
    // "at 9am" at 3pm -> tomorrow 9am
    expect(iso(parseWhen("at 9am", afternoon).remindAt)).toBe(iso(van(2026, 12, 4, 9)));
  });

  it("bare 3 means 3pm", () => {
    expect(iso(parseWhen("call Sonia at 3", thuMorning).remindAt)).toBe(iso(van(2026, 12, 3, 15)));
  });

  it("tomorrow at 10 across spring forward stays 10:00 local", () => {
    const sat = van(2026, 3, 7, 12); // the day before the 2026 change
    expect(iso(parseWhen("tomorrow at 10", sat).remindAt)).toBe("2026-03-08T17:00:00.000Z"); // UTC-7
  });

  it("tomorrow at 10 across fall back stays 10:00 local", () => {
    const sat = van(2025, 11, 1, 12);
    expect(iso(parseWhen("tomorrow at 10", sat).remindAt)).toBe("2025-11-02T18:00:00.000Z"); // UTC-8
  });

  it("tonight said on a clock-change day", () => {
    const sun = van(2026, 3, 8, 1, 30); // 01:30 PST, just before the 2026 change
    expect(iso(parseWhen("tonight", sun).remindAt)).toBe(iso(van(2026, 3, 8, 20)));
  });

  it("returns nothing when there is no time", () => {
    expect(parseWhen("idea: a kart game with ramps", thuMorning)).toEqual({});
    expect(parseWhen("buy 2 bags of dog food", thuMorning)).toEqual({});
  });
});

describe("resolveLocal", () => {
  it("date + time -> remindAt; date only -> dueAt", () => {
    expect(iso(resolveLocal("2026-12-04", "10:00").remindAt)).toBe(iso(at("2026-12-04", 10)));
    expect(iso(resolveLocal("2026-12-04", null).dueAt)).toBe(iso(startOfDay("2026-12-04")));
    expect(resolveLocal("garbage", "10:00")).toEqual({});
  });
});
