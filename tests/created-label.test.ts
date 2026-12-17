import { describe, expect, it } from "vitest";
import { createdLabel } from "../src/components/format";

// Noon on 2026-12-17 in Vancouver (UTC-7).
const now = new Date("2026-12-17T19:00:00Z");

describe("createdLabel", () => {
  it("shows the time for items added today", () => {
    expect(createdLabel("2026-12-17T16:14:00Z", now)).toMatch(/^Today 9:14/);
  });
  it("says Yesterday for the previous Vancouver day, even late in the evening", () => {
    expect(createdLabel("2026-12-17T06:30:00Z", now)).toBe("Yesterday"); // Dec 16, 11:30 p.m. in Vancouver
  });
  it("shows month and day earlier this year", () => {
    expect(createdLabel("2026-12-10T18:00:00Z", now)).toBe("Dec 10");
  });
  it("adds the year for older items", () => {
    expect(createdLabel("2025-11-03T18:00:00Z", now)).toBe("Nov 3, 2025");
  });
});
