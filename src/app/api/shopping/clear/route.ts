import { z } from "zod";
import { clearTickedShopping } from "@/lib/items";
import { apiUser, route } from "@/lib/session";

const Body = z.object({ store: z.string().max(40).nullish() });

/** Shopping view: "Clear ticked" (optionally only for the store being filtered). */
export const POST = route(async (req: Request) => {
  const user = await apiUser();
  const b = Body.safeParse(await req.json().catch(() => ({})));
  return Response.json({ cleared: await clearTickedShopping(user.id, b.success ? b.data.store : null) });
});
