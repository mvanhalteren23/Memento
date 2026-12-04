import { prisma } from "@/lib/db";
import { itemInclude } from "@/lib/items";
import { apiUser, route } from "@/lib/session";
import { draftToday, mineForToday } from "@/lib/today/draft";

export const GET = route(async () => {
  const user = await apiUser();
  const items = await prisma.item.findMany({
    where: { AND: [mineForToday(user.id), { status: "today" }] },
    include: itemInclude,
    orderBy: [{ focusOrder: "asc" }, { createdAt: "asc" }],
  });
  return Response.json({ items });
});

/** "Draft my day now" - also used when the morning job hasn't run yet. */
export const POST = route(async () => {
  const user = await apiUser();
  const ids = await draftToday(user);
  return Response.json({ ids });
});
