import { z } from "zod";
import { updateItem } from "@/lib/items";
import { REPEATS } from "@/lib/repeat";
import { apiUser, HttpError, route } from "@/lib/session";

const Patch = z
  .object({
    title: z.string().min(1).max(200),
    body: z.string().max(10_000).nullable(),
    kind: z.enum(["todo", "followup", "idea", "note", "waiting"]),
    area: z.enum(["work", "home"]).nullable(),
    projectId: z.string().nullable(),
    person: z.string().max(100).nullable(),
    status: z.enum(["inbox", "today", "done", "dropped"]),
    dueAt: z.string().datetime().nullable(),
    remindAt: z.string().datetime().nullable(),
    assigneeId: z.string().nullable(),
    visibility: z.enum(["private", "shared_home"]),
    placeId: z.string().max(40).nullable(),
    placeTrigger: z.enum(["arrive", "leave"]).nullable(),
    placeName: z.string().max(60).nullable(),
    aisle: z.enum(["produce", "dairy_eggs", "meat_fish", "bakery", "pantry", "frozen", "drinks", "household", "personal_care", "other"]).nullable(),
    store: z.string().max(40).nullable(),
    qty: z.number().int().min(1).max(99),
    repeat: z.enum(REPEATS).nullable(),
  })
  .partial();

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad update");
  return Response.json({ item: await updateItem(user, id, parsed.data) });
});
