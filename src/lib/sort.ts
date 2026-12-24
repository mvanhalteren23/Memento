/**
 * Post-processing of the AI sorter's output. Pure: no database, no network.
 * The AI splits a capture into items; this turns its loose JSON into safe item drafts.
 */
import { parseWhen, resolveLocal, When } from "./dates";
import { parsePlace, PlaceRef } from "./places";
import { firstDate, normalizeRepeat, parseRepeat, Repeat } from "./repeat";
import { Aisle, guessAisle, normalizeAisle, shoppingTitle, splitStore } from "./shopping";

export type Kind = "todo" | "followup" | "idea" | "note" | "waiting";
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
  shopping?: unknown;
  aisle?: unknown;
  store?: unknown;
  place_phrase?: unknown;
  repeat?: unknown;
  repeat_phrase?: unknown;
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
  /** Shopping items go to the shared Home list (never a private Inbox). */
  shopping: boolean;
  aisle: Aisle | null;
  store: string | null;
  /** Place reminder: a saved place (placeId) or an unknown spoken name (placeName only). */
  placeId: string | null;
  placeName: string | null;
  placeTrigger: "arrive" | "leave" | null;
  /** "every Monday": Done creates the next one. */
  repeat: Repeat | null;
};

export type SortContext = { rawText: string; now: Date; projects: { id: string; name: string }[]; places?: PlaceRef[] };

const noExtras = { shopping: false, aisle: null, store: null, placeId: null, placeName: null, placeTrigger: null, repeat: null } as const;

function placeFields(text: string | null, places: PlaceRef[] | undefined) {
  if (!text) return {};
  const m = parsePlace(text, places ?? []);
  return m ? { placeId: m.placeId, placeName: m.placeName, placeTrigger: m.trigger } : {};
}

export const CONFIDENCE_THRESHOLD = 0.7;
const KINDS: Kind[] = ["todo", "followup", "idea", "note", "waiting"];
/** A few minutes of dictation can hold many items. */
export const MAX_ITEMS = 20;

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
export function placeholderDraft(rawText: string, now: Date, opts: { shopping?: boolean; places?: PlaceRef[] } = {}): ItemDraft {
  const when = parseWhen(rawText, now);
  const firstLine = rawText.split("\n")[0];
  if (opts.shopping) {
    const { item, store } = splitStore(firstLine);
    const title = shoppingTitle(item) || "(empty)";
    return { ...placeholderDraft(rawText, now), ...placeFields(rawText, opts.places), title, body: null, kind: "todo", area: "home", shopping: true, aisle: guessAisle(title), store, dueAt: null, remindAt: null, repeat: null };
  }
  const kind: Kind = /^\s*idea\b/i.test(rawText) ? "idea" : "todo";
  const repeat = kind === "todo" ? parseRepeat(rawText) : null;
  const dated = { dueAt: when.dueAt ?? null, remindAt: when.remindAt ?? null };
  return {
    ...noExtras,
    ...placeFields(rawText, opts.places),
    title: cleanTitle(firstLine) || "(empty capture)",
    body: rawText,
    kind,
    area: null,
    projectId: null,
    person: null,
    ...(repeat ? firstDate(dated, repeat, now) : dated),
    repeat,
    sortConfidence: 0,
    needsCheck: true,
  };
}

export function normalizeSortItems(
  raw: unknown,
  ctx: SortContext,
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
    if ((kind === "followup" || kind === "waiting") && !person) {
      kind = "todo";
      needsCheck = true;
    }
    const shopping = ai.shopping === true && kind === "todo";

    const area: Area | null = shopping ? "home" : ai.area === "work" || ai.area === "home" ? ai.area : null;
    const projectName = str(ai.project)?.toLowerCase();
    const project = projectName ? ctx.projects.find((p) => p.name.toLowerCase() === projectName) : undefined;

    // Dates: our parser on the AI's quoted phrase wins; the AI's resolved date/time is the fallback.
    let when: When = {};
    const phrase = str(ai.when_phrase);
    const repeatPhrase = str(ai.repeat_phrase);
    if (phrase) when = parseWhen(phrase, ctx.now);
    if (!when.remindAt && !when.dueAt && repeatPhrase) when = parseWhen(repeatPhrase, ctx.now);
    if (!when.remindAt && !when.dueAt) when = resolveLocal(str(ai.when_date), str(ai.when_time));
    if (when.remindAt && when.remindAt.getTime() < ctx.now.getTime() - 60e3) {
      // A reminder in the past is almost certainly a misread.
      when = {};
      needsCheck = true;
    }

    // Repeats need the person's own words for it ("every Monday"), not just the model's guess.
    const repeat = repeatPhrase && !shopping && (kind === "todo" || kind === "followup") ? (parseRepeat(repeatPhrase) ?? normalizeRepeat(ai.repeat)) : null;
    if (repeat) {
      const f = firstDate({ dueAt: when.dueAt ?? null, remindAt: when.remindAt ?? null }, repeat, ctx.now);
      when = { dueAt: f.dueAt ?? undefined, remindAt: f.remindAt ?? undefined };
    }

    if (confidence < CONFIDENCE_THRESHOLD) needsCheck = true;
    if (needsCheck) confidence = Math.min(confidence, CONFIDENCE_THRESHOLD - 0.01);

    let finalTitle = title;
    let store = str(ai.store)?.slice(0, 40) ?? null;
    if (shopping) {
      const s = splitStore(titleSrc);
      store = store ?? s.store;
      finalTitle = shoppingTitle(s.item);
    }
    // Shopping lists are about the store, not a place reminder, unless a place was named for it.
    const place = placeFields(str(ai.place_phrase) ?? (shopping ? null : str(ai.body)), ctx.places);

    out.push({
      ...noExtras,
      ...place,
      shopping,
      aisle: shopping ? (normalizeAisle(ai.aisle) ?? guessAisle(finalTitle)) : null,
      store: shopping ? store : null,
      title: finalTitle,
      body: str(ai.body) ?? null,
      kind,
      area,
      projectId: project?.id ?? null,
      person: kind === "followup" || kind === "waiting" ? person : null,
      dueAt: shopping ? null : (when.dueAt ?? null),
      remindAt: shopping ? null : (when.remindAt ?? null),
      repeat,
      sortConfidence: confidence,
      needsCheck,
    });
  }

  if (out.length === 0) return [placeholderDraft(ctx.rawText, ctx.now, { places: ctx.places })];
  return out;
}
