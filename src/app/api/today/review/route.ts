import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiUser, HttpError, route } from "@/lib/session";
import { dateKey, keyToDbDate } from "@/lib/time";
import { mineForToday } from "@/lib/today/draft";
import { visibleTo } from "@/lib/visibility";

/** Breakfast review: the final list, in order. Everything else that was on Today goes back to the inbox. */
const Body = z.object({ ids: z.array(z.string()).max(30) });

export const POST = route(async (req: Request) => {
  const user = await apiUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad review");
  const ids = parsed.data.ids;
  const allowed = await prisma.item.findMany({ where: { AND: [visibleTo(user.id), { id: { in: ids } }] }, select: { id: true, assigneeId: true } });
  if (allowed.length !== new Set(ids).size) throw new HttpError(404, "Not found");
  const date = keyToDbDate(dateKey(new Date()));
  await prisma.$transaction([
    prisma.item.updateMany({
      where: { AND: [mineForToday(user.id), { status: "today", id: { notIn: ids } }] },
      data: { status: "inbox", focusOrder: null, todayReason: null },
    }),
    ...ids.map((id, i) =>
      prisma.item.update({
        where: { id },
        data: { status: "today", todayDate: date, focusOrder: i + 1, assigneeId: allowed.find((a) => a.id === id)?.assigneeId ?? user.id },
      }),
    ),
  ]);
  return Response.json({ ok: true });
});
