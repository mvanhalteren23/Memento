import { listItems } from "@/lib/items";
import { pageData } from "@/lib/page-data";
import { requireUser } from "@/lib/session";
import { VaultClient } from "./vault-client";

export const dynamic = "force-dynamic";

export default async function VaultPage({ searchParams }: { searchParams: Promise<{ ids?: string; find?: string }> }) {
  const user = await requireUser();
  const { ids, find } = await searchParams;
  const [items, extras] = await Promise.all([
    listItems(user.id, { kind: { in: ["idea", "note"] }, status: { in: ["inbox", "today"] } }),
    pageData(user.id),
  ]);
  const highlight = ids ? ids.split(",") : [];
  return <VaultClient items={items} meId={user.id} highlight={highlight} find={find === "1"} {...extras} />;
}
