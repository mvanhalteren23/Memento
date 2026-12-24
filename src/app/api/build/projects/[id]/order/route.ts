import { z } from "zod";
import { reorder } from "@/lib/build/queue";
import { apiUser, HttpError, route } from "@/lib/session";

const Body = z.object({ ids: z.array(z.string().max(40)).min(1).max(200) });

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad order");
  return Response.json(await reorder(user, (await ctx.params).id, parsed.data.ids));
});
