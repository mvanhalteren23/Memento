import { listItems } from "@/lib/items";
import { apiUser, route } from "@/lib/session";

export const GET = route(async (req: Request) => {
  const user = await apiUser();
  const view = new URL(req.url).searchParams.get("view") ?? "inbox";
  const where =
    view === "home"
      ? { visibility: "shared_home" as const, status: { in: ["inbox" as const, "today" as const] } }
      : view === "ideas"
        ? { kind: { in: ["idea" as const, "note" as const] }, status: { not: "dropped" as const } }
        : { status: "inbox" as const, OR: [{ visibility: "private" as const }, { assigneeId: user.id }] };
  return Response.json({ items: await listItems(user.id, where) });
});
