import { prisma } from "@/lib/db";
import { itemInclude } from "@/lib/items";
import { pageData } from "@/lib/page-data";
import { requireUser } from "@/lib/session";
import { dateKey, keyToDbDate } from "@/lib/time";
import { mineForToday } from "@/lib/today/draft";
import { TodayClient } from "./today-client";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const user = await requireUser();
  const [items, draft, extras] = await Promise.all([
    prisma.item.findMany({
      where: { AND: [mineForToday(user.id), { status: "today" }] },
      include: itemInclude,
      orderBy: [{ focusOrder: "asc" }, { createdAt: "asc" }],
    }),
    prisma.draftRun.findUnique({ where: { userId_date: { userId: user.id, date: keyToDbDate(dateKey(new Date())) } } }),
    pageData(user.id),
  ]);
  return <TodayClient items={items} meId={user.id} drafted={!!draft} {...extras} />;
}
