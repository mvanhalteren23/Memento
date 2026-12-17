import { z } from "zod";
import { deletePlace, updatePlace } from "@/lib/places-db";
import { apiUserOrDevice, HttpError, route } from "@/lib/session";

const Patch = z
  .object({
    name: z.string().trim().min(1).max(40),
    aliases: z.array(z.string().max(40)).max(10),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    radiusM: z.number().int().min(50).max(5000),
  })
  .partial();

export const PATCH = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await apiUserOrDevice(req);
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad place");
  const p = await updatePlace(user, (await ctx.params).id, parsed.data);
  return Response.json({ place: { id: p.id, name: p.name, aliases: p.aliases, lat: p.lat, lng: p.lng, radiusM: p.radiusM } });
});

export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await apiUserOrDevice(req);
  return Response.json(await deletePlace(user, (await ctx.params).id));
});
