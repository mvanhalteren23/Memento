import { prisma } from "@/lib/db";
import { pushToUser } from "@/lib/push";
import { verifyQstash } from "@/lib/qstash";
import { keyToDbDate } from "@/lib/time";

/** 07:00 Pacific: "Your list is ready". Sent once per user per day. */
export async function POST(req: Request) {
  const body = await verifyQstash(req);
  if (!body) return new Response("bad signature", { status: 401 });
  const userId = String(body.userId);
  const date = keyToDbDate(String(body.date));
  const claimed = await prisma.draftRun.updateMany({ where: { userId, date, notifiedAt: null }, data: { notifiedAt: new Date() } });
  if (claimed.count === 0) return Response.json({ skipped: "already sent" });
  const count = await prisma.item.count({ where: { status: "today", OR: [{ assigneeId: userId }, { assigneeId: null, ownerId: userId }] } });
  const sent = await pushToUser(userId, {
    title: "Your list is ready",
    body: count ? `${count} things for today. Take a minute to look it over.` : "Nothing planned yet. Add a couple from your inbox?",
    url: "/review",
    tag: "morning",
  });
  return Response.json({ sent });
}
