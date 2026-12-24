"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, pendingCount } from "@/components/api";
import { useToast } from "@/components/Toast";
import type { PlaceUI, ProjectRef } from "@/components/types";
import { currentPosition } from "@/components/geo";
import Link from "next/link";

type S = { name: string; email: string; todayDraftEnabled: boolean; todayDraftSize: number; remindersEnabled: boolean };

function urlB64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

type G = { emailSyncEnabled: boolean; calendarSyncEnabled: boolean; emailSyncedAt: string | null; calendarSyncedAt: string | null; outboxSyncedAt: string | null };

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};

type Dev = { id: string; name: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null };
type A = {
  devices: Dev[];
  /** Owner only (null for Naomi). Empty list = use partnerDefault. */
  partnerNames: string[] | null;
  partnerDefault: string | null;
  messagesSyncedAt: string | null;
};

export function SettingsClient({
  user,
  projects,
  google,
  android,
  places = [],
  isOwner = false,
}: {
  user: S;
  projects: ProjectRef[];
  google?: G | null;
  android?: A;
  places?: PlaceUI[];
  isOwner?: boolean;
}) {
  const [s, setS] = useState(user);
  const [g, setG] = useState(google ?? null);
  async function saveG(p: Partial<G>) {
    if (!g) return;
    setG({ ...g, ...p });
    await api("/api/settings", { method: "PATCH", json: p });
  }
  const [pushState, setPushState] = useState<"unknown" | "on" | "off" | "unsupported" | "denied">("unknown");
  const [pending, setPending] = useState(0);
  const [projName, setProjName] = useState("");
  const [projArea, setProjArea] = useState<"work" | "home">("work");
  const toast = useToast();
  const router = useRouter();

  useEffect(() => {
    setPending(pendingCount());
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setPushState("unsupported");
      if (Notification.permission === "denied") return setPushState("denied");
      const reg = await navigator.serviceWorker.ready;
      setPushState((await reg.pushManager.getSubscription()) ? "on" : "off");
    })();
  }, []);

  async function save(p: Partial<S>) {
    setS({ ...s, ...p });
    await api("/api/settings", { method: "PATCH", json: p });
  }

  async function enablePush() {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return setPushState("denied");
    const { publicKey } = await api<{ publicKey: string | null }>("/api/push/subscription");
    if (!publicKey) return toast("Push isn't set up on the server yet");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(publicKey) });
    await api("/api/push/subscription", { method: "POST", json: { ...sub.toJSON(), device: navigator.userAgent.slice(0, 200) } });
    setPushState("on");
    toast("Notifications on");
  }

  async function addProject(e: React.FormEvent) {
    e.preventDefault();
    if (!projName.trim()) return;
    await api("/api/projects", { method: "POST", json: { name: projName.trim(), area: projArea } });
    setProjName("");
    router.refresh();
  }

  return (
    <>
      <h2>Notifications on this phone</h2>
      {pushState === "on" && (
        <div className="qa-actions">
          <span>On</span>
          <button className="btn small" onClick={async () => toast(`Sent to ${(await api<{ sent: number }>("/api/push/test", { method: "POST" })).sent} device(s)`)}>
            Send a test
          </button>
        </div>
      )}
      {pushState === "off" && (
        <button className="btn primary" onClick={enablePush}>
          Turn on notifications
        </button>
      )}
      {pushState === "denied" && <p className="banner">Notifications are blocked. Allow them for Memento in your phone’s settings.</p>}
      {pushState === "unsupported" && <p className="banner">Install Memento to your home screen first (on iPhone: Share → Add to Home Screen), then open it from there.</p>}

      <h2>Morning list</h2>
      <div className="chips">
        <button className={`chip ${s.todayDraftEnabled ? "on" : ""}`} onClick={() => save({ todayDraftEnabled: !s.todayDraftEnabled })}>
          {s.todayDraftEnabled ? "Drafted for me each morning" : "Off"}
        </button>
      </div>
      <label className="field">
        <span>How many things</span>
        <div className="chips">
          {[3, 4, 5, 6, 7, 8].map((n) => (
            <button key={n} className={`chip ${s.todayDraftSize === n ? "on" : ""}`} onClick={() => save({ todayDraftSize: n })}>
              {n}
            </button>
          ))}
        </div>
      </label>

      <h2>Reminders</h2>
      <div className="chips">
        <button className={`chip ${s.remindersEnabled ? "on" : ""}`} onClick={() => save({ remindersEnabled: !s.remindersEnabled })}>
          {s.remindersEnabled ? "Timed reminders on" : "Timed reminders off"}
        </button>
      </div>

      {g && (
        <>
          <h2>Gmail and Calendar</h2>
          <div className="chips">
            <button className={`chip ${g.emailSyncEnabled ? "on" : ""}`} onClick={() => saveG({ emailSyncEnabled: !g.emailSyncEnabled })}>
              {g.emailSyncEnabled ? "Email suggestions on" : "Email paused"}
            </button>
            <button className={`chip ${g.calendarSyncEnabled ? "on" : ""}`} onClick={() => saveG({ calendarSyncEnabled: !g.calendarSyncEnabled })}>
              {g.calendarSyncEnabled ? "Calendar sync on" : "Calendar paused"}
            </button>
          </div>
          <p className="muted small">
            Email checked {ago(g.emailSyncedAt)} · calendar read {ago(g.calendarSyncedAt)} · reminders written {ago(g.outboxSyncedAt)}
          </p>
        </>
      )}

      {android?.partnerNames && <PartnerNames a={android} />}

      <PlacesSection initial={places} />

      {android && <AndroidSection a={android} />}

      <h2>Projects</h2>
      <div className="chips">
        {projects.map((p) => (
          <span key={p.id} className="tag">
            {p.name} · {p.area}
          </span>
        ))}
      </div>
      <form className="search" onSubmit={addProject} style={{ marginTop: 10 }}>
        <input className="input" value={projName} onChange={(e) => setProjName(e.target.value)} placeholder="New project" />
        <select className="input" style={{ width: 110 }} value={projArea} onChange={(e) => setProjArea(e.target.value as "work" | "home")}>
          <option value="work">Work</option>
          <option value="home">Home</option>
        </select>
        <button className="btn">Add</button>
      </form>
      {isOwner && (
        <p style={{ marginTop: 12 }}>
          <Link className="btn" href="/build">
            Build Queue (Claude Code) →
          </Link>
        </p>
      )}

      {pending > 0 && <p className="banner">{pending} capture(s) waiting to sync. They’ll send when you’re online.</p>}
    </>
  );
}

