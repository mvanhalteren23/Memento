import { ListClient } from "@/components/ListClient";
import { listItems } from "@/lib/items";
import { pageData } from "@/lib/page-data";
import { requireUser } from "@/lib/session";
import { HomeAdd } from "./home-add";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await requireUser();
  const since = new Date(Date.now() - 2 * 86400e3);
  const [open, done, extras] = await Promise.all([
    listItems(user.id, { visibility: "shared_home", status: { in: ["inbox", "today"] } }),
    listItems(user.id, { visibility: "shared_home", status: "done", doneAt: { gte: since } }, [{ doneAt: "desc" }]),
    pageData(user.id),
  ]);
  return (
    <main>
      <h1>Home list</h1>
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
