import { apiUser, route } from "@/lib/session";
import { searchEverything } from "@/lib/vault";

export const GET = route(async (req: Request) => {
  const user = await apiUser();
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return Response.json({ items: await searchEverything(user.id, q) });
});
