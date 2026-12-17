"use client";
import { useEffect, useState } from "react";
import { AISLE_LABEL, AISLES } from "@/lib/shopping";
import { api } from "./api";
import { fromLocalInput, KIND_LABEL, toLocalInput } from "./format";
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
}: {
  item: UIItem;
  meId: string;
  people: Person[];
  projects: ProjectRef[];
  onClose: () => void;
  onChanged: () => void;
}) {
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
    setIt({ ...it, ...(p as Partial<UIItem>) });
    try {
      await api(`/api/items/${it.id}`, { method: "PATCH", json: p });
      onChanged();
      if (close) onClose();
    } finally {
      setBusy(false);
    }
  }
  async function action(path: string) {
    setBusy(true);
    try {
      await api(`/api/items/${it.id}/${path}`, { method: "POST" });
      onChanged();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const isOwner = it.ownerId === meId;
  const everyone = [{ id: meId, name: "Me" }, ...people];

  return (
    <>
      <div className="sheet-back" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label="Edit item">
        <input
          className="input"
          style={{ fontSize: 20, fontWeight: 600 }}
          defaultValue={it.title}
          onBlur={(e) => e.target.value.trim() && e.target.value !== it.title && patch({ title: e.target.value.trim() })}
        />
        {it.body && it.body !== it.title && <p className="muted small">“{it.body}”</p>}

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
        {(it.kind === "followup" || it.kind === "waiting") && (
          <label className="field">
            <span>Person</span>
            <input className="input" defaultValue={it.person ?? ""} onBlur={(e) => e.target.value !== (it.person ?? "") && patch({ person: e.target.value || null })} />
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
        <label className="field">
          <span>Remind me at</span>
          <input
            className="input"
            type="datetime-local"
            defaultValue={toLocalInput(it.remindAt)}
            onChange={(e) => patch({ remindAt: fromLocalInput(e.target.value) })}
          />
        </label>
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

        <div className="qa-actions" style={{ marginTop: 20 }}>
          {it.status !== "today" && it.kind !== "idea" && it.kind !== "note" && (
            <button className="btn" onClick={() => patch({ status: "today" }, true)}>
              Add to Today
            </button>
          )}
          {(it.kind === "idea" || it.kind === "note") && (
            <button className="btn" onClick={() => action("promote")}>
              Make it a to-do
            </button>
          )}
          <button className="btn ghost" onClick={() => patch({ status: "dropped" }, true)}>
            Drop
          </button>
          <button className="btn primary send" onClick={() => action("done")}>
            Done
          </button>
        </div>
      </div>
    </>
  );
}
