import { z } from "zod";
import { ownProject, queueFor, refreshRuns, runsFor, setRepo } from "@/lib/build/queue";
import { apiUser, HttpError, route } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

/** The queue and recent runs. Opening the screen refreshes unfinished runs from GitHub (no timers). */
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const user = await apiUser();
  const { id } = await ctx.params;
  const project = await ownProject(user, id);
  await refreshRuns(user, id);
  const [prompts, runs] = await Promise.all([queueFor(id), runsFor(id)]);
  return Response.json({ project: { id: project.id, name: project.name, githubRepo: project.githubRepo, githubBranch: project.githubBranch }, prompts, runs });
});

const Patch = z.object({ githubRepo: z.string().max(200).nullable(), githubBranch: z.string().max(200).nullable().optional() });

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const user = await apiUser();
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Bad repo");
  const p = await setRepo(user, (await ctx.params).id, parsed.data.githubRepo, parsed.data.githubBranch ?? null);
  return Response.json({ project: { id: p.id, githubRepo: p.githubRepo, githubBranch: p.githubBranch } });
});
