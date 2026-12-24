import { prisma } from "@/lib/db";
import { pushToUser } from "@/lib/push";
import { verifyQstash } from "@/lib/qstash";
import { dateKey, formatTime, keyToDbDate } from "@/lib/time";
import { mineForToday } from "@/lib/today/draft";

/** QStash calls this at an item's remindAt. Signed; ignores stale or duplicate deliveries. */
export async function POST(req: Request) {
  const body = await verifyQstash(req);
  if (!body) return new Response("bad signature", { status: 401 });
  const item = await prisma.item.findUnique({ where: { id: String(body.itemId) }, include: { owner: true } });
  if (!item || !item.remindAt) return Response.json({ skipped: "gone" });
  if (item.status === "done" || item.status === "dropped") return Response.json({ skipped: "closed" });
  if (item.remindAt.toISOString() !== body.remindAt) return Response.json({ skipped: "rescheduled" });
  // Claim it atomically so a duplicate delivery can't send twice.
  const claimed = await prisma.item.updateMany({ where: { id: item.id, reminderSentAt: null }, data: { reminderSentAt: new Date(), reminderJobId: null } });
  if (claimed.count === 0) return Response.json({ skipped: "already sent" });
  const remindAt = item.remindAt;
  const to = item.assigneeId ?? item.ownerId;
  // It's due now, so it goes to the top of Today: a swiped-away notification no longer loses it.
  if ((item.status === "inbox" || item.status === "today") && (item.kind === "todo" || item.kind === "followup") && !item.shopping) {
    // Never at the cost of the notification itself.
    await (async () => {
      const top = await prisma.item.aggregate({ where: { AND: [mineForToday(to), { status: "today" }] }, _min: { focusOrder: true } });
      await prisma.item.updateMany({
        where: { id: item.id, status: { in: ["inbox", "today"] } },
        data: { status: "today", todayDate: keyToDbDate(dateKey(new Date())), focusOrder: (top._min.focusOrder ?? 1) - 1, todayReason: `Reminder at ${formatTime(remindAt)}`, assigneeId: to },
      });
    })().catch((e) => console.error("couldn't move the reminder to Today", e));
  }
  const user = await prisma.user.findUnique({ where: { id: to } });
  if (!user?.remindersEnabled) return Response.json({ skipped: "reminders off" });
  const sent = await pushToUser(to, {
    title: item.title,
    body: item.person ? `Follow up with ${item.person} · ${formatTime(item.remindAt)}` : formatTime(item.remindAt),
    url: "/",
    tag: `remind-${item.id}`,
    itemId: item.id,
    actions: [
      { action: "done", title: "Done" },
      { action: "snooze", title: "Snooze 1h" },
    ],
  });
  return Response.json({ sent });
}
