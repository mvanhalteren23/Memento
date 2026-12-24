import { z } from "zod";
import { todayFocus } from "@/lib/android/focus";
import { deviceUser } from "@/lib/devices";
import { markDone, snooze } from "@/lib/items";
import { HttpError, route } from "@/lib/session";

const Body = z.object({ action: z.enum(["done", "snooze_15m", "snooze"]), itemId: z.string().max(40).optional() });

/**
 * The watch's Done and Snooze buttons: they act on the current focus item. If the watch says which
 * item it was showing, and that isn't the focus any more, nothing happens and it gets the new focus.
 */
export const POST = route(async (req: Request) => {
  const { user } = await deviceUser(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad action");
  const { action, itemId } = parsed.data;
  const { focus } = await todayFocus(user.id);
  if (focus && (!itemId || itemId === focus.id)) {
    if (action === "done") await markDone(user, focus.id);
    else await snooze(user, focus.id, action === "snooze_15m" ? 15 : 60);
  }
  return Response.json(await todayFocus(user.id), { headers: { "cache-control": "no-store" } });
});
