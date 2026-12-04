import { prisma } from "@/lib/db";
import { itemInclude } from "@/lib/items";
import { requireUser } from "@/lib/session";
import { inboxForReview, mineForToday } from "@/lib/today/draft";
import { ReviewClient } from "./review-client";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const user = await requireUser();
  const [today, inbox] = await Promise.all([
    prisma.item.findMany({ where: { AND: [mineForToday(user.id), { status: "today" }] }, include: itemInclude, orderBy: { focusOrder: "asc" } }),
    inboxForReview(user.id),
  ]);
  return <ReviewClient today={today} inbox={inbox} meId={user.id} />;
}
