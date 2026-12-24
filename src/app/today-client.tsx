"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, buzz } from "@/components/api";
import { whenLabel } from "@/components/format";
import { EventStrip } from "@/components/EventStrip";
import { ItemRow } from "@/components/ItemRow";
import { ItemSheet } from "@/components/ItemSheet";
import { ListClient } from "@/components/ListClient";
import { useToast } from "@/components/Toast";
import { useItemActions } from "@/components/useItemActions";
import type { Person, ProjectRef, UIItem } from "@/components/types";

type Ev = { id: string; title: string; start: Date | string; end: Date | string; allDay: boolean; location: string | null };

export function TodayClient({
  items,
  meId,
  drafted,
  events = [],
  waiting = [],
  doneToday = [],
  people,
  projects,
}: {
  waiting?: UIItem[];
  doneToday?: UIItem[];
  items: UIItem[];
  meId: string;
  drafted: boolean;
  events?: Ev[];
  people: Person[];
  projects: ProjectRef[];
}) {
  const [list, setList] = useState(items);
  const [open, setOpen] = useState<UIItem | null>(null);
  const [drafting, setDrafting] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const { done, drop } = useItemActions(setList);
  useEffect(() => setList(items), [items]);

  const [focus, ...rest] = list;

  async function saveOrder(next: UIItem[]) {
    try {
      await api("/api/today/order", { method: "PATCH", json: { ids: next.map((x) => x.id) } });
    } catch {
      toast("Couldn't save the order. Try again in a moment.");
    }
  }
  /** Not now: the focus item goes to the end of today's list, no reminder and no fuss. */
  function notNow() {
    const next = [...rest, focus];
    setList(next);
    buzz(15);
    void saveOrder(next);
  }
  async function draftNow() {
    setDrafting(true);
    try {
      await api("/api/today", { method: "POST" });
      router.refresh();
    } catch {
      toast("Couldn't draft the list. Try again in a moment.");
    } finally {
      setDrafting(false);
    }
  }

  // Drag to reorder (touch + mouse) using the handle.
  const dragging = useRef<{ id: string; startY: number } | null>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  function onDragStart(e: React.PointerEvent, id: string) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragging.current = { id, startY: e.clientY };
  }
  function onDragMove(e: React.PointerEvent) {
    const d = dragging.current;
    if (!d || !rowsRef.current) return;
    const rows = [...rowsRef.current.querySelectorAll<HTMLElement>("[data-id]")];
    const target = rows.find((r) => {
      const b = r.getBoundingClientRect();
      return e.clientY >= b.top && e.clientY <= b.bottom;
    });
    const targetId = target?.dataset.id;
    if (!targetId || targetId === d.id) return;
    setList((l) => {
      const next = [...l];
      const from = next.findIndex((x) => x.id === d.id);
      const to = next.findIndex((x) => x.id === targetId);
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }
  async function onDragEnd() {
    if (!dragging.current) return;
    dragging.current = null;
    buzz(10);
    await saveOrder(list);
  }

  return (
    <main>
      <h1>Today</h1>
      <EventStrip events={events} now={new Date()} />
      {!focus && (
        <div className="empty">
          <p>{drafted ? "All clear. Nice." : "No list yet today."}</p>
          <button className="btn primary" onClick={draftNow} disabled={drafting}>
            {drafting ? "Thinking…" : drafted ? "Pick a few more" : "Draft my day"}
          </button>
        </div>
      )}
      {focus && (
        <>
          <section className="card focus" aria-label="Current focus">
            {focus.todayReason && <div className="reason">{focus.todayReason}</div>}
            <button className="title" onClick={() => setOpen(focus)}>
              {focus.title}
            </button>
            <div className="muted small">
              {[focus.person, whenLabel(focus.dueAt, focus.remindAt), focus.owner && focus.owner.id !== meId ? `from ${focus.owner.name}` : null, focus.closeHint ? "reply sent — done?" : null]
                .filter(Boolean)
                .join(" · ")}
            </div>
            <button className="btn primary done" onClick={() => done(focus)}>
              Done
            </button>
            {rest.length > 0 && (
              <button className="btn ghost small notnow" onClick={notNow}>
                Not now
              </button>
            )}
          </section>
          {rest.length > 0 && <h2>Then</h2>}
          <div className="list" ref={rowsRef} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
            {rest.map((i) => (
              <div key={i.id} data-id={i.id}>
                <ItemRow
                  item={i}
                  meId={meId}
                  onOpen={setOpen}
                  onDone={done}
                  right={
                    <span className="handle" aria-label="Drag to reorder" onPointerDown={(e) => onDragStart(e, i.id)}>
                      ⋮⋮
                    </span>
                  }
                />
              </div>
            ))}
          </div>
          <p style={{ marginTop: 24 }}>
            <Link href="/review" className="muted small">
              Review the list
            </Link>
          </p>
        </>
      )}
      {waiting.length > 0 && (
        <section className="waiting-list" aria-label="Waiting on">
          <h2>Waiting on</h2>
          <ListClient items={waiting} meId={meId} people={people} projects={projects} empty="" />
        </section>
      )}
      {doneToday.length > 0 && (
        <details className="more">
          <summary>
            Done today<span className="count">{doneToday.length}</span>
          </summary>
          <ListClient items={doneToday} meId={meId} people={people} projects={projects} empty="" />
        </details>
      )}
      {open && <ItemSheet item={open} meId={meId} people={people} projects={projects} onClose={() => setOpen(null)} onChanged={() => router.refresh()} onDone={done} onDrop={drop} />}
    </main>
  );
}
