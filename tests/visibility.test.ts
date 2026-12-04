import { describe, expect, it } from "vitest";
import { canSee, visibleTo, VisibilityFields } from "@/lib/visibility";

const MATT = "u_matt";
const NAOMI = "u_naomi";

type Row = VisibilityFields & { id: string };
const rows: Row[] = [
  { id: "matt-private", ownerId: MATT, assigneeId: null, visibility: "private" },
  { id: "naomi-private", ownerId: NAOMI, assigneeId: null, visibility: "private" },
  { id: "naomi-for-matt", ownerId: NAOMI, assigneeId: MATT, visibility: "private" },
  { id: "matt-for-naomi", ownerId: MATT, assigneeId: NAOMI, visibility: "private" },
  { id: "home-unassigned", ownerId: NAOMI, assigneeId: null, visibility: "shared_home" },
  { id: "home-for-naomi", ownerId: MATT, assigneeId: NAOMI, visibility: "shared_home" },
];

/** Tiny evaluator for the Prisma where-shape visibleTo() returns, so we test the real query object. */
function matches(where: ReturnType<typeof visibleTo>, row: Row): boolean {
  return where.OR.some((clause) =>
    Object.entries(clause).every(([k, v]) => (row as Record<string, unknown>)[k] === v),
  );
}

const ids = (userId: string, f: (r: Row) => boolean) => rows.filter(f).map((r) => r.id).sort();

describe("visibleTo / canSee", () => {
  it("Matt never sees Naomi's private items", () => {
    const seen = ids(MATT, (r) => matches(visibleTo(MATT), r));
    expect(seen).not.toContain("naomi-private");
    expect(seen).toEqual(["home-for-naomi", "home-unassigned", "matt-for-naomi", "matt-private", "naomi-for-matt"]);
  });

  it("Naomi never sees Matt's private items", () => {
    const seen = ids(NAOMI, (r) => matches(visibleTo(NAOMI), r));
    expect(seen).not.toContain("matt-private");
    expect(seen).toEqual(["home-for-naomi", "home-unassigned", "matt-for-naomi", "naomi-for-matt", "naomi-private"]);
  });

  it("an unknown user sees only the shared Home list", () => {
    expect(ids("u_x", (r) => matches(visibleTo("u_x"), r))).toEqual(["home-for-naomi", "home-unassigned"]);
  });

  it("the where-clause and the predicate agree on every row and user", () => {
    for (const u of [MATT, NAOMI, "u_x"]) for (const r of rows) expect(matches(visibleTo(u), r)).toBe(canSee(r, u));
  });
});
