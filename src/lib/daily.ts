import { prisma } from "./db";
import { runSort } from "./capture-flow";
import { scheduleCall } from "./qstash";
import { queueUpcomingReminders } from "./reminders";
import { at, dateKey, keyToDbDate, weekdayOfKey } from "./time";
import { draftToday } from "./today/draft";
import { rolloverAll } from "./today/rollover-db";
import { isAllowed } from "./env";

/**
 * The one daily job (Vercel Hobby cron, ~03:00-05:00 Pacific). Safe to run twice.
 * 1. Roll over yesterday's unfinished Today items.
 * 2. Retry captures whose AI sort failed.
 * 3. Draft Today for each user who has it on, and queue the 07:00 "list ready" push.
 * 4. Queue reminders due in the next 48h.
 * 5. Sundays: queue the weekly idea resurfacing for 09:00.
 */
export async function runDaily(now = new Date()) {
  const today = dateKey(now);
  const log: Record<string, unknown> = { today };

  log.rolledOver = await rolloverAll(today);

  const failed = await prisma.capture.findMany({ where: { sortState: { in: ["failed", "pending"] }, sortTries: { lt: 5 }, capturedAt: { lt: new Date(now.getTime() - 5 * 60e3) } }, select: { id: true }, take: 50 });
  let resorted = 0;
  for (const c of failed) if ((await runSort(c.id)).ok) resorted++;
  log.resorted = `${resorted}/${failed.length}`;

  const users = (await prisma.user.findMany()).filter((u) => isAllowed(u.email));
  const drafted: string[] = [];
  for (const user of users) {
    if (!user.todayDraftEnabled) continue;
    const existing = await prisma.draftRun.findUnique({ where: { userId_date: { userId: user.id, date: keyToDbDate(today) } } });
    if (existing) continue; // already drafted today
    try {
      await draftToday(user, today);
      drafted.push(user.name);
      const sevenAm = at(today, 7, 0);
      if (sevenAm.getTime() > now.getTime()) await scheduleCall("/api/qstash/morning", { userId: user.id, date: today }, sevenAm);
    } catch (e) {
      console.error("draft failed for", user.id, e);
      await prisma.draftRun.upsert({
        where: { userId_date: { userId: user.id, date: keyToDbDate(today) } },
        update: { status: "failed" },
        create: { userId: user.id, date: keyToDbDate(today), status: "failed" },
      });
    }
  }
  log.drafted = drafted;

  log.remindersQueued = await queueUpcomingReminders(now);

  if (weekdayOfKey(today) === 0) {
    for (const user of users) await scheduleCall("/api/qstash/ideas", { userId: user.id, date: today }, at(today, 9, 0));
    log.ideas = "queued";
  }
  return log;
}

/** Pick 3 older ideas for the weekly resurfacing, least recently surfaced first. */
export async function pickIdeasToResurface(userId: string, now = new Date()) {
  const ideas = await prisma.item.findMany({
    where: { ownerId: userId, kind: "idea", status: { in: ["inbox", "today"] }, createdAt: { lt: new Date(now.getTime() - 7 * 86400e3) } },
    orderBy: [{ lastSurfacedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: 3,
  });
  if (ideas.length) await prisma.item.updateMany({ where: { id: { in: ideas.map((i) => i.id) } }, data: { lastSurfacedAt: now } });
  return ideas;
}
