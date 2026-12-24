/**
 * Waiting-on items: "Waiting on Dave: quote". Pure helpers for the nudge date and labels.
 * No push notifications: overdue ones appear once in the morning review.
 */
import { addDays, at, dateKey, weekdayOfKey } from "./time";

export const NUDGE_BUSINESS_DAYS = 3;

/** 9:00 a.m. Vancouver time, `n` business days (Mon-Fri) after `since`. Holidays aren't counted. */
export function nudgeAfterFrom(since: Date, n = NUDGE_BUSINESS_DAYS): Date {
  let key = dateKey(since);
  let left = n;
  while (left > 0) {
    key = addDays(key, 1);
    const wd = weekdayOfKey(key);
    if (wd !== 0 && wd !== 6) left--;
  }
  return at(key, 9, 0);
}

/** Whole days since (Vancouver calendar days). */
export function daysSince(since: Date, now = new Date()): number {
  const a = Date.parse(dateKey(since) + "T00:00:00Z");
  const b = Date.parse(dateKey(now) + "T00:00:00Z");
  return Math.max(0, Math.round((b - a) / 86400e3));
}

export function waitingTitle(person: string | null, what: string): string {
  return person ? `Waiting on ${person}: ${what}` : `Waiting: ${what}`;
}

/** "Still waiting on Dave: quote · 4 days" for the morning review. */
export function stillWaitingLine(i: { person: string | null; title: string; waitingSince: Date | null; createdAt: Date }, now = new Date()): string {
  const d = daysSince(i.waitingSince ?? i.createdAt, now);
  return `Still waiting on ${i.person ?? "someone"}: ${i.title} · ${d} day${d === 1 ? "" : "s"}`;
}

/** Overdue and not yet shown in a morning review. */
export function dueForNudge(i: { kind: string; status: string; nudgeAfter: Date | null; nudgedAt: Date | null }, now = new Date()): boolean {
  return i.kind === "waiting" && (i.status === "inbox" || i.status === "today") && !!i.nudgeAfter && i.nudgeAfter.getTime() <= now.getTime() && !i.nudgedAt;
}

/** Does an incoming email's From match the person we're waiting on? Address first, then name. */
export function fromMatchesPerson(from: string, person: string | null, personEmail: string | null): boolean {
  const f = from.toLowerCase();
  const addr = /<([^>]+)>/.exec(f)?.[1]?.trim() ?? (f.includes("@") ? f.trim() : "");
  if (personEmail && addr && addr === personEmail.toLowerCase().trim()) return true;
  if (!person) return false;
  const first = person.toLowerCase().replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/)[0];
  if (!first || first.length < 2) return false;
  const name = f.replace(/<[^>]*>/g, " ").replace(/["']/g, " ");
  return new RegExp(`(^|[^\\p{L}])${first}([^\\p{L}]|$)`, "u").test(name) || (!!addr && addr.split("@")[0].includes(first));
}
