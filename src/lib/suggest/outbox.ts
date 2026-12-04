/** What the Apps Script should mirror onto the "Memento" calendar. Pure. */
export type OutboxItem = { id: string; title: string; remindAt: Date | null; updatedAt: Date; status: "inbox" | "today" | "done" | "dropped" };
export type OutboxEntry = {
  id: string;
  title: string;
  remindAt: string;
  durationMin: number;
  updatedAt: string;
  status: OutboxItem["status"];
  /** true: delete the calendar event for this item. */
  tombstone: boolean;
};

export const OUTBOX_PAST_MS = 24 * 3600e3;
export const OUTBOX_FUTURE_MS = 60 * 86400e3;
export const DEFAULT_DURATION_MIN = 15;

export function outboxWindow(now: Date) {
  return { from: new Date(now.getTime() - OUTBOX_PAST_MS), to: new Date(now.getTime() + OUTBOX_FUTURE_MS) };
}

export function outboxEntries(items: OutboxItem[], now: Date): OutboxEntry[] {
  const { from, to } = outboxWindow(now);
  return items
    .filter((i) => i.remindAt && i.remindAt >= from && i.remindAt <= to)
    .map((i) => ({
      id: i.id,
      title: i.title,
      remindAt: i.remindAt!.toISOString(),
      durationMin: DEFAULT_DURATION_MIN,
      updatedAt: i.updatedAt.toISOString(),
      status: i.status,
      tombstone: i.status === "done" || i.status === "dropped",
    }))
    .sort((a, b) => a.remindAt.localeCompare(b.remindAt));
}
