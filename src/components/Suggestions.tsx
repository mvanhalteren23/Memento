"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, buzz } from "./api";
import { fromLocalInput, toLocalInput, whenLabel } from "./format";
import { useToast } from "./Toast";

export type Sugg = {
  id: string;
  source: "email" | "calendar" | "message";
  type?: "new_item" | "close_item";
  itemTitle?: string | null;
  title: string;
  kind: "todo" | "followup" | "idea" | "note" | "waiting";
  person: string | null;
  dueAt: string | Date | null;
  remindAt: string | Date | null;
  link: string | null;
  sender: string | null;
  subject: string | null;
  reason: string;
};

/** "Suggested" pile from email and calendar. Nothing here reaches the Inbox until accepted. */
export function Suggestions({ items }: { items: Sugg[] }) {
  const [list, setList] = useState(items);
  const [editing, setEditing] = useState<Sugg | null>(null);
  const router = useRouter();
  const toast = useToast();
  useEffect(() => setList(items), [items]);
  if (!list.length) return null;

  const putBack = (s: Sugg) => setList((l) => (l.some((x) => x.id === s.id) ? l : [s, ...l]));

  async function accept(s: Sugg, edits?: Record<string, unknown>) {
    setList((l) => l.filter((x) => x.id !== s.id));
    setEditing(null);
    try {
      await api(`/api/suggestions/${s.id}/accept`, { method: "POST", json: edits ?? {} });
    } catch {
      putBack(s);
      toast("That didn't go through. Try again in a moment.");
      return;
    }
    buzz(30);
    toast(s.type === "close_item" ? "Marked done" : "Added to Inbox");
    router.refresh();
  }
  async function dismiss(s: Sugg) {
    setList((l) => l.filter((x) => x.id !== s.id));
    try {
      await api(`/api/suggestions/${s.id}/dismiss`, { method: "POST" });
    } catch {
      putBack(s);
      toast("That didn't go through. Try again in a moment.");
      return;
    }
    toast(s.type === "close_item" ? "Kept open" : "Dismissed", {
      label: "Undo",
      run: async () => {
        await api(`/api/suggestions/${s.id}/restore`, { method: "POST" }).catch(() => toast("Couldn't undo that."));
        router.refresh();
      },
    });
    router.refresh();
  }

  return (
    <section aria-label="Suggested">
      <h2>
        Suggested<span className="count">{list.length}</span>
      </h2>
      <div className="list">
        {list.map((s) =>
          s.type === "close_item" ? (
            <div key={s.id} className="card sugg close">
              <div className="from">{s.kind === "waiting" ? "Reply came in" : "Looks done?"}</div>
              <div className="t">{s.kind === "waiting" ? `Waiting on ${s.person ?? "someone"}: ${s.itemTitle ?? s.title}` : (s.itemTitle ?? s.title)}</div>
              <div className="why">{s.reason}</div>
              <div className="chips">
                <button className="chip on" onClick={() => accept(s)}>
                  {s.kind === "waiting" ? "Close it" : "Mark done"}
                </button>
                <button
                  className="chip"
                  onClick={() => dismiss(s)}
                >
                  {s.kind === "waiting" ? "Keep waiting" : "Keep open"}
                </button>
                {s.link && (
                  <a className="chip" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }} href={s.link} target="_blank" rel="noopener noreferrer">
                    Open reply in Gmail
                  </a>
                )}
              </div>
            </div>
          ) : (
          <div key={s.id} className="card sugg">
            <div className="from">
              {s.source === "email"
                ? `${s.sender ?? "Email"}${s.subject ? ` · ${s.subject}` : ""}`
                : s.source === "message"
                  ? `${s.sender ?? "Message"} · ${s.subject ?? "Text"}`
                  : `Calendar · ${s.subject ?? ""}`}
            </div>
            <div className="t">{s.kind === "waiting" ? `Waiting on ${s.person ?? "someone"}: ${s.title}` : s.title}</div>
            <div className="why">
              {s.reason}
              {whenLabel(s.dueAt, s.remindAt) ? ` · ${whenLabel(s.dueAt, s.remindAt)}` : ""}
            </div>
            <div className="chips">
              <button className="chip on" onClick={() => accept(s)}>
                Accept
              </button>
              <button className="chip" onClick={() => setEditing(s)}>
                Edit
              </button>
              <button className="chip" onClick={() => dismiss(s)}>
                Dismiss
              </button>
              {s.link && (
                <a className="chip" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }} href={s.link} target="_blank" rel="noopener noreferrer">
                  {s.source === "email" ? "Open in Gmail" : "Open event"}
                </a>
              )}
            </div>
          </div>
          ),
        )}
      </div>
      {editing && <EditSheet s={editing} onClose={() => setEditing(null)} onAccept={(e) => accept(editing, e)} />}
    </section>
  );
}

function EditSheet({ s, onClose, onAccept }: { s: Sugg; onClose: () => void; onAccept: (e: Record<string, unknown>) => void }) {
  const [title, setTitle] = useState(s.title);
  const [kind, setKind] = useState<"todo" | "followup" | "waiting">(s.kind === "followup" || s.kind === "waiting" ? s.kind : "todo");
  const [person, setPerson] = useState(s.person ?? "");
  const [remind, setRemind] = useState(toLocalInput(s.remindAt));
  const [due, setDue] = useState(s.dueAt ? toLocalInput(s.dueAt).slice(0, 10) : "");
  return (
    <>
      <div className="sheet-back" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label="Edit suggestion">
        <input className="input" style={{ fontSize: 19, fontWeight: 600 }} value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="field">
          <span>Kind</span>
          <div className="chips">
            <button className={`chip ${kind === "todo" ? "on" : ""}`} onClick={() => setKind("todo")}>
              To-do
            </button>
            <button className={`chip ${kind === "followup" ? "on" : ""}`} onClick={() => setKind("followup")}>
              Follow-up
            </button>
            <button className={`chip ${kind === "waiting" ? "on" : ""}`} onClick={() => setKind("waiting")}>
              Waiting on
            </button>
          </div>
        </div>
        {(kind === "followup" || kind === "waiting") && (
          <label className="field">
            <span>Person</span>
            <input className="input" value={person} onChange={(e) => setPerson(e.target.value)} />
          </label>
        )}
        <label className="field">
          <span>Due day</span>
          <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label className="field">
          <span>Remind me at</span>
          <input className="input" type="datetime-local" value={remind} onChange={(e) => setRemind(e.target.value)} />
        </label>
        <div className="qa-actions">
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary send"
            disabled={!title.trim()}
            onClick={() =>
              onAccept({
                title: title.trim(),
                kind,
                person: kind === "followup" || kind === "waiting" ? person.trim() || null : null,
                dueAt: due ? fromLocalInput(`${due}T00:00`) : null,
                remindAt: remind ? fromLocalInput(remind) : null,
              })
            }
          >
            Accept
          </button>
        </div>
      </div>
    </>
  );
}
