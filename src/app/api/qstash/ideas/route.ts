import { pickIdeasToResurface } from "@/lib/daily";
import { pushToUser } from "@/lib/push";
import { verifyQstash } from "@/lib/qstash";

/** Sunday 09:00: three older ideas, one notification. */
export async function POST(req: Request) {
  const body = await verifyQstash(req);
  if (!body) return new Response("bad signature", { status: 401 });
  const userId = String(body.userId);
  const ideas = await pickIdeasToResurface(userId);
  if (!ideas.length) return Response.json({ skipped: "no ideas" });
  const sent = await pushToUser(userId, {
    title: "3 ideas from your vault",
    body: ideas.map((i) => i.title).join(" · "),
    url: `/vault?ids=${ideas.map((i) => i.id).join(",")}`,
    tag: "ideas",
  });
  return Response.json({ sent });
}
