/** Pure logic for shopping, places and waiting-on capture parsing. */
import { describe, expect, it } from "vitest";
import { parsePlace } from "@/lib/places";
import { groupByAisle, guessAisle, normalizeAisle, shoppingKey, shoppingTitle, splitStore, withQty } from "@/lib/shopping";
import { normalizeSortItems, placeholderDraft } from "@/lib/sort";
import { dateKey, zonedToUtc } from "@/lib/time";
import { daysSince, dueForNudge, fromMatchesPerson, nudgeAfterFrom, stillWaitingLine } from "@/lib/waiting";
import { routing } from "@/lib/capture-repo";

const now = zonedToUtc(2026, 12, 3, 8, 15); // Thursday
const places = [
  { id: "home", name: "Home", aliases: ["the house"] },
  { id: "costco", name: "Costco", aliases: [] },
  { id: "hw", name: "Hardware store", aliases: ["Home Depot", "the hardware store"] },
  { id: "work", name: "Work", aliases: ["office"] },
];
const ctx = { rawText: "x", now, projects: [], places };

describe("place parsing", () => {
  it("matches saved places and aliases", () => {
    expect(parsePlace("take the recycling out when I get home", places)).toMatchObject({ placeId: "home", trigger: "arrive" });
    expect(parsePlace("when I'm home check the mail", places)).toMatchObject({ placeId: "home" });
    expect(parsePlace("buy printer ink at Costco", places)).toMatchObject({ placeId: "costco", trigger: "arrive" });
    expect(parsePlace("next time I'm at the hardware store get screws", places)).toMatchObject({ placeId: "hw", placeName: "Hardware store" });
    expect(parsePlace("when I get to Home Depot grab a hose", places)).toMatchObject({ placeId: "hw" });
    expect(parsePlace("call Naomi when I leave work", places)).toMatchObject({ placeId: "work", trigger: "leave" });
    expect(parsePlace("when I leave the office tomorrow", places)).toMatchObject({ placeId: "work", trigger: "leave" });
  });
  it("unknown names from strong phrases ask 'Set this place?'; bare 'at X' never does", () => {
    expect(parsePlace("next time I'm at the pet store get treats", places)).toEqual(expect.objectContaining({ placeId: null, placeName: "Pet Store", trigger: "arrive" }));
    expect(parsePlace("call Dave at 5", places)).toBeNull();
    expect(parsePlace("meet at noon tomorrow", places)).toBeNull();
    expect(parsePlace("dinner at Sonia's", places)).toBeNull();
    expect(parsePlace("send the invoice", places)).toBeNull();
  });
  it("home works before a Home place is saved", () => {
    expect(parsePlace("when I get home water the plants", [])).toEqual(expect.objectContaining({ placeId: null, placeName: "Home" }));
  });
  it("time words are still parsed by dates.ts alongside a place", () => {
    const d = placeholderDraft("call the vet tomorrow at 10 when I get home", now, { places });
    expect(d.placeId).toBe("home");
    expect(d.remindAt?.toISOString()).toBe(zonedToUtc(2026, 12, 4, 10).toISOString());
  });
});

