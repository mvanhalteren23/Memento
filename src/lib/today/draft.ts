import type { User } from "@prisma/client";
import { aiDraftToday } from "../ai";
import { prisma } from "../db";
import { addDays, at, dateKey, keyToDbDate, DateKey } from "../time";
import { busyMinutes, draftSizeForBusy } from "../suggest/calendar";
import { visibleTo } from "../visibility";

/** Items that belong on this user's Today (an item is on at most one person's Today). */
export function mineForToday(userId: string) {
  return { OR: [{ assigneeId: userId }, { assigneeId: null, ownerId: userId }] };
}
import { applyAiOrder, Candidate, eligible, scoreCandidate, selectToday } from "./select";

/** Build (or rebuild) a user's Today for a given day. Returns the ids placed on Today. */
export async function draftToday(user: User, todayKey: DateKey = dateKey(new Date()), opts: { useAi?: boolean } = {}) {
  const rows = await prisma.item.findMany({
    where: { AND: [visibleTo(user.id), { status: { in: ["inbox", "today"] }, kind: { in: ["todo", "followup"] }, shopping: false }] },
    include: { owner: { select: { name: true } } },
    take: 500,
  });
  const candidates: Candidate[] = rows.map((r) => ({ ...r, ownerName: r.owner.name }));
  // Heavy meeting day -> a smaller list (only the owner has synced calendar events).
  const events = await prisma.calendarEvent.findMany({
    where: { userId: user.id, start: { lt: at(addDays(todayKey, 1), 0) }, end: { gt: at(todayKey, 0) } },
  });
  const size = draftSizeForBusy(Math.max(1, Math.min(12, user.todayDraftSize)), busyMinutes(events, todayKey));
  let picks = selectToday(candidates, { userId: user.id, todayKey, size });

  if (opts.useAi !== false && process.env.ANTHROPIC_API_KEY) {
    // Give the AI a slightly larger pool of deterministic candidates to choose from.
    const pool = candidates
      .filter((c) => eligible(c, user.id, todayKey))
      .map((c) => ({ c, s: scoreCandidate(c, user.id, todayKey) }))
      .sort((a, b) => b.s.score - a.s.score)
      .slice(0, 25);
    try {
      const ai = await aiDraftToday({
        now: new Date(),
        size,
        candidates: pool.map(({ c, s }) => ({ id: c.id, title: c.title, kind: c.kind, hint: s.reason })),
      });
      picks = applyAiOrder(picks, pool.map(({ s }) => ({ id: s.id, reason: s.reason, score: s.score })), ai, size);
    } catch (e) {
      console.error("AI draft failed; using the plain draft", e);
    }
  }

  const dbDate = keyToDbDate(todayKey);
  await prisma.$transaction([
    // Anything still on Today from before goes back to the pool (rollover).
    prisma.item.updateMany({
      where: { AND: [mineForToday(user.id), { status: "today", OR: [{ todayDate: null }, { todayDate: { lt: dbDate } }] }] },
      data: { status: "inbox", focusOrder: null, todayReason: null },
    }),
    ...picks.map((p, i) =>
      // A shared Home item picked for this user's Today becomes theirs to do.
      prisma.item.update({
        where: { id: p.id },
        data: { status: "today", todayDate: dbDate, focusOrder: i + 1, todayReason: p.reason, assigneeId: rows.find((r) => r.id === p.id)?.assigneeId ?? user.id },
      }),
    ),
    prisma.draftRun.upsert({
      where: { userId_date: { userId: user.id, date: dbDate } },
      update: { status: "drafted" },
      create: { userId: user.id, date: dbDate, status: "drafted" },
    }),
  ]);
  return picks.map((p) => p.id);
}

/** Pool for the review screen's "add from inbox" drawer. */
export async function inboxForReview(userId: string) {
  return prisma.item.findMany({
    where: { AND: [visibleTo(userId), { status: "inbox", kind: { in: ["todo", "followup"] }, shopping: false }, { OR: [{ assigneeId: null }, { assigneeId: userId }] }] },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
}

export const yesterdayKey = (k: DateKey) => addDays(k, -1);
