/**
 * Repeating to-dos ("every Monday", "daily", "every month"). Pure: no database.
 *
 * Done -> the next occurrence is created. Missed -> the same item moves to its latest occurrence
 * that isn't in the future, so a daily reminder comes back each day but never piles up, and a
 * weekly one stays open until it's done or the next one is due.
 */
import { addDays, at, dateKey, DateKey, localParts, parseKey, startOfDay, weekdayOfKey } from "./time";

export const REPEATS = ["daily", "weekdays", "weekly", "biweekly", "monthly", "yearly"] as const;
export type Repeat = (typeof REPEATS)[number];

export const REPEAT_LABEL: Record<Repeat, string> = {
  daily: "Every day",
  weekdays: "Weekdays",
  weekly: "Every week",
  biweekly: "Every 2 weeks",
  monthly: "Every month",
  yearly: "Every year",
};

const DAY = "(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?";

export function normalizeRepeat(v: unknown): Repeat | null {
  return REPEATS.includes(v as Repeat) ? (v as Repeat) : null;
}

/** Only clear wording counts ("every…", "each…", "daily"), so one-off items never start repeating. */
export function parseRepeat(text: string): Repeat | null {
  const t = text.toLowerCase();
  if (/\b(every|each) (other|second|2nd|two|2) (week|day)s?\b/.test(t)) return /\bweeks?\b/.test(t) ? "biweekly" : null;
  if (new RegExp(`\\b(every|each) (other|second) ${DAY}\\b`).test(t) || /\b(bi-?weekly|fortnightly)\b/.test(t)) return "biweekly";
  if (/\b(every|each) (week ?day|work ?day)\b|\bweekdays\b/.test(t)) return "weekdays";
  if (/\b(every|each) (day|morning|evening|night|afternoon)\b|\bdaily\b|\beveryday\b(?=\s*(at|before|after|$|[.,!]))/.test(t)) return "daily";
  if (new RegExp(`\\b(every|each) (week|${DAY})\\b`).test(t) || /\bweekly\b/.test(t)) return "weekly";
  if (/\b(every|each) month\b|\bmonthly\b/.test(t)) return "monthly";
  if (/\b(every|each) year\b|\b(yearly|annually)\b/.test(t)) return "yearly";
  return null;
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const key = (y: number, m: number, d: number): DateKey => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** The occurrence after `k`. `anchorDay` keeps "the 31st" from sliding to the 28th for good. */
export function step(k: DateKey, r: Repeat, anchorDay?: number | null): DateKey {
  if (r === "daily") return addDays(k, 1);
  if (r === "weekly") return addDays(k, 7);
  if (r === "biweekly") return addDays(k, 14);
  if (r === "weekdays") {
    let n = addDays(k, 1);
    while ([0, 6].includes(weekdayOfKey(n))) n = addDays(n, 1);
    return n;
  }
  const p = parseKey(k);
  const day = anchorDay ?? p.day;
  if (r === "monthly") {
    const y = p.month === 12 ? p.year + 1 : p.year;
    const m = p.month === 12 ? 1 : p.month + 1;
    return key(y, m, Math.min(day, daysInMonth(y, m)));
  }
  return key(p.year + 1, p.month, Math.min(day, daysInMonth(p.year + 1, p.month)));
}

export type Dated = { dueAt: Date | null; remindAt: Date | null; repeat: Repeat; repeatDay?: number | null };

/** The day an occurrence belongs to: its reminder, else its due day, else `fallback`. */
export function occurrenceKey(i: Pick<Dated, "dueAt" | "remindAt">, fallback: DateKey): DateKey {
  return i.remindAt ? dateKey(i.remindAt) : i.dueAt ? dateKey(i.dueAt) : fallback;
}

/** Move an item's date(s) to another day, keeping the clock time. */
export function moveTo(i: Pick<Dated, "dueAt" | "remindAt">, k: DateKey): { dueAt: Date | null; remindAt: Date | null } {
  if (!i.remindAt) return { dueAt: startOfDay(k), remindAt: null };
  const p = localParts(i.remindAt);
  return { remindAt: at(k, p.hour, p.minute), dueAt: i.dueAt ? startOfDay(k) : null };
}

/** After Done: the first occurrence later than both this one and today. */
export function nextAfterDone(i: Dated, now: Date) {
  const today = dateKey(now);
  let k = occurrenceKey(i, today);
  do k = step(k, i.repeat, i.repeatDay);
  while (k <= today);
  return moveTo(i, k);
}

/** Missed: the latest occurrence on or before today, or null if it's already there. */
export function rollForward(i: Dated, now: Date) {
  const today = dateKey(now);
  const start = occurrenceKey(i, today);
  let k = start;
  for (let n = step(k, i.repeat, i.repeatDay); n <= today; n = step(n, i.repeat, i.repeatDay)) k = n;
  return k === start ? null : moveTo(i, k);
}

/** First date for a new repeating item: weekday repeats never start on a weekend; no date means today. */
export function firstDate(i: Pick<Dated, "dueAt" | "remindAt">, r: Repeat, now: Date) {
  let k = occurrenceKey(i, dateKey(now));
  if (r === "weekdays") while ([0, 6].includes(weekdayOfKey(k))) k = addDays(k, 1);
  return moveTo(i, k);
}

export const anchorDay = (i: Pick<Dated, "dueAt" | "remindAt">, r: Repeat, now: Date): number | null =>
  r === "monthly" || r === "yearly" ? parseKey(occurrenceKey(i, dateKey(now))).day : null;
