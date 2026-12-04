import { prisma } from "./db";
import { cancelCall, scheduleCall } from "./qstash";

/** Reminders are queued in QStash only when due within this window; the daily job tops up the rest. */
export const QUEUE_WINDOW_MS = 48 * 3600e3;

/** (Re)queue an item's reminder after any change to remindAt or status. Idempotent. */
export async function syncReminder(itemId: string, now = new Date()): Promise<void> {
  const item = await prisma.item.findUnique({ where: { id: itemId } });
  if (!item) return;
  const wanted =
    item.remindAt &&
    !item.reminderSentAt &&
    (item.status === "inbox" || item.status === "today") &&
    item.remindAt.getTime() - now.getTime() < QUEUE_WINDOW_MS;

  if (item.reminderJobId) {
    await cancelCall(item.reminderJobId);
    await prisma.item.update({ where: { id: item.id }, data: { reminderJobId: null } });
  }
  if (!wanted) return;
  const jobId = await scheduleCall("/api/qstash/remind", { itemId: item.id, remindAt: item.remindAt!.toISOString() }, item.remindAt!);
  if (jobId) await prisma.item.update({ where: { id: item.id }, data: { reminderJobId: jobId } });
}

/** Daily top-up: queue every reminder that has come within the window and has no job yet. */
export async function queueUpcomingReminders(now = new Date()): Promise<number> {
  const items = await prisma.item.findMany({
    where: {
      remindAt: { gte: new Date(now.getTime() - 3600e3), lt: new Date(now.getTime() + QUEUE_WINDOW_MS) },
      reminderJobId: null,
      reminderSentAt: null,
      status: { in: ["inbox", "today"] },
    },
    select: { id: true },
  });
  for (const i of items) await syncReminder(i.id, now);
  return items.length;
}
