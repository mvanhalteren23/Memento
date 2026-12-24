/**
 * GitHub REST calls for the Build Queue, with a server token (GITHUB_BUILD_TOKEN, a fine-grained
 * PAT). The token is only ever sent to api.github.com and never returned, logged or echoed.
 * fetch is injected so the request shapes can be tested.
 */

export const WORKFLOW_FILE = "memento-claude.yml";
const API = "https://api.github.com";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class GitHubError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function buildToken(): string | null {
  const t = process.env.GITHUB_BUILD_TOKEN?.trim();
  return t ? t : null;
}

function headers(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "memento-build-queue",
  };
}

/** Plain-language errors; never includes the token or GitHub's raw response. */
function explain(status: number, what: string): string {
  if (status === 401) return "GitHub refused the token (GITHUB_BUILD_TOKEN is wrong or expired).";
  if (status === 403) return `The token isn't allowed to ${what} on this repo. Check the PAT's repository access and permissions.`;
  if (status === 404) return `Not found on GitHub: check the repo name, that the PAT covers it, and that .github/workflows/${WORKFLOW_FILE} is on the branch.`;
  if (status === 422) return `GitHub rejected the request (is the branch right, and does ${WORKFLOW_FILE} have the prompt, run_id and title inputs?).`;
  return `GitHub answered ${status} when trying to ${what}.`;
}

async function gh<T>(f: Fetch, token: string, method: string, path: string, what: string, body?: unknown): Promise<T | null> {
  const res = await f(`${API}${path}`, {
    method,
    headers: { ...headers(token), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    cache: "no-store",
  });
  if (!res.ok) throw new GitHubError(res.status, explain(res.status, what));
  if (res.status === 204) return null;
  return (await res.json()) as T;
}

const enc = (repo: string) => repo.split("/").map(encodeURIComponent).join("/");

export async function defaultBranch(f: Fetch, token: string, repo: string): Promise<string> {
  const r = await gh<{ default_branch: string }>(f, token, "GET", `/repos/${enc(repo)}`, "read the repo");
  return r?.default_branch || "main";
}

/** One push = one workflow_dispatch = one run = one PR. */
export async function dispatch(f: Fetch, token: string, o: { repo: string; branch: string; prompt: string; runId: string; title: string }) {
  await gh(f, token, "POST", `/repos/${enc(o.repo)}/actions/workflows/${WORKFLOW_FILE}/dispatches`, "start the workflow", {
    ref: o.branch,
    inputs: { prompt: o.prompt, run_id: o.runId, title: o.title.slice(0, 100) },
  });
}

export type RunInfo = { id: number; html_url: string; status: string; conclusion: string | null; display_title?: string; name?: string };

/** Our run, found by its run-name ("Memento build <runId>"), among recent dispatch runs. */
export async function findRun(f: Fetch, token: string, repo: string, runId: string, ghRunId?: string | null): Promise<RunInfo | null> {
  if (ghRunId) return gh<RunInfo>(f, token, "GET", `/repos/${enc(repo)}/actions/runs/${encodeURIComponent(ghRunId)}`, "read the run");
  const r = await gh<{ workflow_runs: RunInfo[] }>(f, token, "GET", `/repos/${enc(repo)}/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&per_page=30`, "list runs");
  return r?.workflow_runs.find((w) => (w.display_title ?? w.name ?? "").includes(runId)) ?? null;
}

/** The PR the workflow opened from branch memento/run-<runId>. */
export async function findPr(f: Fetch, token: string, repo: string, runId: string): Promise<string | null> {
  const owner = repo.split("/")[0];
  const r = await gh<{ html_url: string }[]>(f, token, "GET", `/repos/${enc(repo)}/pulls?state=all&per_page=5&head=${encodeURIComponent(`${owner}:memento/run-${runId}`)}`, "list pull requests");
  return r?.[0]?.html_url ?? null;
}

export type BuildStatus = "queued" | "running" | "pr_ready" | "failed";

/** Map a run (and maybe its PR) to our status. */
export function statusFrom(run: RunInfo | null, prUrl: string | null, dispatchedAt: Date, now = new Date()): { status: BuildStatus; error?: string } {
  if (prUrl) return { status: "pr_ready" };
  if (!run) {
    // GitHub can take a little while to list a new run; give up after an hour.
    return now.getTime() - dispatchedAt.getTime() > 3600e3 ? { status: "failed", error: "The run never showed up on GitHub." } : { status: "queued" };
  }
  if (run.status !== "completed") return { status: run.status === "queued" || run.status === "waiting" || run.status === "pending" ? "queued" : "running" };
  if (run.conclusion === "success") return { status: "failed", error: "Finished without a pull request (no changes?). See the run." };
  return { status: "failed", error: `The run ${run.conclusion ?? "failed"}. See the run.` };
}
