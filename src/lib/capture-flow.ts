import { after } from "next/server";
import { aiSort } from "./ai";
import { CaptureInput, saveCapture, sortCapture } from "./capture";
import { prismaCaptureRepo } from "./capture-repo";
import { prisma } from "./db";
import { pushToUser } from "./push";
import { syncReminder } from "./reminders";

/**
 * The full capture door: save first (fast, no AI), respond, then sort in the background
 * with next/server `after` so the phone gets its confirmation immediately.
 */
export async function captureAndSort(input: CaptureInput, senderName: string, capturedAt?: Date) {
  // Offline captures keep the time they were typed (so "in 2 hours" means 2 hours from then), within a week.
  const now = new Date();
  const when = capturedAt && capturedAt <= now && now.getTime() - capturedAt.getTime() < 7 * 86400e3 ? capturedAt : now;
  const { capture, created } = await saveCapture(prismaCaptureRepo, input, when);
  if (created) {
    // Queue the placeholder's reminder straight away, in case sorting fails.
    const placeholder = await prisma.item.findFirst({ where: { captureId: capture.id } });
    after(async () => {
      // A reminder-queue hiccup must not stop the sort (the daily job queues it again).
      if (placeholder?.remindAt) await syncReminder(placeholder.id).catch((e) => console.error("reminder not queued", e));
      await runSort(capture.id);
      if (input.forUserId && input.forUserId !== input.userId) {
        await pushToUser(input.forUserId, {
          title: `From ${senderName}`,
          body: input.rawText.slice(0, 140),
          url: "/inbox",
          tag: `from-${capture.id}`,
        });
      }
    });
  }
  return { capture, created };
}

export async function runSort(captureId: string) {
  const res = await sortCapture(prismaCaptureRepo, aiSort, captureId);
  for (const id of res.itemIds) await syncReminder(id).catch((e) => console.error("reminder not queued", e));
  return res;
}

/**
 * Sort captures the AI missed (it was down, or the server stopped mid-way). Runs in the background
 * when the Inbox opens, since the database is awake then anyway, and in the daily job.
 */
export async function retryUnsorted(where: { userId?: string }, opts: { take: number; until: number }, now = new Date()) {
  const failed = await prisma.capture.findMany({
    where: { ...where, sortState: { in: ["failed", "pending"] }, sortTries: { lt: 5 }, capturedAt: { lt: new Date(now.getTime() - 3 * 60e3) } },
    select: { id: true },
    orderBy: { capturedAt: "desc" },
    take: opts.take,
  });
  let ok = 0;
  for (const c of failed) {
    if (Date.now() > opts.until) break;
    if ((await runSort(c.id)).ok) ok++;
  }
  return { ok, found: failed.length };
}
