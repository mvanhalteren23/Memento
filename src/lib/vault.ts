import { Prisma } from "@prisma/client";
import { aiRerank } from "./ai";
import { prisma } from "./db";
import { itemInclude } from "./items";
import { formatDay } from "./time";
import { visibleTo } from "./visibility";

/** Entries Claude looks through per search: word matches first, then the newest others. */
const TEXT_LIMIT = 40;
const POOL = 120;

/**
 * Search everything: to-dos, follow-ups, ideas and notes, finished ones included ("did I already
 * do that?"). Postgres finds word matches; Claude then picks by meaning from those plus recent
 * entries, so a search still works when none of the words are the same.
 */
export async function searchEverything(userId: string, q: string, rank: typeof aiRerank | null = process.env.ANTHROPIC_API_KEY ? aiRerank : null) {
  const query = q.trim().slice(0, 200);
  if (!query) return [];
  // OR the words together so loose phrasing still finds candidates; prefix-match each word.
  const words = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  let textIds: string[] = [];
  if (words.length) {
    const tsq = words.map((w) => `${w}:*`).join(" | ");
    const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM "Item"
      WHERE status <> 'dropped'
        AND ("ownerId" = ${userId} OR "assigneeId" = ${userId} OR visibility = 'shared_home')
        AND search @@ to_tsquery('english', ${tsq})
      ORDER BY ts_rank(search, to_tsquery('english', ${tsq})) DESC, "createdAt" DESC
      LIMIT ${TEXT_LIMIT}`);
    textIds = rows.map((r) => r.id);
  }
  const recentIds = rank
    ? (
        await prisma.item.findMany({
          where: { AND: [visibleTo(userId), { status: { not: "dropped" }, shopping: false, id: { notIn: textIds } }] },
          orderBy: { createdAt: "desc" },
          select: { id: true },
          take: POOL - textIds.length,
        })
      ).map((r) => r.id)
    : [];
  // Second guard: the result set is re-read through visibleTo.
  const items = await prisma.item.findMany({ where: { AND: [visibleTo(userId), { id: { in: [...textIds, ...recentIds] } }] }, include: itemInclude });
  const byId = new Map(items.map((i) => [i.id, i]));
  const pool = [...textIds, ...recentIds].filter((id) => byId.has(id));
  let order = pool.filter((id) => textIds.includes(id));
  if (rank && pool.length) {
    try {
      const docs = pool.map((id) => {
        const i = byId.get(id)!;
        return { id, text: `[${i.kind}${i.status === "done" ? ", done" : ""}, ${formatDay(i.createdAt)}] ${i.title}${i.person ? ` (${i.person})` : ""}${i.body && i.body !== i.title ? ` - ${i.body}` : ""}` };
      });
      const ranked = await rank(query, docs);
      // The AI's order first, then a few word matches it skipped (all of them if it found nothing).
      const rest = order.filter((id) => !ranked.includes(id));
      order = [...ranked, ...(ranked.length ? rest.slice(0, 5) : rest)];
    } catch (e) {
      console.error("search ranking failed; keeping word matches", e);
    }
  }
  return order.map((id) => byId.get(id)!).filter(Boolean).slice(0, 40);
}
