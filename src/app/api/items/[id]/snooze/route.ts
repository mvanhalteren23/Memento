import { snooze } from "@/lib/items";
import { apiUser, route } from "@/lib/session";

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  const minutes = Number(new URL(req.url).searchParams.get("minutes") ?? 60);
  return Response.json({ item: await snooze(user, id, Math.min(Math.max(minutes, 5), 24 * 60)) });
});
