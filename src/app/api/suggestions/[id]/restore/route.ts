import { apiUser, route } from "@/lib/session";
import { restoreSuggestion } from "@/lib/suggest/decide";

/** Undo a Dismiss. */
export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  return Response.json(await restoreSuggestion(user, id));
});
