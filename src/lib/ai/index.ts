import { describeNow } from "../dates";
import { AI_DRAFT_MODEL, AI_SORT_MODEL } from "../env";
import { structured } from "./client";
import { DRAFT_SCHEMA, DRAFT_SYSTEM, RERANK_SCHEMA, RERANK_SYSTEM, SORT_SCHEMA, SORT_SYSTEM, sortUser } from "./prompts";

export async function aiSort(input: { rawText: string; now: Date; projects: { name: string }[] }): Promise<unknown> {
  const out = await structured<{ items: unknown }>({
    model: AI_SORT_MODEL(),
    system: SORT_SYSTEM,
    user: sortUser(input.rawText, describeNow(input.now), input.projects.map((p) => p.name)),
    name: "sorted_items",
    schema: SORT_SCHEMA,
  });
  return out.items;
}

export async function aiDraftToday(input: {
  now: Date;
  size: number;
  candidates: { id: string; title: string; kind: string; hint: string }[];
}): Promise<{ id: string; reason: string }[]> {
  const list = input.candidates.map((c) => `- id=${c.id} [${c.kind}] ${c.title} (${c.hint})`).join("\n");
  const out = await structured<{ picks: { id: string; reason: string }[] }>({
    model: AI_DRAFT_MODEL(),
    system: DRAFT_SYSTEM,
    user: `Today: ${describeNow(input.now)}\nN = ${input.size}\nCandidates:\n${list}`,
    name: "today_draft",
    schema: DRAFT_SCHEMA,
  });
  return Array.isArray(out.picks) ? out.picks : [];
}

export async function aiRerank(query: string, docs: { id: string; text: string }[]): Promise<string[]> {
  const list = docs.map((d) => `- id=${d.id}: ${d.text.slice(0, 300)}`).join("\n");
  const out = await structured<{ ids: string[] }>({
    model: AI_SORT_MODEL(),
    system: RERANK_SYSTEM,
    user: `Search: ${query}\nResults:\n${list}`,
    name: "ranked",
    schema: RERANK_SCHEMA,
    maxTokens: 800,
  });
  return Array.isArray(out.ids) ? out.ids : [];
}
