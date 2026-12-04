import { apiUser, route } from "@/lib/session";
import { searchVault } from "@/lib/vault";

export const GET = route(async (req: Request) => {
  const user = await apiUser();
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return Response.json({ items: await searchVault(user.id, q) });
});
