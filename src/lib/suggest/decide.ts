import type { User } from "@prisma/client";
import { prisma } from "../db";
import { HttpError } from "../http";
import { syncReminder } from "../reminders";
import { cleanTitle } from "../sort";

export type AcceptEdits = Partial<{ title: string; kind: "todo" | "followup"; person: string | null; dueAt: string | null; remindAt: string | null }>;

/** Accept (optionally edited): one Capture + one Item, needsCheck false. Idempotent. */
export async function acceptSuggestion(user: User, id: string, edits: AcceptEdits = {}) {
  const s = await prisma.suggestion.findUnique({ where: { id } });
  if (!s || s.userId !== user.id) throw new HttpError(404, "Not found");
  if (s.status === "accepted" && s.itemId) return { itemId: s.itemId, already: true };
  if (s.status !== "pending") throw new HttpError(409, "Already decided");

  const title = edits.title?.trim() ? cleanTitle(edits.title) : s.title;
  const kind = edits.kind ?? (s.kind === "followup" ? "followup" : "todo");
  const person = edits.person !== undefined ? edits.person : s.person;
  const dueAt = edits.dueAt !== undefined ? (edits.dueAt ? new Date(edits.dueAt) : null) : s.dueAt;
  const remindAt = edits.remindAt !== undefined ? (edits.remindAt ? new Date(edits.remindAt) : null) : s.remindAt;

  const itemId = await prisma.$transaction(async (tx) => {
    const claimed = await tx.suggestion.updateMany({ where: { id, status: "pending" }, data: { status: "accepted", decidedAt: new Date() } });
    if (claimed.count === 0) throw new HttpError(409, "Already decided");
    const capture = await tx.capture.create({
      data: {
        userId: user.id,
        clientId: `suggestion-${s.id}`,
        rawText: [s.subject, s.reason].filter(Boolean).join(" — ") || title,
        source: s.source,
        sortState: "sorted",
        context: { link: s.link, sender: s.sender, subject: s.subject, suggestionId: s.id },
      },
    });
    const item = await tx.item.create({
      data: {
        ownerId: user.id,
        captureId: capture.id,
        title,
        body: s.reason,
        kind,
        person: kind === "followup" ? person : null,
        dueAt,
        remindAt,
        needsCheck: false,
        sortConfidence: 1,
      },
    });
    await tx.suggestion.update({ where: { id }, data: { itemId: item.id } });
    return item.id;
  });
  await syncReminder(itemId);
  return { itemId, already: false };
}

export async function dismissSuggestion(user: User, id: string) {
  const s = await prisma.suggestion.findUnique({ where: { id } });
  if (!s || s.userId !== user.id) throw new HttpError(404, "Not found");
  if (s.status === "pending") await prisma.suggestion.update({ where: { id }, data: { status: "dismissed", decidedAt: new Date() } });
  return { ok: true };
}

export function pendingSuggestions(userId: string) {
  return prisma.suggestion.findMany({ where: { userId, status: "pending" }, orderBy: { createdAt: "desc" }, take: 100 });
}

export function pendingCount(userId: string) {
  return prisma.suggestion.count({ where: { userId, status: "pending" } });
}
