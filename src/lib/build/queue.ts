/**
 * Build Queue (owner only): prompts per project, pushes to Claude Code via GitHub Actions, and
 * their status. Status is only refreshed when Matt opens the screen; nothing polls on a timer.
 */
import type { User } from "@prisma/client";
import { prisma } from "../db";
import { HttpError } from "../http";
import { buildToken, defaultBranch, dispatch, Fetch, findPr, findRun, GitHubError, statusFrom } from "./github";
import { combinePrompts, normalizeSplit, parseRepo, validBranch } from "./split";

/** Only github.com links are stored and shown. */
export const ghLink = (u: string | null | undefined) => (u && /^https:\/\/github\.com\/[^\s"<>]+$/.test(u) ? u.slice(0, 500) : null);

export type Splitter = (project: string, pasted: string) => Promise<unknown>;

/** Owner only. Anyone else gets a 404, so the feature isn't even visible to them. */
export function requireOwner(user: User) {
  if (user.role !== "owner") throw new HttpError(404, "Not found");
}

export async function ownProject(user: User, projectId: string) {
  requireOwner(user);
  const p = await prisma.project.findFirst({ where: { id: projectId, ownerId: user.id } });
  if (!p) throw new HttpError(404, "Not found");
  return p;
}

export async function setRepo(user: User, projectId: string, repoInput: string | null, branchInput: string | null) {
  await ownProject(user, projectId);
  const repo = repoInput?.trim() ? parseRepo(repoInput) : null;
  if (repoInput?.trim() && !repo) throw new HttpError(400, 'Use "owner/name", e.g. mvanhalteren23/surf-game');
  const branch = branchInput?.trim() || null;
  if (branch && !validBranch(branch)) throw new HttpError(400, "That isn't a valid branch name");
  return prisma.project.update({ where: { id: projectId }, data: { githubRepo: repo, githubBranch: branch } });
}

export function queueFor(projectId: string) {
  return prisma.buildPrompt.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
}

export function runsFor(projectId: string) {
  return prisma.buildRun.findMany({ where: { projectId }, orderBy: { dispatchedAt: "desc" }, take: 20 });
}

/** Paste -> AI split -> new prompts appended to the queue (with dependencies as prompt ids). */
export async function splitInto(user: User, projectId: string, pasted: string, split: Splitter) {
  const project = await ownProject(user, projectId);
  const drafts = normalizeSplit(await split(project.name, pasted));
  if (!drafts.length) throw new HttpError(422, "Couldn't find any separate ideas in that. Try adding a bit more detail.");
  const last = await prisma.buildPrompt.aggregate({ where: { projectId }, _max: { position: true } });
  const base = (last._max.position ?? 0) + 1;
  return prisma.$transaction(async (tx) => {
    const ids: string[] = [];
    for (let n = 0; n < drafts.length; n++) {
      const d = drafts[n];
      const row = await tx.buildPrompt.create({
        data: { ownerId: user.id, projectId, position: base + n, title: d.title, body: d.body, dependsOn: d.dependsOn.map((k) => ids[k]).filter(Boolean) },
      });
      ids.push(row.id);
    }
    return ids;
  });
}

export async function ownPrompt(user: User, id: string) {
  requireOwner(user);
  const p = await prisma.buildPrompt.findFirst({ where: { id, ownerId: user.id } });
  if (!p) throw new HttpError(404, "Not found");
  return p;
}

export async function editPrompt(user: User, id: string, patch: { title?: string; body?: string }) {
  await ownPrompt(user, id);
  return prisma.buildPrompt.update({
    where: { id },
    data: { ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 80) } : {}), ...(patch.body !== undefined ? { body: patch.body.trim().slice(0, 6000) } : {}) },
  });
}

export async function deletePrompt(user: User, id: string) {
  const p = await ownPrompt(user, id);
  await prisma.$transaction(async (tx) => {
    await tx.buildPrompt.delete({ where: { id } });
    const deps = await tx.buildPrompt.findMany({ where: { projectId: p.projectId, dependsOn: { has: id } }, select: { id: true, dependsOn: true } });
    for (const d of deps) await tx.buildPrompt.update({ where: { id: d.id }, data: { dependsOn: d.dependsOn.filter((x) => x !== id) } });
  });
  return { ok: true };
}

