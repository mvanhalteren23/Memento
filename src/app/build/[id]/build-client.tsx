"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, buzz } from "@/components/api";
import { useToast } from "@/components/Toast";

type P = { id: string; title: string; body: string; dependsOn: string[]; runId: string | null };
type R = { id: string; status: "queued" | "running" | "pr_ready" | "failed"; repo: string; branch: string; runUrl: string | null; prUrl: string | null; error: string | null; dispatchedAt: string; count: number; firstTitle: string };
type Proj = { id: string; name: string; githubRepo: string | null; githubBranch: string | null };

const STATUS: Record<R["status"], string> = { queued: "Queued", running: "Running", pr_ready: "PR ready", failed: "Didn't finish" };

export function BuildClient({ project, prompts, runs, tokenSet }: { project: Proj; prompts: P[]; runs: R[]; tokenSet: boolean }) {
  const [list, setList] = useState(prompts);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [repo, setRepo] = useState(project.githubRepo ?? "");
  const [branch, setBranch] = useState(project.githubBranch ?? "");
  const router = useRouter();
  const toast = useToast();
  useEffect(() => setList(prompts), [prompts]);

  const num = (id: string) => list.findIndex((p) => p.id === id) + 1;

  async function saveRepo(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api(`/api/build/projects/${project.id}`, { method: "PATCH", json: { githubRepo: repo.trim() || null, githubBranch: branch.trim() || null } });
      toast("Saved");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't save");
    }
  }
  async function split() {
    if (!paste.trim()) return;
    setBusy("split");
    try {
      const r = await api<{ added: number }>(`/api/build/projects/${project.id}/split`, { method: "POST", json: { text: paste } });
      setPaste("");
      toast(`Added ${r.added} prompt${r.added === 1 ? "" : "s"}`);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't split that");
    } finally {
      setBusy(null);
    }
  }
  async function edit(p: P, patch: Partial<P>) {
    setList((l) => l.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    await api(`/api/build/prompts/${p.id}`, { method: "PATCH", json: patch });
  }
  async function remove(p: P) {
    if (!confirm(`Delete "${p.title}"?`)) return;
    setList((l) => l.filter((x) => x.id !== p.id));
    await api(`/api/build/prompts/${p.id}`, { method: "DELETE" });
    router.refresh();
  }
  async function pushNow() {
    const ids = list.filter((p) => picked.has(p.id)).map((p) => p.id);
    if (!ids.length) return;
    const missing = list.filter((p) => picked.has(p.id)).flatMap((p) => p.dependsOn.filter((d) => !picked.has(d) && !list.find((x) => x.id === d)?.runId));
    const warn = missing.length ? `\n\nHeads up: ${[...new Set(missing)].map((d) => `#${num(d)}`).join(", ")} is needed first and isn't ticked.` : "";
    if (!confirm(`Push ${ids.length} prompt${ids.length === 1 ? "" : "s"} to Claude Code on ${project.githubRepo}? This starts one run and opens one pull request.${warn}`)) return;
    setBusy("push");
    try {
      await api(`/api/build/projects/${project.id}/push`, { method: "POST", json: { ids } });
      setPicked(new Set());
      buzz(40);
      toast("Pushed. Status updates when you open this screen.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't push");
    } finally {
      setBusy(null);
    }
  }

  // Drag to reorder with the handle (touch + mouse), like Today.
  const dragging = useRef<string | null>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  function onMove(e: React.PointerEvent) {
    const id = dragging.current;
    if (!id || !rowsRef.current) return;
    const target = [...rowsRef.current.querySelectorAll<HTMLElement>("[data-id]")].find((r) => {
      const b = r.getBoundingClientRect();
      return e.clientY >= b.top && e.clientY <= b.bottom;
    })?.dataset.id;
    if (!target || target === id) return;
    setList((l) => {
      const next = [...l];
      const [m] = next.splice(next.findIndex((x) => x.id === id), 1);
      next.splice(next.findIndex((x) => x.id === target), 0, m);
      return next;
    });
  }
  async function onUp() {
    if (!dragging.current) return;
    dragging.current = null;
    buzz(10);
    await api(`/api/build/projects/${project.id}/order`, { method: "PATCH", json: { ids: list.map((p) => p.id) } });
  }

  return (
    <main>
      <p className="muted small">
        <Link href="/build">← Build Queue</Link>
      </p>
      <h1>{project.name}</h1>

      <h2>GitHub repo</h2>
      <form onSubmit={saveRepo} className="field">
        <input className="input" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" aria-label="GitHub repo" autoCapitalize="off" autoCorrect="off" />
        <input className="input" style={{ marginTop: 8 }} value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="Branch (empty = the repo's default)" aria-label="Branch" autoCapitalize="off" autoCorrect="off" />
        <button className="btn" style={{ marginTop: 8 }}>
          Save repo
        </button>
      </form>
      {!tokenSet && <p className="banner">GITHUB_BUILD_TOKEN isn&apos;t set on the server yet, so pushing is off. See docs/build-queue/SETUP.md.</p>}

      <h2>Paste ideas</h2>
      <div className="build-prompt">
        <textarea value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste a messy list of ideas. Claude splits it into separate prompts you can edit." aria-label="Ideas to split" />
      </div>
      <button className="btn primary" style={{ marginTop: 8 }} onClick={split} disabled={busy !== null || !paste.trim()}>
        {busy === "split" ? "Splitting…" : "Split into prompts"}
      </button>

      <h2>Queue</h2>
      {list.length === 0 && <p className="empty">Nothing queued yet.</p>}
      <div className="list" ref={rowsRef} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {list.map((p, n) => (
          <div key={p.id} data-id={p.id} className="card build-prompt" style={{ padding: 12 }}>
            <div className="qa-actions" style={{ alignItems: "center" }}>
              <input
                type="checkbox"
                style={{ width: 26, height: 26 }}
                checked={picked.has(p.id)}
                onChange={(e) => setPicked((s) => { const x = new Set(s); if (e.target.checked) x.add(p.id); else x.delete(p.id); return x; })}
                aria-label={`Include #${n + 1} in the next push`}
              />
              <strong>#{n + 1}</strong>
              <input className="input" style={{ flex: 1 }} defaultValue={p.title} key={`t-${p.id}-${p.title}`} onBlur={(e) => e.target.value.trim() && e.target.value !== p.title && edit(p, { title: e.target.value.trim() })} aria-label="Title" />
              <span
                className="handle"
                aria-label="Drag to reorder"
                onPointerDown={(e) => {
                  (e.target as HTMLElement).setPointerCapture(e.pointerId);
                  dragging.current = p.id;
                }}
              >
                ⋮⋮
              </span>
            </div>
            <textarea defaultValue={p.body} key={`b-${p.id}-${p.body.length}`} onBlur={(e) => e.target.value.trim() && e.target.value !== p.body && edit(p, { body: e.target.value.trim() })} aria-label="Prompt" style={{ marginTop: 8 }} />
            <div className="qa-actions" style={{ marginTop: 6 }}>
              <span className="deps grow">
                {p.dependsOn.filter((d) => num(d) > 0).length > 0 && `Needs ${p.dependsOn.filter((d) => num(d) > 0).map((d) => `#${num(d)}`).join(", ")} first`}
                {p.runId && <span className="tag">pushed</span>}
              </span>
              <button className="chip" onClick={() => remove(p)}>
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
      {list.length > 0 && (
        <button className="btn primary" style={{ marginTop: 16, width: "100%" }} onClick={pushNow} disabled={busy !== null || picked.size === 0 || !project.githubRepo || !tokenSet}>
          {busy === "push" ? "Pushing…" : `Push ${picked.size || ""} to Claude Code`}
        </button>
      )}

      <h2>
        Runs{" "}
        <button className="chip" onClick={() => router.refresh()} style={{ marginLeft: 8 }}>
          Refresh
        </button>
      </h2>
      {runs.length === 0 && <p className="empty">No pushes yet.</p>}
      <div className="list">
        {runs.map((r) => (
          <div key={r.id} className="row">
            <div className="grow">
              <div className="t">
                {r.firstTitle}
                {r.count > 1 ? ` (+${r.count - 1})` : ""}
              </div>
              <div className="meta">
                <span className="tag">{STATUS[r.status]}</span>
                <span>{new Date(r.dispatchedAt).toLocaleString("en-CA", { timeZone: "America/Vancouver", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                {r.error && <span>{r.error}</span>}
              </div>
            </div>
            {r.prUrl && (
              <a className="chip on" href={r.prUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>
                Open PR
              </a>
            )}
            {r.runUrl && (
              <a className="chip" href={r.runUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>
                Run
              </a>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}
