import { z } from "zod";
import type { Source } from "@/lib/capture";
import { captureAndSort } from "@/lib/capture-flow";
import { todayFocus } from "@/lib/android/focus";
import { apiUserOrDevice, HttpError, otherUsers, route } from "@/lib/session";

/** Sorting runs after the answer; a few minutes of dictation can take a while. */
export const maxDuration = 60;

const KNOWN = new Set(["phone", "voice", "share", "watch"]);

const Body = z.object({
  clientId: z.string().min(1).max(100),
  text: z.string().min(1).max(10_000),
  // An unknown label must never cost a capture: the watch app sent "amazfit_balance", got a 400, and
  // the text was lost. Anything unrecognised is filed as "watch" or "phone".
  source: z
    .string()
    .max(60)
    .default("phone")
    // Android app 1.0.12 and older sends every Zepp notification (steps, sleep…) under this label.
    // Still refused, so they can't flood the Inbox; newer versions only send "todo: …" and say "watch".
    .refine((s) => s !== "amazfit_zepp_flow")
    .transform((s) => (KNOWN.has(s) ? s : /amazfit|zepp|watch/i.test(s) ? "watch" : "phone") as Source),
  forUserId: z.string().nullish(),
  shared: z.boolean().optional(),
  context: z.record(z.unknown()).nullish(),
  capturedAt: z.string().datetime({ offset: true }).optional().catch(undefined), // offline captures keep their original time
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
