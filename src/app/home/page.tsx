import Link from "next/link";
import { ListClient } from "@/components/ListClient";
import { listItems, shoppingItems } from "@/lib/items";
import { pageData } from "@/lib/page-data";
import { requireUser } from "@/lib/session";
import { HomeAdd } from "./home-add";
import { ShoppingClient } from "./shopping-client";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await requireUser();
  const view = (await searchParams).view === "shopping" ? "shopping" : "list";
  const tabs = (
    <div className="chips tabs" role="tablist" aria-label="Home list views">
      <Link role="tab" aria-selected={view === "list"} className={`chip big ${view === "list" ? "on" : ""}`} href="/home">
        To-dos
      </Link>
      <Link role="tab" aria-selected={view === "shopping"} className={`chip big ${view === "shopping" ? "on" : ""}`} href="/home?view=shopping">
        🛒 Shopping
      </Link>
    </div>
  );

  if (view === "shopping") {
    const [items, extras] = await Promise.all([shoppingItems(user.id), pageData(user.id)]);
    return (
      <main>
        <h1>Home list</h1>
        {tabs}
        <ShoppingClient items={items} meId={user.id} {...extras} />
      </main>
    );
  }

  const since = new Date(Date.now() - 2 * 86400e3);
  const [open, done, extras] = await Promise.all([
    listItems(user.id, { visibility: "shared_home", shopping: false, status: { in: ["inbox", "today"] } }),
    listItems(user.id, { visibility: "shared_home", shopping: false, status: "done", doneAt: { gte: since } }, [{ doneAt: "desc" }]),
    pageData(user.id),
  ]);
  return (
    <main>
      <h1>Home list</h1>
      {tabs}
      <HomeAdd />
      <ListClient items={open} meId={user.id} {...extras} empty="The shared list is empty." />
      {done.length > 0 && (
        <>
          <h2>Recently done</h2>
          <ListClient items={done} meId={user.id} {...extras} empty="" />
        </>
      )}
    </main>
  );
}
