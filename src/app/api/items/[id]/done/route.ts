import { markDone } from "@/lib/items";
import { apiUser, route } from "@/lib/session";

export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  return Response.json({ item: await markDone(user, id) });
});
