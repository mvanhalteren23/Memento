import { prisma } from "@/lib/db";
import { itemInclude } from "@/lib/items";
import { pageData } from "@/lib/page-data";
import { requireUser } from "@/lib/session";
import { addDays, at, dateKey, keyToDbDate } from "@/lib/time";
import { mineForToday } from "@/lib/today/draft";
import { TodayClient } from "./today-client";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const user = await requireUser();
  const today = dateKey(new Date());
  const [items, draft, extras, events] = await Promise.all([
    prisma.item.findMany({
      where: { AND: [mineForToday(user.id), { status: "today" }] },
      include: itemInclude,
      orderBy: [{ focusOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.draftRun.findUnique({ where: { userId_date: { userId: user.id, date: keyToDbDate(dateKey(new Date())) } } }),
    pageData(user.id),
    prisma.calendarEvent.findMany({
      where: { userId: user.id, start: { lt: at(addDays(today, 1), 0) }, end: { gt: at(today, 0) } },
      orderBy: [{ allDay: "desc" }, { start: "asc" }],
      select: { id: true, title: true, start: true, end: true, allDay: true, location: true },
    }),
  ]);
  return <TodayClient items={items} meId={user.id} drafted={!!draft} events={events} {...extras} />;
}
