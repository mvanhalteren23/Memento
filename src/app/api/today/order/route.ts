import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiUser, HttpError, route } from "@/lib/session";
import { mineForToday } from "@/lib/today/draft";

const Body = z.object({ ids: z.array(z.string()).max(30) });

export const PATCH = route(async (req: Request) => {
  const user = await apiUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad order");
  await prisma.$transaction(
    parsed.data.ids.map((id, i) =>
      prisma.item.updateMany({ where: { AND: [mineForToday(user.id), { id, status: "today" }] }, data: { focusOrder: i + 1 } }),
    ),
  );
  return Response.json({ ok: true });
});
