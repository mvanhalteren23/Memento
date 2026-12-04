import { prisma } from "@/lib/db";
import { scriptOwner } from "@/lib/google/owner";
import { route } from "@/lib/session";
import { outboxEntries, outboxWindow } from "@/lib/suggest/outbox";
import { mineForToday } from "@/lib/today/draft";

/**
 * Apps Script <- Matt's timed items for the "Memento" calendar. Stateless: the script
 * creates/updates events for open items and deletes events for tombstones or for items
 * no longer listed. Only items on Matt's own plate (never Naomi's).
 */
export const GET = route(async (req: Request) => {
  const user = await scriptOwner(req);
  const now = new Date();
  const { from, to } = outboxWindow(now);
  if (!user.calendarSyncEnabled) return Response.json({ paused: true, windowStart: from.toISOString(), windowEnd: to.toISOString(), items: [] });
  const items = await prisma.item.findMany({
    where: { AND: [mineForToday(user.id), { remindAt: { gte: from, lte: to } }] },
    select: { id: true, title: true, remindAt: true, updatedAt: true, status: true },
  });
  await prisma.user.update({ where: { id: user.id }, data: { outboxSyncedAt: now } });
  return Response.json({ paused: false, windowStart: from.toISOString(), windowEnd: to.toISOString(), items: outboxEntries(items, now) });
});
