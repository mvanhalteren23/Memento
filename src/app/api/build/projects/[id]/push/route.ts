import { z } from "zod";
import { push } from "@/lib/build/queue";
import { apiUser, HttpError, route } from "@/lib/session";

const Body = z.object({ ids: z.array(z.string().max(40)).min(1).max(20) });

/** Push the ticked prompts (in queue order) to Claude Code: one workflow run, one PR. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Pick 1 to 20 prompts");
  const run = await push(user, (await ctx.params).id, parsed.data.ids);
  return Response.json({ run: { id: run.id, status: run.status } });
});
