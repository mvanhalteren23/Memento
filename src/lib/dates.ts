/**
 * Deterministic "when" parser for phrases like "tomorrow at 10", "Friday morning",
 * "in 2 hours", "tonight". Times are Vancouver wall-clock; results are UTC.
 *
 * An explicit time becomes remindAt. A day with no time becomes dueAt (start of that day).
 */
import { addDays, at, dateKey, DateKey, localParts, startOfDay, weekdayOfKey } from "./time";

export type When = { remindAt?: Date; dueAt?: Date; phrase?: string };

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_RE = "(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday|sday)?";
const PARTS: Record<string, [number, number]> = {
  morning: [9, 0],
  noon: [12, 0],
  lunch: [12, 0],
  afternoon: [14, 0],
  evening: [18, 0],
  tonight: [20, 0],
  night: [20, 0],
};

function dayIndex(word: string): number {
  const w = word.toLowerCase().slice(0, 3);
  return DAYS.findIndex((d) => d.startsWith(w));
}

export function parseWhen(text: string, now: Date): When {
  const t = ` ${text.toLowerCase().replace(/[,.!?]/g, " ").replace(/\s+/g, " ")} `;

  // 1. Relative offsets: "in 2 hours", "in 30 min", "in 3 days"
  const rel = t.match(/\bin (an?|\d+(?:\.\d+)?) (min|mins|minute|minutes|hr|hrs|hour|hours|day|days)\b/);
  if (rel) {
    const n = rel[1].startsWith("a") ? 1 : Number(rel[1]);
    const unit = rel[2];
    if (unit.startsWith("d")) {
      const key = addDays(dateKey(now), Math.round(n));
      return { dueAt: startOfDay(key), phrase: rel[0] };
    }
    const ms = unit.startsWith("m") ? n * 60e3 : n * 3600e3;
    return { remindAt: new Date(now.getTime() + ms), phrase: rel[0] };
  }

  const todayKey = dateKey(now);
  let dayKey: DateKey | undefined;
  let dayPhrase = "";

  // 2. Day words
  if (/\b(tomorrow|tmrw|tmr)\b/.test(t)) {
    dayKey = addDays(todayKey, 1);
    dayPhrase = "tomorrow";
  } else if (/\b(today|tonight|this (morning|afternoon|evening))\b/.test(t)) {
    dayKey = todayKey;
    dayPhrase = "today";
  } else {
    const m = t.match(new RegExp(`\\b(next |this |on )?${DAY_RE}\\b`));
    if (m) {
      const target = dayIndex(m[2]);
      const cur = weekdayOfKey(todayKey);
      let diff = (target - cur + 7) % 7;
      if (diff === 0) diff = 7; // "Friday" said on a Friday means next week
      dayKey = addDays(todayKey, diff);
      dayPhrase = m[0].trim();
    }
  }

  // 3. Time words
  let hour: number | undefined;
  let minute = 0;
  let explicitMeridiem = false;
  let timePhrase = "";

  const isTonight = /\btonight\b/.test(t);
  if (/\bmidnight\b/.test(t)) {
    // Midnight belongs to the end of the referenced day: 00:00 the next day.
    const base = dayKey ?? todayKey;
    return { remindAt: at(addDays(base, 1), 0, 0), phrase: `${dayPhrase} midnight`.trim() };
  }

  const clock = t.match(/\b(?:at |@ ?|by )?(\d{1,2})(?::(\d{2}))? ?(am|pm|a\.m|p\.m)\b/) ??
    t.match(/\b(?:at|@|by) ?(\d{1,2})(?::(\d{2}))?\b(?! ?(?:min|hour|hr|day))/) ??
    t.match(/\b(\d{1,2}):(\d{2})\b/);
  if (clock) {
    hour = Number(clock[1]);
    minute = clock[2] ? Number(clock[2]) : 0;
    const mer = clock[3];
    if (mer) {
      explicitMeridiem = true;
      if (mer.startsWith("p") && hour < 12) hour += 12;
      if (mer.startsWith("a") && hour === 12) hour = 0;
    }
    timePhrase = clock[0].trim();
    if (hour > 23 || minute > 59) hour = undefined;
  }
  if (hour === undefined) {
    for (const [word, [h, m]] of Object.entries(PARTS)) {
      if (new RegExp(`\\b${word}\\b`).test(t)) {
        hour = h;
        minute = m;
        explicitMeridiem = true;
        timePhrase = word;
        break;
      }
    }
  }

  if (hour === undefined) {
    if (dayKey) return { dueAt: startOfDay(dayKey), phrase: dayPhrase };
    return {};
  }

  // Bare hours without am/pm: 1-6 means afternoon, 7-11 morning; "tonight at 9" means 21:00.
  if (!explicitMeridiem && hour >= 1 && hour <= 11) {
    // "every morning at 8", said in the afternoon, is still 8 a.m.
    if (/\bmornings?\b/.test(t)) explicitMeridiem = true;
    else if (isTonight || /\b(evening|afternoon|night)s?\b/.test(t)) hour += 12;
    else if (hour <= 6) hour += 12;
  }

  let key = dayKey ?? todayKey;
  let when = at(key, hour, minute);
  if (!dayKey && when.getTime() <= now.getTime()) {
    // "at 10" said at 11am: if a pm reading is still ahead today use it, otherwise tomorrow.
    if (!explicitMeridiem && hour < 12 && at(key, hour + 12, minute).getTime() > now.getTime()) {
      when = at(key, hour + 12, minute);
    } else {
      key = addDays(key, 1);
      when = at(key, hour, minute);
    }
  }
  return { remindAt: when, phrase: `${dayPhrase} ${timePhrase}`.trim() };
}

/** Resolve an AI-supplied local date/time ("2026-12-05", "10:00") to UTC. */
export function resolveLocal(date: string | null | undefined, time: string | null | undefined): When {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return {};
  if (time && /^\d{1,2}:\d{2}$/.test(time)) {
    const [h, m] = time.split(":").map(Number);
    if (h < 24 && m < 60) return { remindAt: at(date, h, m) };
  }
  return { dueAt: startOfDay(date) };
}

export function describeNow(now: Date): string {
  const p = localParts(now);
  return `${DAYS[p.weekday]} ${dateKey(now)} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")} (America/Vancouver)`;
}
