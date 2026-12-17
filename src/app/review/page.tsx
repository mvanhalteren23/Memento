import { prisma } from "@/lib/db";
import { itemInclude } from "@/lib/items";
import { requireUser } from "@/lib/session";
import { inboxForReview, mineForToday } from "@/lib/today/draft";
import { pendingSuggestions } from "@/lib/suggest/decide";
import { stillWaitingLine } from "@/lib/waiting";
import { ReviewClient } from "./review-client";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const user = await requireUser();
  const now = new Date();
  const [today, inbox, suggestions, overdue] = await Promise.all([
    prisma.item.findMany({ where: { AND: [mineForToday(user.id), { status: "today" }] }, include: itemInclude, orderBy: { focusOrder: "asc" } }),
    inboxForReview(user.id),
    user.role === "owner" ? pendingSuggestions(user.id) : Promise.resolve([]),
    // Overdue waiting-on items, each shown in one morning review only (nudgedAt is set on save).
    prisma.item.findMany({
      where: { kind: "waiting", status: { in: ["inbox", "today"] }, nudgedAt: null, nudgeAfter: { lte: now }, OR: [{ ownerId: user.id }, { assigneeId: user.id }] },
      orderBy: { nudgeAfter: "asc" },
      take: 10,
    }),
  ]);
  const stillWaiting = overdue.map((i) => ({ id: i.id, line: stillWaitingLine(i, now) }));
  // "Looks done?" cards count towards the morning review too.
  const looksDone = suggestions.filter((s) => s.type === "close_item").length;
  return <ReviewClient today={today} inbox={inbox} meId={user.id} suggestions={suggestions.length} looksDone={looksDone} stillWaiting={stillWaiting} />;
}
