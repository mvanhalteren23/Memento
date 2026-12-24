import { z } from "zod";
import { aiSplitBuild } from "@/lib/ai";
import { MAX_PASTE_CHARS } from "@/lib/build/split";
import { splitInto } from "@/lib/build/queue";
import { apiUser, HttpError, route } from "@/lib/session";

export const maxDuration = 60;

const Body = z.object({ text: z.string().trim().min(3).max(MAX_PASTE_CHARS) });

/** Paste a messy block of ideas; Claude splits it into clean prompts (Matt edits them before pushing). */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, `Paste up to ${MAX_PASTE_CHARS.toLocaleString()} characters`);
  const ids = await splitInto(user, (await ctx.params).id, parsed.data.text, aiSplitBuild);
  return Response.json({ added: ids.length });
});
