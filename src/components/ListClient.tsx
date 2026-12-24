"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isLater, KIND_LABEL } from "./format";
import { ItemRow } from "./ItemRow";
import { ItemSheet } from "./ItemSheet";
import type { Person, ProjectRef, UIItem } from "./types";
import { useItemActions } from "./useItemActions";

const whenOf = (i: UIItem) => new Date(i.remindAt ?? i.dueAt ?? 0).getTime();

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
  const { done, toToday, drop } = useItemActions(setList);
  useEffect(() => setList(items), [items]);

  const actionable = (i: UIItem) => i.kind === "todo" || i.kind === "followup";
  const canToday = (i: UIItem) => todayButton && i.status === "inbox" && actionable(i);

  // Planned for a later day: out of the way in its own group, soonest first.
  const later = groupByKind ? list.filter((i) => actionable(i) && isLater(i)).sort((a, b) => whenOf(a) - whenOf(b)) : [];
  const now = groupByKind ? list.filter((i) => !later.includes(i)) : list;
  const groups: [string, UIItem[]][] = groupByKind
    ? (["followup", "todo", "waiting", "idea", "note"] as const)
        .map((k) => [k === "waiting" ? "Waiting on" : KIND_LABEL[k] + "s", now.filter((i) => i.kind === k)] as [string, UIItem[]])
        .filter(([, l]) => l.length)
    : [["", list]];

  const row = (i: UIItem) => (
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
  );

  return (
    <>
      {list.length === 0 && <p className="empty">{empty}</p>}
      {groups.map(([label, l]) => (
        <section key={label}>
          {label && (
            <h2>
              {label}
              <span className="count">{l.length}</span>
            </h2>
          )}
          <div className="list">{l.map(row)}</div>
        </section>
      ))}
      {later.length > 0 && (
        <details className="more">
          <summary>
            Coming up<span className="count">{later.length}</span>
          </summary>
          <div className="list">{later.map(row)}</div>
        </details>
      )}
      {open && <ItemSheet item={open} meId={meId} people={people} projects={projects} onClose={() => setOpen(null)} onChanged={() => router.refresh()} onDone={done} onDrop={drop} onToday={toToday} />}
    </>
  );
}
