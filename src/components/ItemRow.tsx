"use client";
import { useRef, useState } from "react";
import { REPEAT_LABEL } from "@/lib/repeat";
import { KIND_LABEL, createdLabel, whenLabel } from "./format";
import type { UIItem } from "./types";

/** A list row. Tap opens the sheet; swipe right marks done; swipe left opens the sheet. */
export function ItemRow({
  item,
  meId,
  onOpen,
  onDone,
  showKind = false,
  right,
}: {
  item: UIItem;
  meId: string;
  onOpen: (i: UIItem) => void;
  onDone?: (i: UIItem) => void;
  showKind?: boolean;
  right?: React.ReactNode;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [dx, setDx] = useState(0);
  const when = whenLabel(item.dueAt, item.remindAt);
  const fromOther = item.owner && item.owner.id !== meId ? item.owner.name : null;
  const done = item.status === "done";

  return (
    <div
      className="row"
      style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
      onTouchStart={(e) => (start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchMove={(e) => {
        if (!start.current) return;
        const mx = e.touches[0].clientX - start.current.x;
        const my = e.touches[0].clientY - start.current.y;
        if (Math.abs(mx) > Math.abs(my)) setDx(Math.max(-100, Math.min(100, mx)));
      }}
      onTouchCancel={() => {
        setDx(0);
        start.current = null;
      }}
      onTouchEnd={() => {
        if (dx > 80 && onDone && !done) onDone(item);
        else if (dx < -80) onOpen(item);
        setDx(0);
        start.current = null;
      }}
    >
      {onDone && (
        <button className={`check ${done ? "on" : ""}`} aria-label={done ? `Reopen "${item.title}"` : `Mark "${item.title}" done`} onClick={() => onDone(item)} />
      )}
      <div className="grow" onClick={() => onOpen(item)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(item); } }}>
        <div className="t">
          {item.kind === "waiting" ? `Waiting on ${item.person ?? "someone"}: ${item.title}` : item.qty && item.qty > 1 ? `${item.title} ×${item.qty}` : item.title}
        </div>
        <div className="meta">
          {showKind && <span>{KIND_LABEL[item.kind]}</span>}
          {item.person && item.kind !== "waiting" && <span>{item.person}</span>}
          {item.placeName && (
            <span className={`tag place-tag ${item.placeId ? "" : "ask"}`} title={item.placeId ? undefined : "Tap to set this place"}>
              📍 {item.placeTrigger === "leave" ? "leaving " : ""}
              {item.placeName}
              {item.placeId ? "" : " · set this place?"}
            </span>
          )}
          {when && <span>{when}</span>}
          {item.repeat && <span className="tag">↻ {REPEAT_LABEL[item.repeat]}</span>}
          {item.area && <span className="tag">{item.area}</span>}
          {item.project && <span className="tag">{item.project.name}</span>}
          {fromOther && <span className="tag">from {fromOther}</span>}
          {item.assignee && item.assignee.id !== meId && <span className="tag">for {item.assignee.name}</span>}
          {item.visibility === "shared_home" && item.owner && <span>added by {item.owner.id === meId ? "you" : item.owner.name}</span>}
          {done && item.doneBy && <span>done by {item.doneBy.id === meId ? "you" : item.doneBy.name}</span>}
          {item.fromName && <span className="tag">from {item.fromName}</span>}
          {item.closeHint && !done && <span className="tag hint">reply sent — done?</span>}
          {item.createdAt && (
            <span className="stamp" title={`Added ${new Date(item.createdAt).toLocaleString("en-CA", { timeZone: "America/Vancouver" })}`}>
              Added {createdLabel(item.createdAt)}
            </span>
          )}
        </div>
      </div>
      {item.needsCheck && <span className="dot" title="Worth a quick check" aria-label="Worth a quick check" />}
      {right}
    </div>
  );
}
