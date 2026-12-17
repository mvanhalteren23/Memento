import { markDone } from "@/lib/items";
import { apiUserOrDevice, route } from "@/lib/session";

/** Done: from the web app, or from a place-reminder notification on the phone (device token). */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await apiUserOrDevice(req);
  const { id } = await ctx.params;
  return Response.json({ item: await markDone(user, id) });
});
