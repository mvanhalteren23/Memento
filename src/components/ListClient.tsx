"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, buzz } from "./api";
import { KIND_LABEL } from "./format";
import { ItemRow } from "./ItemRow";
import { ItemSheet } from "./ItemSheet";
import { useToast } from "./Toast";
import type { Person, ProjectRef, UIItem } from "./types";

/** Generic list screen: optional grouping by kind, tap to edit, swipe right for done. */
export function ListClient({
  items,
  meId,
  people,
  projects,
  groupByKind = false,
  showKind = false,
  todayButton = false,
  empty,
}: {
  items: UIItem[];
  meId: string;
  people: Person[];
  projects: ProjectRef[];
  groupByKind?: boolean;
  showKind?: boolean;
  /** Show a one-tap "Today" button on to-dos and follow-ups, for quick sorting. */
  todayButton?: boolean;
  empty: string;
}) {
  const [list, setList] = useState(items);
  const [open, setOpen] = useState<UIItem | null>(null);
  const router = useRouter();
  const toast = useToast();
  useEffect(() => setList(items), [items]);

  async function done(i: UIItem) {
    buzz(40);
    setList((l) => l.filter((x) => x.id !== i.id));
    await api(`/api/items/${i.id}/done`, { method: "POST" });
    toast("Done");
    router.refresh();
  }

  async function toToday(i: UIItem) {
    buzz(20);
    setList((l) => l.filter((x) => x.id !== i.id));
    try {
      await api(`/api/items/${i.id}`, { method: "PATCH", json: { status: "today" } });
      toast("Added to Today");
    } catch {
      setList((l) => (l.some((x) => x.id === i.id) ? l : [...l, i]));
      toast("Couldn't add to Today. Try again.");
    }
    router.refresh();
  }

  const canToday = (i: UIItem) => todayButton && i.status !== "today" && (i.kind === "todo" || i.kind === "followup");

  const groups: [string, UIItem[]][] = groupByKind
    ? (["followup", "todo", "waiting", "idea", "note"] as const).map((k) => [k === "waiting" ? "Waiting on" : KIND_LABEL[k] + "s", list.filter((i) => i.kind === k)] as [string, UIItem[]]).filter(([, l]) => l.length)
    : [["", list]];

  return (
    <>
      {list.length === 0 && <p className="empty">{empty}</p>}
      {groups.map(([label, l]) => (
        <section key={label}>
          {label && <h2>{label}</h2>}
          <div className="list">
            {l.map((i) => (
              <ItemRow
                key={i.id}
                item={i}
                meId={meId}
                onOpen={setOpen}
                onDone={done}
                showKind={showKind}
                right={
                  canToday(i) ? (
                    <button className="chip today-btn" aria-label={`Add "${i.title}" to Today`} onClick={() => toToday(i)}>
                      + Today
                    </button>
                  ) : undefined
                }
              />
            ))}
          </div>
        </section>
      ))}
      {open && <ItemSheet item={open} meId={meId} people={people} projects={projects} onClose={() => setOpen(null)} onChanged={() => router.refresh()} />}
    </>
  );
}
