/**
 * Who can see an item. Every item query goes through visibleTo(); canSee() is the
 * same rule as a plain predicate so tests can prove the two agree.
 *
 * A user sees an item when they own it, it is assigned to them, or it is on the
 * shared Home list. Nothing else - in particular never another user's private items.
 */
export type VisibilityFields = {
  ownerId: string;
  assigneeId: string | null;
  visibility: "private" | "shared_home";
};

export function visibleTo(userId: string) {
  return {
    OR: [{ ownerId: userId }, { assigneeId: userId }, { visibility: "shared_home" as const }],
  };
}

export function canSee(item: VisibilityFields, userId: string): boolean {
  return item.ownerId === userId || item.assigneeId === userId || item.visibility === "shared_home";
}
