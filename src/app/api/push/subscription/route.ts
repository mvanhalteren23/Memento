import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiUser, HttpError, route } from "@/lib/session";

const Sub = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string(), auth: z.string() }),
  device: z.string().max(200).optional(),
});

export const GET = route(async () => Response.json({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null }));

export const POST = route(async (req: Request) => {
  const user = await apiUser();
  const parsed = Sub.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad subscription");
  const s = parsed.data;
  await prisma.pushSubscription.upsert({
    where: { endpoint: s.endpoint },
    update: { userId: user.id, p256dh: s.keys.p256dh, auth: s.keys.auth, device: s.device },
    create: { userId: user.id, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, device: s.device },
  });
  return Response.json({ ok: true });
});

export const DELETE = route(async (req: Request) => {
  const user = await apiUser();
  const { endpoint } = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: user.id } });
  return Response.json({ ok: true });
});
