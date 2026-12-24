import { z } from "zod";
import { listPlaces, savePlace } from "@/lib/places-db";
import { apiUserOrDevice, HttpError, route } from "@/lib/session";

const Body = z.object({
  name: z.string().trim().min(1).max(40),
  aliases: z.array(z.string().max(40)).max(10).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusM: z.number().int().min(50).max(5000).optional(),
});

/** Saved places: web Settings (browser location) or the phone ("Save current location as…"). */
export const GET = route(async (req: Request) => {
  const { user } = await apiUserOrDevice(req);
  return Response.json({ places: await listPlaces(user.id) });
});

export const POST = route(async (req: Request) => {
  const { user } = await apiUserOrDevice(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad place");
  const p = await savePlace(user, parsed.data);
  return Response.json({ place: { id: p.id, name: p.name, aliases: p.aliases, lat: p.lat, lng: p.lng, radiusM: p.radiusM } });
});
