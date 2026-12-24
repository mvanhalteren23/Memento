"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/components/api";
import { ListClient } from "@/components/ListClient";
import { useToast } from "@/components/Toast";
import type { Person, ProjectRef, UIItem } from "@/components/types";

export function VaultClient({ items, meId, highlight, find = false, people, projects }: { items: UIItem[]; meId: string; highlight: string[]; find?: boolean; people: Person[]; projects: ProjectRef[] }) {
  const router = useRouter();
  const toast = useToast();
  const [area, setArea] = useState<"work" | "home" | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<UIItem[] | null>(null);
  const [searching, setSearching] = useState(false);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return setResults(null);
    setSearching(true);
    try {
      setResults((await api<{ items: UIItem[] }>(`/api/vault/search?q=${encodeURIComponent(q)}`)).items);
    } catch {
      toast("Search didn't work just now. Try again in a moment.");
    } finally {
      setSearching(false);
    }
  }

  const base = results ?? (highlight.length ? items.filter((i) => highlight.includes(i.id)) : items);
  const shown = base.filter((i) => (!area || i.area === area) && (!project || i.project?.id === project));

  return (
    <main>
      <h1>Ideas</h1>
      <form className="search" onSubmit={search}>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find anything you've saved…" aria-label="Search everything" enterKeyHint="search" autoFocus={find} />
        <button className="btn" disabled={searching}>
          {searching ? "…" : "Search"}
        </button>
      </form>
      <p className="muted small">Searches to-dos, ideas and notes, including finished ones. Your own words are fine.</p>
      <div className="chips" style={{ margin: "12px 0" }}>
        {(["work", "home"] as const).map((a) => (
          <button key={a} className={`chip ${area === a ? "on" : ""}`} onClick={() => setArea(area === a ? null : a)}>
            {a === "work" ? "Work" : "Home"}
          </button>
        ))}
        {projects.map((p) => (
          <button key={p.id} className={`chip ${project === p.id ? "on" : ""}`} onClick={() => setProject(project === p.id ? null : p.id)}>
            {p.name}
          </button>
        ))}
        {(results || highlight.length > 0) && (
          <button className="chip" onClick={() => { setResults(null); setQ(""); router.replace("/vault"); }}>
            Show all
          </button>
        )}
      </div>
      <ListClient items={shown} meId={meId} people={people} projects={projects} showKind empty={results ? "Nothing matched." : "No ideas yet. Start one with “Idea: …”"} />
    </main>
  );
}
