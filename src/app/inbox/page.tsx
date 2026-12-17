import { ListClient } from "@/components/ListClient";
import { Suggestions } from "@/components/Suggestions";
import { closeHintIds, pendingSuggestions } from "@/lib/suggest/decide";
import { listItems } from "@/lib/items";
import { pageData } from "@/lib/page-data";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const user = await requireUser();
  // My inbox: my own items and anything assigned to me (shared Home items live on the Home tab).
  const [rawItems, extras, suggestions, hints] = await Promise.all([
    // Waiting-on items live on Today ("Waiting on"); shopping lives on Home → Shopping.
    listItems(user.id, { status: "inbox", kind: { not: "waiting" }, shopping: false, OR: [{ visibility: "private" }, { assigneeId: user.id }] }),
    pageData(user.id),
    user.role === "owner" ? pendingSuggestions(user.id) : Promise.resolve([]),
    user.role === "owner" ? closeHintIds(user.id) : Promise.resolve(new Set<string>()),
  ]);
  const items = rawItems.map((i) => ({ ...i, closeHint: hints.has(i.id) }));
  return (
    <main>
      <h1>Inbox</h1>
      <Suggestions items={suggestions} />
      {suggestions.length > 0 && <h2>Inbox</h2>}
      <ListClient items={items} meId={user.id} {...extras} groupByKind todayButton empty="Nothing here. Tap + to add something." />
    </main>
  );
}
