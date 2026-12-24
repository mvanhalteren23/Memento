import type { User } from "@prisma/client";
import { prisma } from "../db";
import { HttpError } from "../http";
import { syncReminder } from "../reminders";
import { cleanTitle } from "../sort";
import { markDone } from "../items";
import { nudgeAfterFrom } from "../waiting";

export type AcceptEdits = Partial<{ title: string; kind: "todo" | "followup" | "waiting"; person: string | null; dueAt: string | null; remindAt: string | null }>;

/** Accept (optionally edited): one Capture + one Item, needsCheck false. Idempotent. */
export async function acceptSuggestion(user: User, id: string, edits: AcceptEdits = {}) {
  const s = await prisma.suggestion.findUnique({ where: { id } });
  if (!s || s.userId !== user.id) throw new HttpError(404, "Not found");
  if (s.status === "accepted" && s.itemId) return { itemId: s.itemId, already: true };
  if (s.status !== "pending") throw new HttpError(409, "Already decided");

  if (s.type === "close_item") {
    // "Looks done?" -> Mark done. The item must still be Matt's.
    const claimed = await prisma.suggestion.updateMany({ where: { id, status: "pending" }, data: { status: "accepted", decidedAt: new Date() } });
    if (claimed.count === 0) throw new HttpError(409, "Already decided");
    const item = s.itemId ? await prisma.item.findUnique({ where: { id: s.itemId } }) : null;
    if (item && item.ownerId === user.id && (item.status === "inbox" || item.status === "today")) await markDone(user, item.id);
    return { itemId: s.itemId, already: false, closed: true };
  }

  const title = edits.title?.trim() ? cleanTitle(edits.title) : s.title;
  const kind = edits.kind ?? (s.kind === "followup" || s.kind === "waiting" ? s.kind : "todo");
  const since = s.since ?? s.createdAt;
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
        person: kind === "followup" || kind === "waiting" ? person : null,
        dueAt: kind === "waiting" ? null : dueAt,
        remindAt: kind === "waiting" ? null : remindAt,
        ...(kind === "waiting" ? { personEmail: s.personEmail, waitingSince: since, nudgeAfter: nudgeAfterFrom(since) } : {}),
        needsCheck: false,
        sortConfidence: 1,
        // Keep the Gmail thread so a later reply can suggest closing this item.
        sourceThreadId: s.source === "email" ? s.threadId : null,
        sourceMessageId: s.source === "email" ? s.sourceRef.split("#")[0].replace(/^ask:/, "") : null,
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

/** Undo a Dismiss: the suggestion waits again. Accepted ones are left alone. */
export async function restoreSuggestion(user: User, id: string) {
  const res = await prisma.suggestion.updateMany({ where: { id, userId: user.id, status: "dismissed" }, data: { status: "pending", decidedAt: null } });
  if (res.count === 0) throw new HttpError(404, "Not found");
  return { ok: true };
}

/**
 * Pending suggestions, with the target item for "Looks done?" ones. Close suggestions whose
 * item was finished some other way are left out (and quietly dismissed).
 */
export async function pendingSuggestions(userId: string) {
  const list = await prisma.suggestion.findMany({ where: { userId, status: "pending" }, orderBy: { createdAt: "desc" }, take: 100 });
  const ids = list.filter((s) => s.type === "close_item" && s.itemId).map((s) => s.itemId!);
  const items = ids.length ? await prisma.item.findMany({ where: { id: { in: ids }, ownerId: userId }, select: { id: true, title: true, status: true } }) : [];
  const open = new Map(items.filter((i) => i.status === "inbox" || i.status === "today").map((i) => [i.id, i]));
  const stale = list.filter((s) => s.type === "close_item" && !open.has(s.itemId ?? "")).map((s) => s.id);
  if (stale.length) await prisma.suggestion.updateMany({ where: { id: { in: stale }, status: "pending" }, data: { status: "dismissed", decidedAt: new Date() } });
  return list
    .filter((s) => !stale.includes(s.id))
    .map((s) => ({ ...s, itemTitle: s.type === "close_item" ? (open.get(s.itemId!)?.title ?? s.title) : null }));
}

export async function pendingCount(userId: string) {
  return (await pendingSuggestions(userId)).length;
}

/** Item ids with a pending "Looks done?" suggestion (for the small hint on the item). */
export async function closeHintIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.suggestion.findMany({ where: { userId, type: "close_item", status: "pending" }, select: { itemId: true } });
  return new Set(rows.map((r) => r.itemId!).filter(Boolean));
}
