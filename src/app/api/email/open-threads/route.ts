import { scriptOwner } from "@/lib/google/owner";
import { route } from "@/lib/session";
import { openEmailThreads } from "@/lib/suggest/ingest";

/** Apps Script <- Gmail thread ids of Matt's open email-derived items. The script only sends replies in these threads. */
export const GET = route(async (req: Request) => {
  const user = await scriptOwner(req);
  return Response.json(await openEmailThreads(user));
});
