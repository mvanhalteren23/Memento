import { pushToUser } from "@/lib/push";
import { apiUser, route } from "@/lib/session";

/** Settings -> "Send a test notification". */
export const POST = route(async () => {
  const user = await apiUser();
  const sent = await pushToUser(user.id, { title: "Memento test", body: "Notifications work on this device.", url: "/settings", tag: "test" });
  return Response.json({ sent });
});