/** Linked Android phones (each has its own revocable token) and, for the owner, who counts as Naomi in texts. */
function AndroidSection({ a }: { a: A }) {
  const [devices, setDevices] = useState(a.devices);
  const [busy, setBusy] = useState(false);
  // If Chrome doesn't hand the link to the app by itself, a second tap does (fresh user gesture).
  const [pendingLink, setPendingLink] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();

  async function connect() {
    setBusy(true);
    try {
      const r = await api<{ device: Dev; intentLink: string; deepLink: string }>("/api/devices", { method: "POST", json: { name: "Pixel" } });
      setDevices((d) => [{ ...r.device, createdAt: String(r.device.createdAt), lastUsedAt: null, revokedAt: null }, ...d]);
      // Hand the token straight to the app; it is never shown on screen.
      const link = /Android/i.test(navigator.userAgent) ? r.intentLink : r.deepLink;
      setPendingLink(link);
      location.href = link;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't connect");
    } finally {
      setBusy(false);
    }
  }
  async function revoke(d: Dev) {
    if (!confirm(`Disconnect "${d.name}"? The app on that phone stops working until you connect it again.`)) return;
    await api(`/api/devices/${d.id}`, { method: "DELETE" });
    setDevices((list) => list.map((x) => (x.id === d.id ? { ...x, revokedAt: new Date().toISOString() } : x)));
    router.refresh();
  }

  return (
    <>
      <h2>Android app</h2>
      <p className="muted small">Instant voice capture, a home-screen widget, and (on your phone only) tasks from your texts.</p>
      <button className="btn primary" onClick={connect} disabled={busy}>
        Connect Android app
      </button>
      {pendingLink && (
        <button className="btn" style={{ marginTop: 8 }} onClick={() => (location.href = pendingLink)}>
          Didn&apos;t switch? Open the Memento app
        </button>
      )}
      <p className="muted small">Do this on the phone, with the Memento Android app installed. Each tap makes a new connection; disconnect old ones below.</p>
      {a.partnerNames && (
        <p className="muted small">
          Texts last reached Memento: <strong>{ago(a.messagesSyncedAt)}</strong>
          {a.messagesSyncedAt ? ` (${new Date(a.messagesSyncedAt).toLocaleString("en-CA", { timeZone: "America/Vancouver" })})` : ""}. The phone&apos;s own status
          (notification access, last message noticed, uploads) is in the app: long-press the Memento icon → Phone settings.
        </p>
      )}
      {devices.length > 0 && (
        <div className="list" style={{ marginTop: 10 }}>
          {devices.map((d) => (
            <div key={d.id} className="row">
              <div className="grow">
                <div className="t">{d.name}</div>
                <div className="meta">
                  <span>connected {ago(d.createdAt)}</span>
                  {d.revokedAt ? <span className="tag">disconnected</span> : <span>last used {ago(d.lastUsedAt)}</span>}
                </div>
              </div>
              {!d.revokedAt && (
                <button className="chip" onClick={() => revoke(d)}>
                  Disconnect
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Who counts as Naomi in Matt's texts. Their messages go straight to his Inbox. Owner only. */
function PartnerNames({ a }: { a: A }) {
  const [names, setNames] = useState((a.partnerNames ?? []).join(", "));
  const toast = useToast();
  async function saveNames(e: React.FormEvent) {
    e.preventDefault();
    const list = names.split(",").map((n) => n.trim()).filter(Boolean).slice(0, 10);
    await api("/api/settings", { method: "PATCH", json: { partnerContactNames: list } });
    toast("Saved");
  }
  return (
    <section id="texts" aria-label="Texts that go straight to your Inbox">
      <h2>Texts from {a.partnerDefault ?? "your partner"}</h2>
      <p className="muted small">
        Messages from these contact names (as they appear in Google Messages / WhatsApp on your phone) go straight into your Inbox, groceries onto the shopping list. Everyone
        else&apos;s become suggestions. Separate names with commas; empty means &ldquo;{a.partnerDefault ?? "her name"}&rdquo;. She doesn&apos;t need the app.
      </p>
      <form className="search" onSubmit={saveNames}>
        <input className="input" value={names} onChange={(e) => setNames(e.target.value)} placeholder={a.partnerDefault ?? "Naomi"} aria-label="Contact names" />
        <button className="btn">Save</button>
      </form>
    </section>
  );
}

/** Saved places for place reminders. "Save current location as…" uses this device's location once. */
function PlacesSection({ initial }: { initial: PlaceUI[] }) {
  const [places, setPlaces] = useState(initial);
  const [name, setName] = useState(initial.length ? "" : "Home");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function saveHere(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    try {
      const pos = await currentPosition();
      const r = await api<{ place: PlaceUI }>("/api/places", { method: "POST", json: { name: n, lat: pos.lat, lng: pos.lng } });
      setPlaces((l) => [...l.filter((p) => p.id !== r.place.id), r.place].sort((x, y) => x.name.localeCompare(y.name)));
      setName("");
      toast(`Saved ${r.place.name}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }
  async function remove(p: PlaceUI) {
    if (!confirm(`Forget "${p.name}"? Reminders tied to it stay, without the place.`)) return;
    await api(`/api/places/${p.id}`, { method: "DELETE" });
    setPlaces((l) => l.filter((x) => x.id !== p.id));
  }
  async function aliases(p: PlaceUI) {
    const v = prompt(`Other names for ${p.name} (comma-separated), e.g. "the house"`, p.aliases.join(", "));
    if (v === null) return;
    const list = v.split(",").map((x) => x.trim()).filter(Boolean);
    await api(`/api/places/${p.id}`, { method: "PATCH", json: { aliases: list } });
    setPlaces((l) => l.map((x) => (x.id === p.id ? { ...x, aliases: list } : x)));
  }
  return (
    <section aria-label="Places">
      <h2>Places</h2>
      <p className="muted small">
        Say &ldquo;when I get home&rdquo; or &ldquo;at Costco&rdquo; and the Android app reminds you when you arrive. Only the places themselves are saved, never where you go.
      </p>
      {places.length > 0 && (
        <div className="list" style={{ marginBottom: 10 }}>
          {places.map((p) => (
            <div key={p.id} className="row">
              <div className="grow">
                <div className="t">📍 {p.name}</div>
                <div className="meta">
                  {p.aliases.length > 0 && <span>also: {p.aliases.join(", ")}</span>}
                  <span>{p.radiusM} m</span>
                </div>
              </div>
              <button className="chip" onClick={() => aliases(p)}>
                Names
              </button>
              <button className="chip" onClick={() => remove(p)} aria-label={`Forget ${p.name}`}>
                Forget
              </button>
            </div>
          ))}
        </div>
      )}
      <form className="search" onSubmit={saveHere}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this place (e.g. Costco)" aria-label="Place name" />
        <button className="btn primary" disabled={busy || !name.trim()}>
          {busy ? "Locating…" : "Save where I am"}
        </button>
      </form>
    </section>
  );
}
