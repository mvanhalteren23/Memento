import { z } from "zod";
import { updateItem } from "@/lib/items";
import { apiUser, HttpError, route } from "@/lib/session";

const Patch = z
  .object({
    title: z.string().min(1).max(200),
    body: z.string().max(10_000).nullable(),
    kind: z.enum(["todo", "followup", "idea", "note"]),
    area: z.enum(["work", "home"]).nullable(),
    projectId: z.string().nullable(),
    person: z.string().max(100).nullable(),
    status: z.enum(["inbox", "today", "done", "dropped"]),
    dueAt: z.string().datetime().nullable(),
    remindAt: z.string().datetime().nullable(),
    assigneeId: z.string().nullable(),
    visibility: z.enum(["private", "shared_home"]),
  })
  .partial();

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad update");
  return Response.json({ item: await updateItem(user, id, parsed.data) });
});
