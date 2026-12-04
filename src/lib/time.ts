/**
 * Time helpers. Everything is stored in UTC and shown/parsed in America/Vancouver.
 * No external tz library: Intl does the zone maths, which keeps DST correct.
 */
export const TZ = "America/Vancouver";

export type LocalParts = {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
};

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Offset straight from the runtime's time-zone database. */
function intlOffsetMs(date: Date): number {
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * B.C. moved to permanent Pacific Time (UTC-7, no more clock changes) on
 * 2026-03-08 (IANA tzdata 2026b). A runtime with older tz data would still
 * fall back to UTC-8 in winter and fire reminders an hour late, so we detect
 * stale data once and apply the new rule ourselves.
 */
export const BC_PERMANENT_FROM = Date.UTC(2026, 2, 8, 10, 0); // 02:00 PST, 2026-03-08
const PERMANENT_OFFSET = -7 * 3600e3;
let staleOverride: boolean | undefined;
let staleCache: boolean | undefined;

export function tzDataIsStale(): boolean {
  if (staleOverride !== undefined) return staleOverride;
  if (staleCache === undefined) staleCache = intlOffsetMs(new Date(Date.UTC(2026, 11, 15, 20))) !== PERMANENT_OFFSET;
  return staleCache;
}

/** Test hook: pretend the runtime's tz data is stale (true), fresh (false) or detect (undefined). */
export function __forceStaleTzData(v: boolean | undefined) {
  staleOverride = v;
}

/** Offset of Vancouver from UTC at the given instant, in ms (e.g. -7h). */
export function tzOffsetMs(date: Date): number {
  if (date.getTime() >= BC_PERMANENT_FROM && tzDataIsStale()) return PERMANENT_OFFSET;
  return intlOffsetMs(date);
}

export function localParts(date: Date): LocalParts & { second: number } {
  const d = new Date(Math.floor(date.getTime() / 1000) * 1000 + tzOffsetMs(date));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
  };
}

/**
 * Convert a Vancouver wall-clock time to a UTC instant.
 * - In the spring-forward gap (02:00-02:59 that day) the time moves forward an hour.
 * - In the fall-back overlap (01:00-01:59 twice) the first (daylight) occurrence wins.
 */
export function zonedToUtc(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Try both candidate offsets around this wall time; prefer the earliest that round-trips.
  const offsets = new Set([tzOffsetMs(new Date(wall - 12 * 3600e3)), tzOffsetMs(new Date(wall + 12 * 3600e3))]);
  const candidates = [...offsets]
    .map((off) => new Date(wall - off))
    .filter((d) => {
      const p = localParts(d);
      return p.year === year && p.month === month && p.day === day && p.hour === hour && p.minute === minute;
    })
    .sort((a, b) => a.getTime() - b.getTime());
  if (candidates.length) return candidates[0];
  // Nonexistent local time (spring-forward gap): shift forward by the gap.
  const before = tzOffsetMs(new Date(wall - 12 * 3600e3));
  return new Date(wall - before);
}

export type DateKey = string; // "YYYY-MM-DD" in Vancouver

const pad = (n: number) => String(n).padStart(2, "0");

export function dateKey(date: Date): DateKey {
  const p = localParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function parseKey(key: DateKey): { year: number; month: number; day: number } {
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day };
}

export function addDays(key: DateKey, n: number): DateKey {
  const { year, month, day } = parseKey(key);
  const d = new Date(Date.UTC(year, month - 1, day + n));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function weekdayOfKey(key: DateKey): number {
  const { year, month, day } = parseKey(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Start of a Vancouver day as a UTC instant. */
export function startOfDay(key: DateKey): Date {
  const { year, month, day } = parseKey(key);
  return zonedToUtc(year, month, day, 0, 0);
}

/** A Postgres DATE value for a Vancouver day (UTC midnight of the same calendar date). */
export function keyToDbDate(key: DateKey): Date {
  const { year, month, day } = parseKey(key);
  return new Date(Date.UTC(year, month - 1, day));
}

export function dbDateToKey(d: Date): DateKey {
  return d.toISOString().slice(0, 10);
}

export function at(key: DateKey, hour: number, minute = 0): Date {
  const { year, month, day } = parseKey(key);
  return zonedToUtc(year, month, day, hour, minute);
}

export function formatTime(date: Date): string {
  const p = localParts(date);
  const h = p.hour % 12 || 12;
  return `${h}:${pad(p.minute)} ${p.hour < 12 ? "a.m." : "p.m."}`;
}

export function formatDay(date: Date, now = new Date()): string {
  const k = dateKey(date);
  const today = dateKey(now);
  if (k === today) return "today";
  if (k === addDays(today, 1)) return "tomorrow";
  const p = localParts(date);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][p.weekday];
  const mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][p.month - 1];
  return `${wd} ${mo} ${p.day}`;
}
