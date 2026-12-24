"use client";
/** Client helpers: JSON fetch, plus an offline capture queue in localStorage. */

export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  if (res.status === 401) {
    location.href = "/signin";
    throw new Error("signed out");
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? `HTTP ${res.status}`);
  return res.json();
}

export type PendingCapture = {
  clientId: string;
  text: string;
  source: "phone" | "voice";
  forUserId?: string | null;
  shared?: boolean;
  capturedAt: string;
  /** e.g. { shopping: true } from the Shopping view's quick add. */
  context?: Record<string, unknown>;
};

const KEY = "memento.pending";

function read(): PendingCapture[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
function write(list: PendingCapture[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
}

function setAside(c: PendingCapture) {
  try {
    const old = JSON.parse(localStorage.getItem("memento.rejected") ?? "[]");
    localStorage.setItem("memento.rejected", JSON.stringify([...old, c].slice(-20)));
  } catch {}
}

export function newClientId(): string {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Always queue first, then try to send. A capture is only removed once the server has it. */
export async function submitCapture(c: PendingCapture): Promise<"sent" | "queued"> {
  write([...read().filter((p) => p.clientId !== c.clientId), c]);
  try {
    await flushQueue();
  } catch {}
  return read().some((p) => p.clientId === c.clientId) ? "queued" : "sent";
}

let flushing = false;
export async function flushQueue(): Promise<number> {
  if (flushing || (typeof navigator !== "undefined" && !navigator.onLine)) return read().length;
  flushing = true;
  try {
    for (const c of read()) {
      const res = await fetch("/api/captures", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(c),
      });
      // 400 = the server can never accept it (e.g. far too long): keep a copy aside instead of deleting it.
      if (res.status === 400) setAside(c);
      if (res.ok || res.status === 400) write(read().filter((p) => p.clientId !== c.clientId));
      else break;
    }
  } finally {
    flushing = false;
  }
  return read().length;
}

export function pendingCount(): number {
  return read().length;
}

export function buzz(ms = 30) {
  try {
    navigator.vibrate?.(ms);
  } catch {}
}
