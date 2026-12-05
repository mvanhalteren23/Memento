import { z } from "zod";
import { createDevice, listDevices } from "@/lib/devices";
import { androidPackage } from "@/lib/android/assetlinks";
import { appUrl } from "@/lib/env";
import { apiUser, HttpError, route } from "@/lib/session";

/** Linked Android phones for the signed-in user. */
export const GET = route(async () => {
  const user = await apiUser();
  return Response.json({ devices: await listDevices(user.id) });
});

const Body = z.object({ name: z.string().max(60).optional() });

/**
 * "Connect Android app": makes a new device token and returns it ONCE, inside the deep link
 * that hands it to the app. Only its hash is stored.
 */
export const POST = route(async (req: Request) => {
  const user = await apiUser();
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, "Bad name");
  const { device, token } = await createDevice(user, parsed.data.name ?? "Android phone");
  const pkg = androidPackage();
  // memento://link?token=… opens the app's link screen. In Chrome an intent: URL does the same and
  // falls back to Settings when the app isn't installed.
  const deepLink = `memento://link?token=${encodeURIComponent(token)}`;
  const intentLink = `intent://link?token=${encodeURIComponent(token)}#Intent;scheme=memento;${pkg ? `package=${pkg};` : ""}S.browser_fallback_url=${encodeURIComponent(`${appUrl()}/settings?android=missing`)};end`;
  return Response.json({ device, deepLink, intentLink }, { status: 201, headers: { "cache-control": "no-store" } });
});
