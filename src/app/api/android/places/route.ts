import { deviceUser } from "@/lib/devices";
import { geofencesFor } from "@/lib/places-db";
import { route } from "@/lib/session";

/**
 * The phone's geofence list: saved places that have open reminders (max 100), with their items.
 * Called after a capture (the database is awake anyway), when the app opens, and once a day.
 */
export const GET = route(async (req: Request) => {
  const { user } = await deviceUser(req);
  return Response.json({ places: await geofencesFor(user.id) }, { headers: { "cache-control": "no-store" } });
});
