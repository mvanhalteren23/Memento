import { ListClient } from "@/components/ListClient";
import { listItems } from "@/lib/items";
import { pageData } from "@/lib/page-data";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const user = await requireUser();
  // My inbox: my own items and anything assigned to me (shared Home items live on the Home tab).
  const [items, extras] = await Promise.all([
    listItems(user.id, { status: "inbox", OR: [{ visibility: "private" }, { assigneeId: user.id }] }),
    pageData(user.id),
  ]);
  return (
    <main>
      <h1>Inbox</h1>
      <ListClient items={items} meId={user.id} {...extras} groupByKind empty="Nothing here. Tap + to add something." />
    </main>
  );
}
