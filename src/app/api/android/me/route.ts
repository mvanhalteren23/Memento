import { deviceUser } from "@/lib/devices";
import { route } from "@/lib/session";

/** The app checks its new token here right after linking ("Linked as Matt"). */
export const GET = route(async (req: Request) => {
  const { user } = await deviceUser(req);
  return Response.json({ name: user.name, role: user.role, canSendMessages: user.role === "owner" });
});
