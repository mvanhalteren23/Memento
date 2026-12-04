import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiUser, HttpError, route } from "@/lib/session";

const Body = z.object({ name: z.string().min(1).max(60), area: z.enum(["work", "home"]) });

export const GET = route(async () => {
  const user = await apiUser();
  return Response.json({ projects: await prisma.project.findMany({ where: { ownerId: user.id }, orderBy: { name: "asc" } }) });
});

export const POST = route(async (req: Request) => {
  const user = await apiUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad project");
  const project = await prisma.project.upsert({
    where: { ownerId_name: { ownerId: user.id, name: parsed.data.name } },
    update: { area: parsed.data.area },
    create: { ownerId: user.id, ...parsed.data },
  });
  return Response.json({ project });
});
