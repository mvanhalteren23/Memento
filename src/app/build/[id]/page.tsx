import { notFound } from "next/navigation";
import { ownProject, queueFor, refreshRuns, runsFor } from "@/lib/build/queue";
import { buildToken } from "@/lib/build/github";
import { HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { BuildClient } from "./build-client";

export const dynamic = "force-dynamic";

export default async function BuildPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  let project;
  try {
    project = await ownProject(user, id);
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  // Opening this screen is the only thing that refreshes run status (no polling).
  await refreshRuns(user, id).catch(() => 0);
  const [prompts, runs] = await Promise.all([queueFor(id), runsFor(id)]);
  return (
    <BuildClient
      project={{ id: project.id, name: project.name, githubRepo: project.githubRepo, githubBranch: project.githubBranch }}
      tokenSet={!!buildToken()}
      prompts={prompts.map((p) => ({ id: p.id, title: p.title, body: p.body, dependsOn: p.dependsOn, runId: p.runId }))}
      runs={runs.map((r) => ({
        id: r.id,
        status: r.status,
        repo: r.repo,
        branch: r.branch,
        runUrl: r.runUrl,
        prUrl: r.prUrl,
        error: r.error,
        dispatchedAt: r.dispatchedAt.toISOString(),
        count: Array.isArray(r.prompts) ? r.prompts.length : 0,
        firstTitle: Array.isArray(r.prompts) ? String((r.prompts[0] as { title?: string } | undefined)?.title ?? "") : "",
      }))}
    />
  );
}
