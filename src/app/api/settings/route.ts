import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiUser, HttpError, route } from "@/lib/session";

const Patch = z
  .object({
    todayDraftEnabled: z.boolean(),
    todayDraftSize: z.number().int().min(1).max(12),
    remindersEnabled: z.boolean(),
    name: z.string().min(1).max(40),
    // Google sync switches: owner only.
    emailSyncEnabled: z.boolean(),
    calendarSyncEnabled: z.boolean(),
  })
  .partial();

export const GET = route(async () => {
  const user = await apiUser();
  return Response.json({ user });
});

export const PATCH = route(async (req: Request) => {
  const user = await apiUser();
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad settings");
  if (user.role !== "owner" && (parsed.data.emailSyncEnabled !== undefined || parsed.data.calendarSyncEnabled !== undefined)) {
    throw new HttpError(403, "Owner only");
  }
  return Response.json({ user: await prisma.user.update({ where: { id: user.id }, data: parsed.data }) });
});