describe("shopping", () => {
  it("aisles, titles, stores and the duplicate key", () => {
    expect(guessAisle("Milk")).toBe("dairy_eggs");
    expect(guessAisle("Dog food")).toBe("household");
    expect(guessAisle("Paper towels")).toBe("household");
    expect(guessAisle("Bananas")).toBe("produce");
    expect(guessAisle("Thing")).toBe("other");
    expect(normalizeAisle("Dairy & eggs")).toBe("dairy_eggs");
    expect(normalizeAisle("nonsense")).toBeNull();
    expect(shoppingTitle("grab some milk")).toBe("Milk");
    expect(shoppingTitle("we're out of paper towels")).toBe("Paper towels");
    expect(splitStore("dog food at Costco")).toEqual({ item: "dog food", store: "Costco" });
    expect(splitStore("milk")).toEqual({ item: "milk", store: null });
    expect(shoppingKey("Milk")).toBe(shoppingKey("milk"));
    expect(shoppingKey("Bananas")).toBe(shoppingKey("banana"));
    expect(shoppingKey("Some eggs")).toBe(shoppingKey("eggs"));
    expect(withQty("Milk", 2)).toBe("Milk ×2");
  });
  it("AI-flagged shopping becomes a Home item with an aisle; chores stay chores", () => {
    const out = normalizeSortItems(
      [
        { title: "Grab milk", kind: "todo", shopping: true, aisle: "dairy_eggs", confidence: 0.9 },
        { title: "Buy dog food at Costco", kind: "todo", shopping: true, aisle: null, confidence: 0.9 },
        { title: "Call the plumber", kind: "followup", person: "plumber", confidence: 0.9 },
        { title: "Book the dentist", kind: "followup", shopping: true, person: "dentist", confidence: 0.9 },
      ],
      ctx,
    );
    expect(out[0]).toMatchObject({ title: "Milk", shopping: true, aisle: "dairy_eggs", area: "home" });
    expect(out[1]).toMatchObject({ title: "Dog food", shopping: true, aisle: "household", store: "Costco" });
    expect(out[2]).toMatchObject({ shopping: false, aisle: null });
    expect(out[3].shopping).toBe(false); // a follow-up is never shopping
  });
  it("routing: shopping always goes to the shared Home list, whoever captured it", () => {
    const [milk, chore] = normalizeSortItems(
      [
        { title: "Milk", kind: "todo", shopping: true, confidence: 0.9 },
        { title: "Fix the gate", kind: "todo", confidence: 0.9 },
      ],
      ctx,
    );
    // Naomi's texted "grab milk" lands as Matt's capture (private, from Naomi).
    expect(routing(milk, { userId: "matt", forUserId: null, shared: false })).toEqual({ ownerId: "matt", assigneeId: null, visibility: "shared_home", area: "home" });
    // "For Naomi" + shopping: still the shared list, not her private Inbox.
    expect(routing(milk, { userId: "matt", forUserId: "naomi", shared: false }).visibility).toBe("shared_home");
    expect(routing(milk, { userId: "matt", forUserId: "naomi", shared: false }).assigneeId).toBeNull();
    expect(routing(chore, { userId: "matt", forUserId: null, shared: false }).visibility).toBe("private");
  });
  it("shopping placeholder from the Shopping view", () => {
    const d = placeholderDraft("grab bananas at Costco", now, { shopping: true });
    expect(d).toMatchObject({ title: "Bananas", shopping: true, aisle: "produce", store: "Costco", area: "home", remindAt: null });
  });
  it("groups by aisle; ticked rows sink", () => {
    const g = groupByAisle([
      { aisle: "dairy_eggs", status: "done", title: "Eggs" },
      { aisle: "produce", status: "inbox", title: "Apples" },
      { aisle: "dairy_eggs", status: "inbox", title: "Milk" },
      { aisle: null, status: "inbox", title: "Thing" },
    ]);
    expect(g.map((x) => x.aisle)).toEqual(["produce", "dairy_eggs", "other"]);
    expect(g[1].items.map((i) => i.title)).toEqual(["Milk", "Eggs"]);
  });
});

describe("waiting on", () => {
  it("'waiting on Dave for the quote' sorts to waiting", () => {
    const [w] = normalizeSortItems([{ title: "Quote", kind: "waiting", person: "Dave", confidence: 0.9 }], ctx);
    expect(w).toMatchObject({ kind: "waiting", person: "Dave", title: "Quote", needsCheck: false });
    const [noOne] = normalizeSortItems([{ title: "Quote", kind: "waiting", confidence: 0.9 }], ctx);
    expect(noOne.kind).toBe("todo");
    expect(noOne.needsCheck).toBe(true);
  });
  it("nudges after 3 business days at 9:00, skipping the weekend", () => {
    expect(dateKey(nudgeAfterFrom(now))).toBe("2026-12-08"); // Thu -> Fri, Mon, Tue
    expect(nudgeAfterFrom(now).toISOString()).toBe(zonedToUtc(2026, 12, 8, 9).toISOString());
    expect(dateKey(nudgeAfterFrom(zonedToUtc(2026, 12, 7, 12)))).toBe("2026-12-10"); // Mon -> Thu
  });
  it("overdue once, then not again", () => {
    const base = { kind: "waiting", status: "inbox", nudgeAfter: zonedToUtc(2026, 12, 8, 9), nudgedAt: null as Date | null };
    expect(dueForNudge(base, zonedToUtc(2026, 12, 7, 12))).toBe(false);
    expect(dueForNudge(base, zonedToUtc(2026, 12, 8, 10))).toBe(true);
    expect(dueForNudge({ ...base, nudgedAt: new Date() }, zonedToUtc(2026, 12, 9, 10))).toBe(false);
    expect(daysSince(now, zonedToUtc(2026, 12, 7, 7))).toBe(4);
    expect(stillWaitingLine({ person: "Dave", title: "Quote", waitingSince: now, createdAt: now }, zonedToUtc(2026, 12, 7, 7))).toBe("Still waiting on Dave: Quote · 4 days");
  });
  it("matches a reply's sender by address, then by first name", () => {
    expect(fromMatchesPerson("Dave Smith <dave@acme.test>", "Dave", null)).toBe(true);
    expect(fromMatchesPerson("D. S. <ds@acme.test>", "Dave", "ds@acme.test")).toBe(true);
    expect(fromMatchesPerson("Davey Crockett <x@y.test>", "Dave", null)).toBe(false);
    expect(fromMatchesPerson("Sonia <sonia@x.test>", "Dave", "dave@acme.test")).toBe(false);
  });
});
