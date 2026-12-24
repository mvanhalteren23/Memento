import { describe, expect, it } from "vitest";
import { cleanTitle, normalizeSortItems, placeholderDraft } from "@/lib/sort";
import { zonedToUtc } from "@/lib/time";

const now = zonedToUtc(2026, 12, 3, 8, 15);
const ctx = { rawText: "x", now, projects: [{ id: "p1", name: "Memento" }] };

describe("normalizeSortItems", () => {
  it("dentist reminder becomes a follow-up with a 10:00 reminder", () => {
    const [it0] = normalizeSortItems(
      [{ title: "Remind me to call the dentist", kind: "todo", person: "dentist", when_phrase: "tomorrow at 10", confidence: 0.9 }],
      ctx,
    );
    expect(it0.kind).toBe("followup");
    expect(it0.person).toBe("dentist");
    expect(it0.title).toBe("Call the dentist");
    expect(it0.remindAt?.toISOString()).toBe(zonedToUtc(2026, 12, 4, 10).toISOString());
    expect(it0.needsCheck).toBe(false);
  });

  it("a rambling voice note splits into three items", () => {
    const rawText =
      "ok so um I need to send Dave the quote by Friday and also we're out of dog food and oh yeah idea for the kart game what if there were ramps";
    const out = normalizeSortItems(
      [
        { title: "Send Dave the quote", kind: "followup", person: "Dave", area: "work", when_phrase: "by Friday", confidence: 0.92 },
        { title: "Buy dog food", kind: "todo", area: "home", confidence: 0.95 },
        { title: "Kart game: ramps", kind: "idea", confidence: 0.85 },
      ],
      { ...ctx, rawText },
    );
    expect(out.map((i) => i.kind)).toEqual(["followup", "todo", "idea"]);
    expect(out[0].dueAt).not.toBeNull();
    expect(out[1].area).toBe("home");
  });

  it("low confidence and a follow-up with no person are flagged for a check", () => {
    const out = normalizeSortItems(
      [
        { title: "Something vague", kind: "todo", confidence: 0.3 },
        { title: "Call back", kind: "followup", confidence: 0.95 },
      ],
      ctx,
    );
    expect(out[0].needsCheck).toBe(true);
    expect(out[1]).toMatchObject({ kind: "todo", needsCheck: true });
  });

  it("matches projects by name and ignores unknown ones", () => {
    const out = normalizeSortItems(
      [
        { title: "Fix push", project: "memento", confidence: 0.9 },
        { title: "Other", project: "nope", confidence: 0.9 },
      ],
      ctx,
    );
    expect(out.map((i) => i.projectId)).toEqual(["p1", null]);
  });

  it("garbage output falls back to the placeholder", () => {
    const out = normalizeSortItems({ nope: true }, { ...ctx, rawText: "buy milk tomorrow" });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ title: "Buy milk tomorrow", needsCheck: true });
    expect(out[0].dueAt).not.toBeNull();
  });

  it("drops duplicate titles and caps the count", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ title: i < 2 ? "Same" : `T${i}`, confidence: 0.9 }));
    const out = normalizeSortItems(many, ctx);
    expect(out.filter((i) => i.title === "Same")).toHaveLength(1);
    // A few minutes of dictation can hold up to MAX_ITEMS (20) separate items.
    expect(out.length).toBeLessThanOrEqual(20);
  });

  it("drops a reminder the AI put in the past", () => {
    const [i] = normalizeSortItems([{ title: "x", when_date: "2026-12-01", when_time: "09:00", confidence: 0.9 }], ctx);
    expect(i.remindAt).toBeNull();
    expect(i.needsCheck).toBe(true);
  });
});

describe("placeholderDraft / cleanTitle", () => {
  it("parses the time deterministically before any AI runs", () => {
    const p = placeholderDraft("remind me to call the dentist tomorrow at 10", now);
    expect(p.remindAt?.toISOString()).toBe(zonedToUtc(2026, 12, 4, 10).toISOString());
    expect(p.needsCheck).toBe(true);
  });
  it("shortens long titles", () => {
    expect(cleanTitle("a ".repeat(100)).length).toBeLessThanOrEqual(80);
  });
});
