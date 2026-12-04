/**
 * Post-processing of the AI sorter's output. Pure: no database, no network.
 * The AI splits a capture into items; this turns its loose JSON into safe item drafts.
 */
import { parseWhen, resolveLocal, When } from "./dates";

export type Kind = "todo" | "followup" | "idea" | "note";
export type Area = "work" | "home";

export type AiItem = {
  title?: unknown;
  body?: unknown;
  kind?: unknown;
  area?: unknown;
  project?: unknown;
  person?: unknown;
  when_phrase?: unknown;
  when_date?: unknown;
  when_time?: unknown;
  confidence?: unknown;
};

export type ItemDraft = {
  title: string;
  body: string | null;
  kind: Kind;
  area: Area | null;
  projectId: string | null;
  person: string | null;
  dueAt: Date | null;
  remindAt: Date | null;
  sortConfidence: number;
  needsCheck: boolean;
};

export const CONFIDENCE_THRESHOLD = 0.7;
const KINDS: Kind[] = ["todo", "followup", "idea", "note"];
const MAX_ITEMS = 10;

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function cleanTitle(raw: string): string {
  let t = raw.replace(/\s+/g, " ").trim();
  t = t.replace(/^(please\s+)?(remind me to|remember to|don'?t forget to|i need to|need to|todo:?|to do:?)\s+/i, "");
  t = t.replace(/^(idea|note):\s*/i, "");
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (t.length > 80) t = t.slice(0, 79).replace(/\s+\S*$/, "") + "…";
  return t;
}

/** The deterministic item used before (and if) AI sorting runs. */
export function placeholderDraft(rawText: string, now: Date): ItemDraft {
  const when = parseWhen(rawText, now);
  const firstLine = rawText.split("\n")[0];
  return {
    title: cleanTitle(firstLine) || "(empty capture)",
    body: rawText,
    kind: /^\s*idea\b/i.test(rawText) ? "idea" : "todo",
    area: null,
    projectId: null,
    person: null,
    dueAt: when.dueAt ?? null,
    remindAt: when.remindAt ?? null,
    sortConfidence: 0,
    needsCheck: true,
  };
}

export function normalizeSortItems(
  raw: unknown,
  ctx: { rawText: string; now: Date; projects: { id: string; name: string }[] },
): ItemDraft[] {
  const list = Array.isArray(raw) ? (raw as AiItem[]) : [];
  const out: ItemDraft[] = [];
  const seen = new Set<string>();

  for (const ai of list.slice(0, MAX_ITEMS)) {
    if (!ai || typeof ai !== "object") continue;
    const titleSrc = str(ai.title) ?? str(ai.body);
    if (!titleSrc) continue;
    const title = cleanTitle(titleSrc);
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    let kind: Kind = KINDS.includes(ai.kind as Kind) ? (ai.kind as Kind) : "todo";
    const person = str(ai.person);
    let confidence = typeof ai.confidence === "number" && isFinite(ai.confidence) ? Math.min(1, Math.max(0, ai.confidence)) : 0.5;
    let needsCheck = false;

    // Anything involving another person is a follow-up.
    if (person && kind === "todo") kind = "followup";
    if (kind === "followup" && !person) {
      kind = "todo";
      needsCheck = true;
    }

    const area: Area | null = ai.area === "work" || ai.area === "home" ? ai.area : null;
    const projectName = str(ai.project)?.toLowerCase();
    const project = projectName ? ctx.projects.find((p) => p.name.toLowerCase() === projectName) : undefined;

    // Dates: our parser on the AI's quoted phrase wins; the AI's resolved date/time is the fallback.
    let when: When = {};
    const phrase = str(ai.when_phrase);
    if (phrase) when = parseWhen(phrase, ctx.now);
    if (!when.remindAt && !when.dueAt) when = resolveLocal(str(ai.when_date), str(ai.when_time));
    if (when.remindAt && when.remindAt.getTime() < ctx.now.getTime() - 60e3) {
      // A reminder in the past is almost certainly a misread.
      when = {};
      needsCheck = true;
    }

    if (confidence < CONFIDENCE_THRESHOLD) needsCheck = true;
    if (needsCheck) confidence = Math.min(confidence, CONFIDENCE_THRESHOLD - 0.01);

    out.push({
      title,
      body: str(ai.body) ?? null,
      kind,
      area,
      projectId: project?.id ?? null,
      person: kind === "followup" ? person : null,
      dueAt: when.dueAt ?? null,
      remindAt: when.remindAt ?? null,
      sortConfidence: confidence,
      needsCheck,
    });
  }

  if (out.length === 0) return [placeholderDraft(ctx.rawText, ctx.now)];
  return out;
}
