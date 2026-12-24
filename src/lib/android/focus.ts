import { prisma } from "../db";
import { mineForToday } from "../today/draft";

/** What the home-screen widget shows: the first thing on Today, and how many there are. */
export async function todayFocus(userId: string) {
  const items = await prisma.item.findMany({
    where: { AND: [mineForToday(userId), { status: "today" }] },
    orderBy: [{ focusOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: { id: true, title: true },
    take: 50,
  });
  const first = items[0] ? { id: items[0].id, title: items[0].title, count: items.length } : null;
  // `title` at the top level and `count` inside too: the watch app reads them there.
  return { focus: first, title: first?.title ?? null, count: items.length };
}
