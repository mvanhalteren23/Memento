import { deviceUser } from "@/lib/devices";
import { route } from "@/lib/session";
import { namesForPartner } from "@/lib/suggest/messages-ingest";

/**
 * The app checks its new token here right after linking ("Connected as Matt"). The owner's phone
 * also gets Naomi's contact names, used only to upload her texts sooner (the server still decides).
 */
export const GET = route(async (req: Request) => {
  const { user } = await deviceUser(req);
  const owner = user.role === "owner";
  return Response.json({
    name: user.name,
    role: user.role,
    canSendMessages: owner,
    partnerNames: owner ? (await namesForPartner(user)).names : [],
  });
});
