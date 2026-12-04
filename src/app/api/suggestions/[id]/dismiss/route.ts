import { apiUser, route } from "@/lib/session";
import { dismissSuggestion } from "@/lib/suggest/decide";

export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  return Response.json(await dismissSuggestion(user, id));
});
