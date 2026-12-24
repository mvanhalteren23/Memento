import { z } from "zod";
import { deviceUser } from "@/lib/devices";
import { placeFired } from "@/lib/places-db";
import { HttpError, route } from "@/lib/session";

const Body = z.object({
  placeId: z.string().min(1).max(40),
  at: z.string().datetime({ offset: true }),
  itemIds: z.array(z.string().max(40)).max(50).default([]),
});

/** "Place X fired at time T" (only sent when there were reminders for it). No coordinates. */
export const POST = route(async (req: Request) => {
  const { user } = await deviceUser(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad report");
  return Response.json(await placeFired(user.id, parsed.data.placeId, new Date(parsed.data.at), parsed.data.itemIds));
});
