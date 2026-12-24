"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, buzz, newClientId, submitCapture } from "@/components/api";
import { ItemSheet } from "@/components/ItemSheet";
import { useToast } from "@/components/Toast";
import type { Person, ProjectRef, UIItem } from "@/components/types";
import { AISLE_LABEL, groupByAisle, guessAisle, shoppingKey, shoppingTitle, splitStore, withQty } from "@/lib/shopping";

const STORE_KEY = "memento.shopping.store";

/**
 * Shopping view of the shared Home list: grouped by aisle, big tap-to-tick rows, ticked rows
 * sink and fade, "Clear ticked", a store filter, and a quick add that stays open.
 */
export function ShoppingClient({ items, meId, people, projects }: { items: UIItem[]; meId: string; people: Person[]; projects: ProjectRef[] }) {
  const [list, setList] = useState(items);
  const [text, setText] = useState("");
  const [store, setStore] = useState<string | null>(null);
  const [edit, setEdit] = useState<UIItem | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();
  const toast = useToast();
  useEffect(() => setList(items), [items]);
  useEffect(() => {
    try {
      setStore(localStorage.getItem(STORE_KEY));
    } catch {}
  }, []);

  const stores = useMemo(() => [...new Set(list.map((i) => i.store).filter((s): s is string => !!s))].sort(), [list]);
  const shown = store ? list.filter((i) => !i.store || i.store === store) : list;
  const groups = groupByAisle(shown.map((i) => ({ ...i, aisle: i.aisle ?? null })));
  const ticked = shown.filter((i) => i.status === "done").length;

  function refreshSoon() {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => router.refresh(), 1500);
  }
  function pickStore(s: string | null) {
    setStore(s);
    try {
      if (s) localStorage.setItem(STORE_KEY, s);
      else localStorage.removeItem(STORE_KEY);
    } catch {}
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const raw = text.trim();
    if (!raw) return;
    setText("");
    inputRef.current?.focus(); // stays open for the next one
    const { item, store: st } = splitStore(raw);
    const title = shoppingTitle(item);
    const key = shoppingKey(title);
    const dup = list.find((i) => i.status !== "done" && shoppingKey(i.title) === key);
    if (dup) {
      setList((l) => l.map((i) => (i.id === dup.id ? { ...i, qty: (i.qty ?? 1) + 1 } : i)));
    } else {
      const tmp: UIItem = {
        id: `tmp-${newClientId()}`, title, body: null, kind: "todo", area: "home", status: "inbox", person: null, needsCheck: true, visibility: "shared_home",
        dueAt: null, remindAt: null, todayReason: null, ownerId: meId, assigneeId: null, createdAt: new Date().toISOString(),
        shopping: true, aisle: guessAisle(title), store: st ?? store, qty: 1,
      };
      setList((l) => [...l, tmp]);
    }
    buzz(15);
    const withStore = store && !st ? `${raw} at ${store}` : raw;
    const r = await submitCapture({ clientId: newClientId(), text: withStore, source: "phone", shared: true, context: { shopping: true }, capturedAt: new Date().toISOString() });
    if (r === "queued") toast("Saved offline, will sync");
    refreshSoon();
  }

  async function toggle(i: UIItem) {
    if (i.id.startsWith("tmp-")) return;
    buzz(20);
    const done = i.status === "done";
    setList((l) => l.map((x) => (x.id === i.id ? { ...x, status: done ? "inbox" : "done" } : x)));
    try {
      if (done) await api(`/api/items/${i.id}`, { method: "PATCH", json: { status: "inbox" } });
      else await api(`/api/items/${i.id}/done`, { method: "POST" });
    } catch {
      toast("Couldn't save that. Try again.");
    }
    refreshSoon();
  }

  async function clearTicked() {
    setList((l) => l.filter((i) => i.status !== "done" || (store && i.store !== store && !!i.store)));
    try {
      await api("/api/shopping/clear", { method: "POST", json: { store } });
      buzz(30);
    } catch {
      toast("Couldn't clear those. Try again in a moment.");
    }
    router.refresh();
  }

  return (
    <>
      <form className="search shop-add" onSubmit={add}>
        <input
          ref={inputRef}
          className="input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={store ? `Add for ${store}…` : "Add milk, dog food…"}
          enterKeyHint="enter"
          autoComplete="off"
          aria-label="Add to shopping"
        />
        <button className="btn primary">Add</button>
      </form>

      {stores.length > 0 && (
        <div className="chips" aria-label="Store">
          <button className={`chip ${!store ? "on" : ""}`} onClick={() => pickStore(null)}>
            All stores
          </button>
          {stores.map((s) => (
            <button key={s} className={`chip ${store === s ? "on" : ""}`} onClick={() => pickStore(store === s ? null : s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {store && <p className="muted small">Showing {store} and anything with no store.</p>}

      {shown.length === 0 && <p className="empty">Nothing to buy. Add something above.</p>}
      {groups.map((g) => (
        <section key={g.aisle}>
          <h2>{AISLE_LABEL[g.aisle]}</h2>
          <div className="list">
            {g.items.map((i) => (
              <div key={i.id} className={`row shop ${i.status === "done" ? "ticked" : ""}`}>
                <button className="shop-tap" onClick={() => toggle(i)} aria-pressed={i.status === "done"} aria-label={`${i.status === "done" ? "Untick" : "Tick"} ${i.title}`}>
                  <span className={`check ${i.status === "done" ? "on" : ""}`} aria-hidden />
                  <span className="grow">
                    <span className="t">{withQty(i.title, i.qty ?? 1)}</span>
                    <span className="meta">
                      {i.store && <span className="tag">{i.store}</span>}
                      {i.fromName && <span className="tag">from {i.fromName}</span>}
                      {i.owner && i.owner.id !== meId && !i.fromName && <span>added by {i.owner.name}</span>}
                    </span>
                  </span>
                </button>
                {!i.id.startsWith("tmp-") && (
                  <button className="chip" aria-label={`Edit ${i.title}`} onClick={() => setEdit(i)}>
                    ⋯
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
      {ticked > 0 && (
        <button className="btn" style={{ marginTop: 20, width: "100%" }} onClick={clearTicked}>
          Clear ticked ({ticked})
        </button>
      )}
      {edit && <ItemSheet item={edit} meId={meId} people={people} projects={projects} onClose={() => setEdit(null)} onChanged={() => router.refresh()} />}
    </>
  );
}
