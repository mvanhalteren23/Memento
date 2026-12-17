"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, buzz } from "@/components/api";
import { whenLabel } from "@/components/format";
import type { UIItem } from "@/components/types";

/** Breakfast review: keep / swap / drop each pick, add from inbox, save. Under a minute. */
export function ReviewClient({
  today,
  inbox,
  meId,
  suggestions = 0,
  looksDone = 0,
  stillWaiting = [],
}: {
  stillWaiting?: { id: string; line: string }[];
  today: UIItem[];
  inbox: UIItem[];
  meId: string;
  suggestions?: number;
  looksDone?: number;
}) {
  const [list, setList] = useState<UIItem[]>(today);
  const [drawer, setDrawer] = useState<{ replace?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const available = inbox.filter((i) => !list.some((l) => l.id === i.id));

  function drop(id: string) {
    setList((l) => l.filter((x) => x.id !== id));
  }
  function add(item: UIItem) {
    setList((l) => {
      if (drawer?.replace) return l.map((x) => (x.id === drawer.replace ? item : x));
      return [...l, item];
    });
    setDrawer(null);
  }
  async function save() {
    setSaving(true);
    await api("/api/today/review", { method: "POST", json: { ids: list.map((i) => i.id), nudged: stillWaiting.map((w) => w.id) } });
    buzz(40);
    router.push("/");
    router.refresh();
  }

  return (
    <main>
      <h1>Your list for today</h1>
      {suggestions > 0 && (
        <Link href="/inbox" className="banner" style={{ display: "block", textDecoration: "none" }}>
          {suggestions} suggestion{suggestions === 1 ? "" : "s"} waiting
          {looksDone > 0 ? ` (${looksDone} look${looksDone === 1 ? "s" : ""} done)` : ""} →
        </Link>
      )}
      {stillWaiting.length > 0 && (
        <section aria-label="Still waiting" style={{ marginBottom: 16 }}>
          {stillWaiting.map((w) => (
            <p key={w.id} className="muted" style={{ margin: "4px 0" }}>
              {w.line}
            </p>
          ))}
        </section>
      )}
      <div className="list">
        {list.map((i) => (
          <div key={i.id} className="row" style={{ flexWrap: "wrap" }}>
            <div className="grow">
              <div className="t">{i.title}</div>
              <div className="meta">
                {i.todayReason && <span>{i.todayReason}</span>}
                {whenLabel(i.dueAt, i.remindAt) && <span>{whenLabel(i.dueAt, i.remindAt)}</span>}
                {i.owner && i.owner.id !== meId && <span className="tag">from {i.owner.name}</span>}
              </div>
            </div>
            <div className="chips">
              <button className="chip on" aria-label="Keep">
                Keep
              </button>
              <button className="chip" onClick={() => setDrawer({ replace: i.id })}>
                Swap
              </button>
              <button className="chip" onClick={() => drop(i.id)}>
                Drop
              </button>
            </div>
          </div>
        ))}
        {list.length === 0 && <p className="empty">Nothing yet. Add a couple from your inbox.</p>}
      </div>
      <div className="qa-actions" style={{ marginTop: 16 }}>
        <button className="btn" onClick={() => setDrawer({})}>
          Add from inbox
        </button>
        <button className="btn primary send" onClick={save} disabled={saving}>
          Looks good
        </button>
      </div>

      {drawer && (
        <>
          <div className="sheet-back" onClick={() => setDrawer(null)} />
          <div className="sheet" role="dialog" aria-label="Add from inbox">
            <h2 style={{ marginTop: 0 }}>{drawer.replace ? "Swap for…" : "Add from inbox"}</h2>
            <div className="list">
              {available.map((i) => (
                <button key={i.id} className="row" style={{ textAlign: "left" }} onClick={() => add(i)}>
                  <div className="grow">
                    <div className="t">{i.title}</div>
                    <div className="meta">{i.person && <span>{i.person}</span>}</div>
                  </div>
                </button>
              ))}
              {available.length === 0 && <p className="empty">Inbox is empty.</p>}
            </div>
          </div>
        </>
      )}
    </main>
  );
}
