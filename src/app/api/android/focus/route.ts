import { todayFocus } from "@/lib/android/focus";
import { deviceUser } from "@/lib/devices";
import { route } from "@/lib/session";

/** Home-screen widget: the current Today focus item. The app calls this at most every 30 minutes. */
export const GET = route(async (req: Request) => {
  const { user } = await deviceUser(req);
  return Response.json(await todayFocus(user.id), { headers: { "cache-control": "no-store" } });
});
