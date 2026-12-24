import { prisma } from "./db";
import { retryUnsorted } from "./capture-flow";
import { scheduleCall } from "./qstash";
import { queueUpcomingReminders, syncReminder } from "./reminders";
import { rollForward } from "./repeat";
import { at, dateKey, keyToDbDate, weekdayOfKey } from "./time";
import { draftToday } from "./today/draft";
import { rolloverAll } from "./today/rollover-db";
import { isAllowed } from "./env";

/**
 * The one daily job (Vercel Hobby cron, ~03:00-05:00 Pacific). Safe to run twice.
 * 1. Roll over yesterday's unfinished Today items.
 * 2. Move missed repeating items to today's occurrence; retry captures whose AI sort failed.
 * 3. Draft Today for each user who has it on, and queue the 07:00 "list ready" push.
 * 4. Queue reminders due in the next 48h.
 * 5. Sundays: queue the weekly idea resurfacing for 09:00.
 */
export async function runDaily(now = new Date()) {
  const today = dateKey(now);
  const log: Record<string, unknown> = { today };

  log.rolledOver = await rolloverAll(today);

  log.repeats = await rollRepeats(now);

  // Bounded: with the AI down, slow retries must not use up the job's 60 seconds before the draft.
  const re = await retryUnsorted({}, { take: 50, until: Date.now() + 15_000 }, now);
  log.resorted = `${re.ok}/${re.found}`;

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

/** Missed repeating items (yesterday's vitamins) move to their latest occurrence instead of piling up. */
export async function rollRepeats(now = new Date()): Promise<number> {
  const start = at(dateKey(now), 0);
  const items = await prisma.item.findMany({
    where: { repeat: { not: null }, status: { in: ["inbox", "today"] }, OR: [{ remindAt: { lt: start } }, { remindAt: null, dueAt: { lt: start } }] },
    take: 500,
  });
  let moved = 0;
  for (const i of items) {
    const next = rollForward({ ...i, repeat: i.repeat! }, now);
    if (!next) continue;
    // A time that has already gone by today doesn't buzz at 5 in the morning.
    const passed = next.remindAt && next.remindAt <= now;
    await prisma.item.update({ where: { id: i.id }, data: { ...next, reminderSentAt: passed ? now : null } });
    await syncReminder(i.id, now).catch((e) => console.error("repeat reminder not queued", e));
    moved++;
  }
  return moved;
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
