import { prisma } from "../db";
import { HttpError } from "../http";
import { isAllowed, ownerEmail } from "../env";
import { scriptTokenOk } from "./token";

/** The Apps Script acts only as the owner. Bad token -> 401; owner not signed up yet -> 409. */
export async function scriptOwner(req: Request) {
  if (!scriptTokenOk(req.headers.get("authorization"))) throw new HttpError(401, "Bad token");
  const email = ownerEmail();
  const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
  if (!user || user.role !== "owner" || !isAllowed(user.email)) throw new HttpError(409, "Owner has not signed in to Memento yet");
  return user;
}
