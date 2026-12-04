import { prisma } from "../db";
import { DateKey, keyToDbDate } from "../time";
import { rolloverIds } from "./rollover";

/** Quietly return every unfinished Today item from earlier days to the pool. */
export async function rolloverAll(todayKey: DateKey): Promise<number> {
  const items = await prisma.item.findMany({
    where: { status: "today", OR: [{ todayDate: null }, { todayDate: { lt: keyToDbDate(todayKey) } }] },
    select: { id: true, status: true, todayDate: true },
  });
  const ids = rolloverIds(items, todayKey);
  if (!ids.length) return 0;
  await prisma.item.updateMany({ where: { id: { in: ids } }, data: { status: "inbox", focusOrder: null, todayReason: null } });
  return ids.length;
}
