"use client";
import { useEffect, useRef, useState } from "react";
import { REPEAT_LABEL, REPEATS } from "@/lib/repeat";
import { AISLE_LABEL, AISLES } from "@/lib/shopping";
import { api } from "./api";
import { fromLocalInput, KIND_LABEL, quickTimes, toLocalInput } from "./format";
import { useToast } from "./Toast";
import type { PlaceUI, Person, ProjectRef, UIItem } from "./types";
import { currentPosition } from "./geo";

/** Edit sheet: one tap per change. Each change saves immediately. */
export function ItemSheet({
  item,
  meId,
  people,
  projects,
  onClose,
  onChanged,
  onDone,
  onDrop,
  onToday,
}: {
  item: UIItem;
  meId: string;
  people: Person[];
  projects: ProjectRef[];
  onClose: () => void;
  onChanged: () => void;
  /** Lists pass these so Done, Drop and Today close the sheet at once and offer Undo. */
  onDone?: (i: UIItem) => void;
  onDrop?: (i: UIItem) => void;
  onToday?: (i: UIItem) => void;
}) {
  const toast = useToast();
  const [it, setIt] = useState(item);
  const [busy, setBusy] = useState(false);
  const [places, setPlaces] = useState<PlaceUI[] | null>(null);
  const [placeMsg, setPlaceMsg] = useState<string | null>(null);
  useEffect(() => {
    api<{ places: PlaceUI[] }>("/api/places")
      .then((r) => setPlaces(r.places))
      .catch(() => setPlaces([]));
  }, []);

  /** "Set this place?": save where the phone is now under the spoken name, and link this item. */
  async function saveHere(name: string) {
    setPlaceMsg("Finding where you are…");
    try {
      const pos = await currentPosition();
      const r = await api<{ place: PlaceUI }>("/api/places", { method: "POST", json: { name, lat: pos.lat, lng: pos.lng } });
      setPlaces((l) => [...(l ?? []).filter((p) => p.id !== r.place.id), r.place]);
      await patch({ placeId: r.place.id, placeName: r.place.name });
      setPlaceMsg(`Saved “${r.place.name}”.`);
    } catch (e) {
      setPlaceMsg(e instanceof Error ? e.message : "Couldn't get your location");
    }
  }

  async function patch(p: Record<string, unknown>, close = false) {
    setBusy(true);
    const before = it;
    const shown: Partial<UIItem> = { ...(p as Partial<UIItem>) };
    if (p.projectId !== undefined) shown.project = projects.find((x) => x.id === p.projectId) ?? null;
    setIt((cur) => ({ ...cur, ...shown }));
    try {
      const r = await api<{ item: UIItem }>(`/api/items/${it.id}`, { method: "PATCH", json: p });
      // The server may set dates too (a repeat starts on its first day).
      setIt((cur) => ({ ...cur, dueAt: r.item.dueAt, remindAt: r.item.remindAt, repeat: r.item.repeat }));
      onChanged();
      if (close) onClose();
    } catch {
      setIt(before);
      toast("That didn't save. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  // Date boxes change on every keystroke: save once it settles, and always when the sheet closes.
  const [dates, setDates] = useState({ due: item.dueAt ? toLocalInput(item.dueAt).slice(0, 10) : "", remind: toLocalInput(item.remindAt) });
  useEffect(() => setDates({ due: it.dueAt ? toLocalInput(it.dueAt).slice(0, 10) : "", remind: toLocalInput(it.remindAt) }), [it.dueAt, it.remindAt]);
  const waitingDates = useRef<{ timer: ReturnType<typeof setTimeout>; send: () => void } | null>(null);
  function dateSoon(p: { dueAt: string | null } | { remindAt: string | null }) {
    if (waitingDates.current) clearTimeout(waitingDates.current.timer);
    const send = () => {
      waitingDates.current = null;
      void patch(p);
    };
    waitingDates.current = { send, timer: setTimeout(send, 900) };
  }
  function flushDates() {
    const w = waitingDates.current;
    if (!w) return;
    clearTimeout(w.timer);
    w.send();
  }
  function close() {
    // Tapping the dimmed area can skip the title's blur; make sure it runs.
    (document.activeElement as HTMLElement | null)?.blur?.();
    flushDates();
    onClose();
  }
  function finish(cb: ((i: UIItem) => void) | undefined, fallback: () => void) {
    flushDates();
    if (!cb) return fallback();
    onClose();
    cb(item);
  }
  async function action(path: string) {
    setBusy(true);
    try {
      await api(`/api/items/${it.id}/${path}`, { method: "POST" });
      onChanged();
      onClose();
    } catch {
      toast("That didn't go through. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const isOwner = it.ownerId === meId;
  const everyone = [{ id: meId, name: "Me" }, ...people];

  return (
    <>
      <div className="sheet-back" onClick={close} />
      <div className="sheet" role="dialog" aria-label="Edit item" onKeyDown={(e) => e.key === "Escape" && close()}>
        <input
          className="input"
          style={{ fontSize: 20, fontWeight: 600 }}
          defaultValue={it.title}
          aria-label="Title"
          maxLength={200}
          onBlur={(e) => e.target.value.trim() && e.target.value !== it.title && patch({ title: e.target.value.trim() })}
        />
        {it.body && it.body !== it.title && <p className="muted small">“{it.body}”</p>}
        {it.sourceThreadId && isOwner && (
          <p className="small">
            <a href={`https://mail.google.com/mail/u/0/#all/${encodeURIComponent(it.sourceThreadId)}`} target="_blank" rel="noopener noreferrer">
              Open the email
            </a>
          </p>
        )}

        {!it.shopping && it.kind !== "idea" && it.kind !== "note" && it.kind !== "waiting" && (
          <>
            <div className="field">
              <span>Remind me</span>
              <div className="chips">
                {quickTimes().map((t) => (
                  <button key={t.label} className="chip" onClick={() => patch({ remindAt: t.iso })} disabled={busy}>
                    {t.label}
                  </button>
                ))}
                {it.remindAt && (
                  <button className="chip" onClick={() => patch({ remindAt: null })} disabled={busy}>
                    No reminder
                  </button>
                )}
              </div>
              <input
                className="input"
                style={{ marginTop: 8 }}
                type="datetime-local"
                aria-label="Reminder date and time"
                value={dates.remind}
                onChange={(e) => {
                  setDates({ ...dates, remind: e.target.value });
                  dateSoon({ remindAt: fromLocalInput(e.target.value) });
                }}
              />
            </div>
            <div className="two">
              <label className="field">
                <span>Due day</span>
                <input
                  className="input"
                  type="date"
                  value={dates.due}
                  onChange={(e) => {
                    setDates({ ...dates, due: e.target.value });
                    dateSoon({ dueAt: e.target.value ? fromLocalInput(`${e.target.value}T00:00`) : null });
                  }}
                />
              </label>
              <label className="field">
                <span>Repeats</span>
                <select className="input" value={it.repeat ?? ""} onChange={(e) => patch({ repeat: e.target.value || null })}>
                  <option value="">Doesn&apos;t repeat</option>
                  {REPEATS.map((r) => (
                    <option key={r} value={r}>
                      {REPEAT_LABEL[r]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </>
        )}
        <div className="field">
          <span>Kind</span>
          <div className="chips">
            {(Object.keys(KIND_LABEL) as UIItem["kind"][]).map((k) => (
              <button key={k} className={`chip ${it.kind === k ? "on" : ""}`} onClick={() => patch({ kind: k })} disabled={busy}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </div>
        {(it.kind === "followup" || it.kind === "waiting") && (
          <label className="field">
            <span>Person</span>
            <input className="input" defaultValue={it.person ?? ""} onBlur={(e) => e.target.value !== (it.person ?? "") && patch({ person: e.target.value || null })} />
          </label>
        )}
        <details className="more" open={it.shopping || (!!it.placeName && !it.placeId)}>
          <summary>More: area, project, place, people</summary>
        <div className="field">
          <span>Area</span>
          <div className="chips">
            {(["work", "home"] as const).map((a) => (
              <button key={a} className={`chip ${it.area === a ? "on" : ""}`} onClick={() => patch({ area: it.area === a ? null : a })} disabled={busy}>
                {a === "work" ? "Work" : "Home"}
              </button>
            ))}
          </div>
        </div>
        {projects.length > 0 && (
          <label className="field">
            <span>Project</span>
            <select className="input" value={it.project?.id ?? ""} onChange={(e) => patch({ projectId: e.target.value || null })}>
              <option value="">None</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {it.shopping && (
          <>
            <label className="field">
              <span>Aisle</span>
              <select className="input" value={it.aisle ?? "other"} onChange={(e) => patch({ aisle: e.target.value })}>
                {AISLES.map((a) => (
                  <option key={a} value={a}>
                    {AISLE_LABEL[a]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Store (optional)</span>
              <input className="input" defaultValue={it.store ?? ""} placeholder="Any store" onBlur={(e) => e.target.value.trim() !== (it.store ?? "") && patch({ store: e.target.value.trim() || null })} />
            </label>
          </>
        )}
        <div className="field">
          <span>Place reminder</span>
          {places && (
            <select
              className="input"
              value={it.placeId ?? ""}
              onChange={(e) => patch(e.target.value ? { placeId: e.target.value } : { placeId: null, placeName: null, placeTrigger: null })}
            >
              <option value="">{it.placeName && !it.placeId ? `“${it.placeName}” (not saved yet)` : "None"}</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {it.placeName && !it.placeId && (
            <button className="btn" style={{ marginTop: 8 }} onClick={() => saveHere(it.placeName!)} disabled={busy}>
              I&apos;m at {it.placeName} now: save this place
            </button>
          )}
          {it.placeId && (
            <div className="chips" style={{ marginTop: 8 }}>
              <button className={`chip ${it.placeTrigger !== "leave" ? "on" : ""}`} onClick={() => patch({ placeTrigger: "arrive" })}>
                When I arrive
              </button>
              <button className={`chip ${it.placeTrigger === "leave" ? "on" : ""}`} onClick={() => patch({ placeTrigger: "leave" })}>
                When I leave
              </button>
            </div>
          )}
          {placeMsg && <p className="muted small">{placeMsg}</p>}
          {(it.placeId || it.placeName) && <p className="muted small">Place reminders buzz on the phone with the Memento Android app (with location on).</p>}
        </div>
        {people.length > 0 && (
          <div className="field">
            <span>Who does it</span>
            <div className="chips">
              <button className={`chip ${!it.assigneeId ? "on" : ""}`} onClick={() => patch({ assigneeId: null })}>
                Either
              </button>
              {everyone.map((p) => (
                <button key={p.id} className={`chip ${it.assigneeId === p.id ? "on" : ""}`} onClick={() => patch({ assigneeId: p.id })}>
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {isOwner && (
          <div className="field">
            <span>Who can see it</span>
            <div className="chips">
              <button className={`chip ${it.visibility === "private" ? "on" : ""}`} onClick={() => patch({ visibility: "private" })}>
                Just me{it.assigneeId && it.assigneeId !== meId ? " + assignee" : ""}
              </button>
              <button className={`chip ${it.visibility === "shared_home" ? "on" : ""}`} onClick={() => patch({ visibility: "shared_home", area: "home" })}>
                Home list
              </button>
            </div>
          </div>
        )}
        </details>

        <div className="qa-actions sheet-foot">
          {it.status !== "today" && it.kind !== "idea" && it.kind !== "note" && (
            <button className="btn" onClick={() => finish(onToday, () => patch({ status: "today" }, true))}>
              Add to Today
            </button>
          )}
          {(it.kind === "idea" || it.kind === "note") && (
            <button className="btn" onClick={() => action("promote")}>
              Make it a to-do
            </button>
          )}
          <button className="btn ghost" onClick={() => finish(onDrop, () => patch({ status: "dropped" }, true))}>
            Drop
          </button>
          <button className="btn primary send" onClick={() => finish(onDone, () => (it.status === "done" ? patch({ status: "inbox" }, true) : action("done")))}>
            {it.status === "done" ? "Reopen" : "Done"}
          </button>
        </div>
      </div>
    </>
  );
}
