/**
 * Picks the morning Today draft. Pure: works on plain objects.
 * The AI may reorder and reword reasons, but only within this candidate list.
 */
import { addDays, dateKey, DateKey, dbDateToKey, formatTime } from "../time";

export type Candidate = {
  id: string;
  title: string;
  kind: "todo" | "followup" | "idea" | "note" | "waiting";
  status: "inbox" | "today" | "done" | "dropped";
  ownerId: string;
  assigneeId: string | null;
  visibility: "private" | "shared_home";
  person: string | null;
  dueAt: Date | null;
  remindAt: Date | null;
  todayDate: Date | null;
  createdAt: Date;
  ownerName?: string;
  repeat?: string | null;
};

export type Pick = { id: string; reason: string; score: number };

const INBOX_PICK_LIMIT = 2;

/** Is this item one the user could have on their Today at all? */
export function eligible(c: Candidate, userId: string, todayKey: DateKey): boolean {
  if (c.status !== "inbox" && c.status !== "today") return false;
  if (c.kind === "idea" || c.kind === "note") return false;
  if (c.assigneeId && c.assigneeId !== userId) return false;
  // Something planned for a later day waits for it (it still counts from two days before).
  const planned = c.remindAt ?? c.dueAt;
  if (planned && dateKey(planned) > addDays(todayKey, c.repeat ? 0 : 2)) return false;
  if (c.ownerId !== userId && c.assigneeId !== userId) {
    // Unassigned shared items only when they're due (or reminding) today.
    if (c.visibility !== "shared_home") return false;
    return dueToday(c, todayKey);
  }
  return true;
}

function dueToday(c: Candidate, todayKey: DateKey): boolean {
  return (!!c.dueAt && dateKey(c.dueAt) <= todayKey) || (!!c.remindAt && dateKey(c.remindAt) === todayKey);
}

export function scoreCandidate(c: Candidate, userId: string, todayKey: DateKey): Pick & { inbox: boolean } {
  const yesterday = addDays(todayKey, -1);
  const base = { id: c.id, inbox: false };
  if (c.remindAt && dateKey(c.remindAt) === todayKey) return { ...base, score: 100, reason: `Reminder at ${formatTime(c.remindAt)}` };
  if (c.dueAt && dateKey(c.dueAt) === todayKey) return { ...base, score: 90, reason: "You said today" };
  // A reminder that went off on an earlier day and wasn't done counts too, so it isn't forgotten.
  if ((c.dueAt && dateKey(c.dueAt) < todayKey) || (c.remindAt && dateKey(c.remindAt) < todayKey)) return { ...base, score: 80, reason: "Still open from earlier" };
  if (c.todayDate && dbDateToKey(c.todayDate) === yesterday) return { ...base, score: 70, reason: "Carried over from yesterday" };
  if (c.ownerId !== userId && c.assigneeId === userId) return { ...base, score: 60, reason: `${c.ownerName ?? "Someone"} sent this` };
  if (c.kind === "followup") return { ...base, score: 50, reason: c.person ? `Follow up with ${c.person}` : "Open follow-up" };
  if (c.dueAt && dateKey(c.dueAt) <= addDays(todayKey, 2)) return { ...base, score: 40, reason: "Coming up soon" };
  return { id: c.id, inbox: true, score: 10, reason: "From your inbox" };
}

export function selectToday(candidates: Candidate[], opts: { userId: string; todayKey: DateKey; size: number }): Pick[] {
  const scored = candidates
    .filter((c) => eligible(c, opts.userId, opts.todayKey))
    .map((c) => ({ c, s: scoreCandidate(c, opts.userId, opts.todayKey) }))
    .sort(
      (a, b) =>
        b.s.score - a.s.score ||
        (a.c.remindAt?.getTime() ?? Infinity) - (b.c.remindAt?.getTime() ?? Infinity) ||
        b.c.createdAt.getTime() - a.c.createdAt.getTime(), // newest inbox first
    );

  const picks: Pick[] = [];
  let inboxCount = 0;
  for (const { s } of scored) {
    if (picks.length >= opts.size) break;
    if (s.inbox) {
      if (inboxCount >= INBOX_PICK_LIMIT) continue;
      inboxCount++;
    }
    picks.push({ id: s.id, reason: s.reason, score: s.score });
  }
  return picks;
}

/** Merge an AI ordering into the deterministic picks: only known ids, no duplicates, same size. */
export function applyAiOrder(picks: Pick[], pool: Pick[], ai: { id: string; reason?: string }[] | null, size: number): Pick[] {
  if (!ai || ai.length === 0) return picks;
  const byId = new Map(pool.map((p) => [p.id, p]));
  const out: Pick[] = [];
  for (const a of ai) {
    const p = byId.get(a.id);
    if (!p || out.some((o) => o.id === a.id)) continue;
    out.push({ ...p, reason: typeof a.reason === "string" && a.reason.trim() ? a.reason.trim().slice(0, 80) : p.reason });
    if (out.length >= size) break;
  }
  // Timed reminders today are never dropped by the AI.
  for (const p of picks) if (p.score === 100 && !out.some((o) => o.id === p.id)) out.push(p);
  return out.length ? out : picks;
}
