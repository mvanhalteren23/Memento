"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, pendingCount } from "@/components/api";
import { useToast } from "@/components/Toast";
import type { ProjectRef } from "@/components/types";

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

export function SettingsClient({ user, projects, google }: { user: S; projects: ProjectRef[]; google?: G | null }) {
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

      {pending > 0 && <p className="banner">{pending} capture(s) waiting to sync. They’ll send when you’re online.</p>}
    </>
  );
}
