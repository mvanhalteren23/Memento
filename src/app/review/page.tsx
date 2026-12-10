import { prisma } from "@/lib/db";
import { itemInclude } from "@/lib/items";
import { requireUser } from "@/lib/session";
import { inboxForReview, mineForToday } from "@/lib/today/draft";
import { pendingSuggestions } from "@/lib/suggest/decide";
import { ReviewClient } from "./review-client";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const user = await requireUser();
  const [today, inbox, suggestions] = await Promise.all([
    prisma.item.findMany({ where: { AND: [mineForToday(user.id), { status: "today" }] }, include: itemInclude, orderBy: { focusOrder: "asc" } }),
    inboxForReview(user.id),
    user.role === "owner" ? pendingSuggestions(user.id) : Promise.resolve([]),
  ]);
  // "Looks done?" cards count towards the morning review too.
  const looksDone = suggestions.filter((s) => s.type === "close_item").length;
  return <ReviewClient today={today} inbox={inbox} meId={user.id} suggestions={suggestions.length} looksDone={looksDone} />;
}
