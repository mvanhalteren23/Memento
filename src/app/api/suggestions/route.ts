import { apiUser, route } from "@/lib/session";
import { pendingSuggestions } from "@/lib/suggest/decide";

/** Pending suggestions for the signed-in user (only the owner ever has any). */
export const GET = route(async () => {
  const user = await apiUser();
  return Response.json({ suggestions: await pendingSuggestions(user.id) });
});
