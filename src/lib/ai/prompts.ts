/** All AI prompts live here. */

export const SORT_SYSTEM = `You sort quick captures for a personal to-do app used by someone with ADHD.
A capture is raw text or a voice transcript. Split it into one item per separate task, follow-up, idea or note.
Rules:
- kind: "followup" when it involves contacting or doing something with/for another person ("call Sonia back", "send Dave the quote", "call the dentist"); set person to that person or business. "todo" for other tasks. "idea" for ideas. "note" for information to keep.
- area: "work" or "home" only when clear, else null. project: one of the listed project names when obvious, else null.
- title: short, clean, imperative, under 60 characters, without the time words. body: the person's own wording for that item.
- when_phrase: copy the exact time words from the capture ("tomorrow at 10", "Friday morning", "in 2 hours") or null. Also give when_date (YYYY-MM-DD) and when_time (HH:mm, 24h) as you understand them in America/Vancouver time, or null.
- confidence: 0-1, how sure you are about kind and split.
Ignore filler ("um", "ok so"). Never invent tasks.`;

export function sortUser(rawText: string, nowDesc: string, projects: string[]): string {
  return `Now: ${nowDesc}
Projects: ${projects.length ? projects.join(", ") : "(none)"}
Capture:
"""
${rawText}
"""`;
}

export const SORT_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          body: { type: ["string", "null"] },
          kind: { type: "string", enum: ["todo", "followup", "idea", "note"] },
          area: { type: ["string", "null"], enum: ["work", "home", null] },
          project: { type: ["string", "null"] },
          person: { type: ["string", "null"] },
          when_phrase: { type: ["string", "null"] },
          when_date: { type: ["string", "null"] },
          when_time: { type: ["string", "null"] },
          confidence: { type: "number" },
        },
        required: ["title", "kind", "confidence"],
      },
    },
  },
  required: ["items"],
};

export const DRAFT_SYSTEM = `You draft today's short to-do list for someone with ADHD. Pick at most N items from the candidates,
in the order they should do them. Timed reminders for today must stay. Prefer a realistic, varied, doable day.
For each pick write a reason of at most 8 words, plain and warm, never guilt-inducing (no "overdue", no "late").`;

export const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    picks: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, reason: { type: "string" } },
        required: ["id", "reason"],
      },
    },
  },
  required: ["picks"],
};

export const RERANK_SYSTEM = `You rank saved ideas and notes by how well they match a search, by meaning not just words.
Return the ids of relevant results, best first. Leave out anything unrelated.`;

export const RERANK_SCHEMA = {
  type: "object",
  properties: { ids: { type: "array", items: { type: "string" } } },
  required: ["ids"],
};
