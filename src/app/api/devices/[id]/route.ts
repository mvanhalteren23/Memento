import { revokeDevice } from "@/lib/devices";
import { apiUser, route } from "@/lib/session";

/** Revoke one of your own linked phones. It stops working on its next request. */
export const DELETE = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  return Response.json(await revokeDevice(user, id));
});
