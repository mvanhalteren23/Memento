import { z } from "zod";
import { captureAndSort } from "@/lib/capture-flow";
import { todayFocus } from "@/lib/android/focus";
import { apiUserOrDevice, HttpError, otherUsers, route } from "@/lib/session";

/** Sorting runs after the answer; a few minutes of dictation can take a while. */
export const maxDuration = 60;

const Body = z.object({
  clientId: z.string().min(1).max(100),
  text: z.string().min(1).max(10_000),
  source: z.enum(["phone", "voice", "share", "watch"]).default("phone"),
  forUserId: z.string().nullish(),
  shared: z.boolean().optional(),
  context: z.record(z.unknown()).nullish(),
  capturedAt: z.string().datetime().optional(), // offline captures keep their original time
});

/** Quick add, share, offline queue - and the Android app (device token; same pipeline, same clientId dedupe). */
export const POST = route(async (req: Request) => {
  const { user, via } = await apiUserOrDevice(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad capture");
  const b = parsed.data;
  if (b.forUserId) {
    const others = await otherUsers(user.id);
    if (!others.some((o) => o.id === b.forUserId)) throw new HttpError(400, "Unknown person");
  }
  const { capture, created } = await captureAndSort(
    {
      userId: user.id,
      clientId: b.clientId,
      rawText: b.text,
      source: b.source,
      forUserId: b.forUserId ?? null,
      shared: b.shared,
      context: via === "device" ? { ...(b.context ?? {}), via: "android" } : (b.context ?? null),
    },
    user.name,
    b.capturedAt ? new Date(b.capturedAt) : undefined,
  );
  // The Android widget refreshes from this answer, since the database is awake anyway.
  const extra = via === "device" ? await todayFocus(user.id) : {};
  return Response.json({ id: capture.id, created, ...extra }, { status: created ? 201 : 200 });
});
