/** Client-side display of times in Vancouver (uses the device's tz data). */
const TZ = "America/Vancouver";

export function whenLabel(dueAt: string | Date | null, remindAt: string | Date | null): string | null {
  const d = remindAt ?? dueAt;
  if (!d) return null;
  const date = new Date(d);
  const key = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: TZ });
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 86400e3);
  const day =
    key(date) === key(now)
      ? "Today"
      : key(date) === key(tomorrow)
        ? "Tomorrow"
        : date.toLocaleDateString("en-CA", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
  if (!remindAt) return day;
  return `${day} ${date.toLocaleTimeString("en-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" })}`;
}

/** "YYYY-MM-DDTHH:mm" in Vancouver, for <input type="datetime-local">. */
export function toLocalInput(d: string | Date | null): string {
  if (!d) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(d));
  const p: Record<string, string> = {};
  for (const x of parts) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Inverse of toLocalInput: a Vancouver wall time to a UTC ISO string. */
export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const [date, time] = v.split("T");
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const back = new Date(toLocalInput(new Date(guess)) + ":00Z").getTime();
  const offset = back - guess;
  return new Date(guess - offset).toISOString();
}

export const KIND_LABEL = { todo: "To-do", followup: "Follow-up", idea: "Idea", note: "Note" } as const;
