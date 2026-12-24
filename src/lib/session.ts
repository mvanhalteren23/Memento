import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "./db";
import { deviceUser, hasBearer } from "./devices";
import { isAllowed } from "./env";
import { HttpError } from "./http";

/**
 * The signed-in user, re-checked against the allowlist on every request (so removal is immediate).
 * cache(): the layout and the page share one lookup per request.
 */
export const currentUser = cache(async () => {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return null;
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || !isAllowed(user.email)) return null;
  return user;
});

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return user;
}

export { HttpError };

export async function apiUser() {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Not signed in");
  return user;
}

/**
 * A browser session, or a linked Android phone ("Authorization: Bearer mdt1_…").
 * A request with any bearer token is treated as a device and never falls back to cookies.
 */
export async function apiUserOrDevice(req: Request) {
  if (hasBearer(req)) return { ...(await deviceUser(req)), via: "device" as const };
  return { user: await apiUser(), deviceId: null, via: "session" as const };
}

/** Wrap a route handler: turns HttpError into a JSON response. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}

/** Everyone else on the allowlist (for the "For Naomi" / "For Matt" toggle). */
export const otherUsers = cache(async (userId: string) => {
  const users = await prisma.user.findMany({ where: { id: { not: userId } }, orderBy: { createdAt: "asc" } });
  return users.filter((u) => isAllowed(u.email));
});
