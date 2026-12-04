import { Prisma } from "@prisma/client";
import { aiRerank } from "./ai";
import { prisma } from "./db";
import { itemInclude } from "./items";
import { visibleTo } from "./visibility";

/** Postgres full-text search for the top ~30, then Claude reranks by meaning. */
export async function searchVault(userId: string, q: string) {
  const query = q.trim().slice(0, 200);
  if (!query) return [];
  // OR the words together so loose phrasing still finds candidates; prefix-match each word.
  const words = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  if (!words.length) return [];
  const tsq = words.map((w) => `${w}:*`).join(" | ");
  const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM "Item"
    WHERE kind IN ('idea','note')
      AND status <> 'dropped'
      AND ("ownerId" = ${userId} OR "assigneeId" = ${userId} OR visibility = 'shared_home')
      AND search @@ to_tsquery('english', ${tsq})
    ORDER BY ts_rank(search, to_tsquery('english', ${tsq})) DESC
    LIMIT 30`);
  const ids = rows.map((r) => r.id);
  // Second guard: the result set is re-read through visibleTo.
  const items = await prisma.item.findMany({ where: { AND: [visibleTo(userId), { id: { in: ids } }] }, include: itemInclude });
  const byId = new Map(items.map((i) => [i.id, i]));
  let order = ids;
  if (items.length > 1 && process.env.ANTHROPIC_API_KEY) {
    try {
      const ranked = await aiRerank(query, items.map((i) => ({ id: i.id, text: `${i.title}. ${i.body ?? ""}` })));
      const known = ranked.filter((id) => byId.has(id));
      if (known.length) order = known;
    } catch (e) {
      console.error("rerank failed; keeping text order", e);
    }
  }
  return order.map((id) => byId.get(id)!).filter(Boolean);
}
