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
      if (placeholder?.remindAt) await syncReminder(placeholder.id);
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
  for (const id of res.itemIds) await syncReminder(id);
  return res;
}
