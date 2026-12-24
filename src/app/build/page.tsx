import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Build Queue: pick a project (owner only). */
export default async function BuildIndex() {
  const user = await requireUser();
  if (user.role !== "owner") notFound();
  const projects = await prisma.project.findMany({
    where: { ownerId: user.id },
    orderBy: { name: "asc" },
    select: { id: true, name: true, githubRepo: true, _count: { select: { buildPrompts: true } } },
  });
  return (
    <main>
      <h1>Build Queue</h1>
      <p className="muted small">Paste ideas for a project, let Claude split them into clean prompts, then push the ones you tick to Claude Code. Each push opens one pull request.</p>
      {projects.length === 0 && <p className="empty">Add a project in Settings → Projects first.</p>}
      <div className="list">
        {projects.map((p) => (
          <Link key={p.id} href={`/build/${p.id}`} className="row" style={{ textDecoration: "none", color: "inherit" }}>
            <div className="grow">
              <div className="t">{p.name}</div>
              <div className="meta">
                <span>{p.githubRepo ?? "no repo linked"}</span>
                {p._count.buildPrompts > 0 && <span>{p._count.buildPrompts} in queue</span>}
              </div>
            </div>
            <span aria-hidden>→</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
