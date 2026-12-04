import { prisma } from "./db";
import { otherUsers } from "./session";

/** Shared bits every screen needs: the other household member(s) and the user's projects. */
export async function pageData(userId: string) {
  const [people, projects] = await Promise.all([
    otherUsers(userId).then((us) => us.map((u) => ({ id: u.id, name: u.name }))),
    prisma.project.findMany({ where: { ownerId: userId }, orderBy: { name: "asc" }, select: { id: true, name: true, area: true } }),
  ]);
  return { people, projects };
}
