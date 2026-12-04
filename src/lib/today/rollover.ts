/**
 * End-of-day rollover: anything still on Today from an earlier day goes quietly
 * back to the pool. todayDate is kept so tomorrow's draft can say "carried over".
 */
import { DateKey, dbDateToKey } from "../time";

export type RolloverItem = { id: string; status: string; todayDate: Date | null };

export function rolloverIds(items: RolloverItem[], todayKey: DateKey): string[] {
  return items
    .filter((i) => i.status === "today" && (!i.todayDate || dbDateToKey(i.todayDate) < todayKey))
    .map((i) => i.id);
}
