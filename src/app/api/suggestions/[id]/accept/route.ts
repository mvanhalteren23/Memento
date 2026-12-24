import { z } from "zod";
import { HttpError } from "@/lib/http";
import { apiUser, route } from "@/lib/session";
import { acceptSuggestion } from "@/lib/suggest/decide";

const Edits = z
  .object({
    title: z.string().min(1).max(200),
    kind: z.enum(["todo", "followup", "waiting"]),
    person: z.string().max(100).nullable(),
    dueAt: z.string().datetime().nullable(),
    remindAt: z.string().datetime().nullable(),
  })
  .partial();

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  const parsed = Edits.safeParse((await req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) throw new HttpError(400, "Bad edits");
  return Response.json(await acceptSuggestion(user, id, parsed.data));
});