export async function reorder(user: User, projectId: string, ids: string[]) {
  await ownProject(user, projectId);
  const rows = await prisma.buildPrompt.findMany({ where: { projectId, id: { in: ids } }, select: { id: true } });
  if (rows.length !== new Set(ids).size) throw new HttpError(404, "Not found");
  await prisma.$transaction(ids.map((id, n) => prisma.buildPrompt.update({ where: { id }, data: { position: n + 1 } })));
  return { ok: true };
}

/** Push the selected prompts, in queue order, as one task: one workflow run, one PR. */
export async function push(user: User, projectId: string, ids: string[], f: Fetch = fetch) {
  const project = await ownProject(user, projectId);
  if (!project.githubRepo) throw new HttpError(400, "Link this project to a GitHub repo first.");
  const token = buildToken();
  if (!token) throw new HttpError(503, "GITHUB_BUILD_TOKEN isn't set in Vercel yet (see docs/build-queue/SETUP.md).");
  const chosen = (await queueFor(projectId)).filter((p) => ids.includes(p.id));
  if (!chosen.length || chosen.length !== new Set(ids).size) throw new HttpError(400, "Pick at least one prompt.");

  let branch = project.githubBranch;
  try {
    if (!branch) branch = await defaultBranch(f, token, project.githubRepo);
  } catch (e) {
    throw new HttpError(502, e instanceof GitHubError ? e.message : "Couldn't reach GitHub.");
  }
  const run = await prisma.buildRun.create({
    data: {
      ownerId: user.id,
      projectId,
      repo: project.githubRepo,
      branch,
      prompts: chosen.map((p) => ({ title: p.title, body: p.body })),
    },
  });
  const title = chosen.length === 1 ? chosen[0].title : `${chosen[0].title} (+${chosen.length - 1} more)`;
  try {
    await dispatch(f, token, { repo: project.githubRepo, branch, runId: run.id, title, prompt: combinePrompts(project.name, chosen, run.id) });
  } catch (e) {
    const msg = e instanceof GitHubError ? e.message : "Couldn't reach GitHub.";
    await prisma.buildRun.update({ where: { id: run.id }, data: { status: "failed", error: msg } });
    throw new HttpError(502, msg);
  }
  await prisma.buildPrompt.updateMany({ where: { id: { in: chosen.map((c) => c.id) } }, data: { runId: run.id } });
  return run;
}

/** Called when the Build Queue screen opens (never on a timer): update unfinished runs from GitHub. */
export async function refreshRuns(user: User, projectId: string, f: Fetch = fetch, now = new Date()) {
  await ownProject(user, projectId);
  const token = buildToken();
  if (!token) return 0;
  const open = await prisma.buildRun.findMany({
    where: { projectId, status: { in: ["queued", "running"] }, dispatchedAt: { gte: new Date(now.getTime() - 3 * 86400e3) } },
    orderBy: { dispatchedAt: "desc" },
    take: 5,
  });
  let changed = 0;
  for (const r of open) {
    if (r.checkedAt && now.getTime() - r.checkedAt.getTime() < 20_000) continue;
    try {
      const run = await findRun(f, token, r.repo, r.id, r.ghRunId);
      const pr = run && run.status === "completed" ? await findPr(f, token, r.repo, r.id) : null;
      const s = statusFrom(run, ghLink(pr), r.dispatchedAt, now);
      await prisma.buildRun.update({
        where: { id: r.id },
        data: { status: s.status, error: s.error ?? null, ghRunId: run ? String(run.id) : r.ghRunId, runUrl: ghLink(run?.html_url) ?? r.runUrl, prUrl: ghLink(pr) ?? r.prUrl, checkedAt: now },
      });
      if (s.status !== r.status) changed++;
    } catch (e) {
      await prisma.buildRun.update({ where: { id: r.id }, data: { checkedAt: now, error: e instanceof GitHubError ? e.message : "Couldn't reach GitHub." } });
    }
  }
  return changed;
}
