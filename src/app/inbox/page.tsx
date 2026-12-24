import Link from "next/link";
import { after } from "next/server";
import { ListClient } from "@/components/ListClient";
import { Suggestions } from "@/components/Suggestions";
import { retryUnsorted } from "@/lib/capture-flow";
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
  // Anything the AI missed gets another try now (the database is awake anyway).
  after(() => retryUnsorted({ userId: user.id }, { take: 5, until: Date.now() + 20_000 }).then(() => {}, (e) => console.error("re-sort failed", e)));
  const items = rawItems.map((i) => ({ ...i, closeHint: hints.has(i.id) }));
  return (
    <main>
      <div className="head">
        <h1>Inbox</h1>
        <Link href="/vault?find=1" className="chip find" aria-label="Search everything">
          Search
        </Link>
      </div>
      <Suggestions items={suggestions} />
      <ListClient items={items} meId={user.id} {...extras} groupByKind todayButton empty="Nothing here. Tap + to add something." />
    </main>
  );
}
