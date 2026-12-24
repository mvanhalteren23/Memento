import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { isShoppingCapture, type CaptureInput, type CaptureRepo, type SavedCapture } from "./capture";
import { guessAisle, shoppingKey } from "./shopping";
import type { ItemDraft } from "./sort";
import { anchorDay } from "./repeat";
import { nudgeAfterFrom } from "./waiting";

const pick = (c: { id: string; userId: string; rawText: string; forUserId: string | null; shared: boolean; capturedAt: Date }): SavedCapture => ({
  id: c.id,
  userId: c.userId,
  rawText: c.rawText,
  forUserId: c.forUserId,
  shared: c.shared,
  capturedAt: c.capturedAt,
});

function itemData(d: ItemDraft) {
  return {
    title: d.title,
    body: d.body,
    kind: d.kind,
    area: d.area,
    projectId: d.projectId,
    person: d.person,
    dueAt: d.dueAt,
    remindAt: d.remindAt,
    sortConfidence: d.sortConfidence,
    needsCheck: d.needsCheck,
    shopping: d.shopping,
    aisle: d.aisle,
    store: d.store,
    placeId: d.placeId,
    placeName: d.placeName,
    placeTrigger: d.placeTrigger,
    repeat: d.repeat,
    repeatDay: d.repeat ? anchorDay(d, d.repeat, new Date()) : null,
  };
}

/**
 * Where an item goes. Shopping always goes to the shared Home list (area home, nobody's private
 * Inbox, not assigned), whoever captured it and however (Naomi's texted "grab milk" included).
 * Everything else follows the capture's own "Home list" / "For Naomi" choice.
 */
export function routing(d: ItemDraft, cap: { userId: string; forUserId: string | null; shared: boolean }) {
  if (d.shopping) return { ownerId: cap.userId, assigneeId: null, visibility: "shared_home" as const, area: "home" as const };
  return {
    ownerId: cap.userId,
    assigneeId: cap.forUserId,
    visibility: cap.shared ? ("shared_home" as const) : ("private" as const),
    area: cap.shared ? ("home" as const) : d.area,
  };
}

/** Waiting items: since = when it was said; nudge after 3 business days. */
function waitingData(d: ItemDraft, said: Date) {
  return d.kind === "waiting" ? { waitingSince: said, nudgeAfter: nudgeAfterFrom(said) } : {};
}

/** Unticked shopping items on the shared list with the same name (the duplicate guard). */
async function findOpenShopping(tx: Prisma.TransactionClient | typeof prisma, title: string, exceptCaptureId?: string) {
  const key = shoppingKey(title);
  if (!key) return null;
  const open = await tx.item.findMany({
    where: { shopping: true, visibility: "shared_home", status: { in: ["inbox", "today"] }, ...(exceptCaptureId ? { captureId: { not: exceptCaptureId } } : {}) },
    select: { id: true, title: true },
    take: 300,
  });
  return open.find((i) => shoppingKey(i.title) === key) ?? null;
}

/** "from Naomi": set by the message ingest in the capture's context, copied onto every item it becomes. */
function fromNameOf(context: unknown): string | null {
  const v = context && typeof context === "object" ? (context as Record<string, unknown>).fromName : null;
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : null;
}

export const prismaCaptureRepo: CaptureRepo = {
  async findByClientId(clientId) {
    const c = await prisma.capture.findUnique({ where: { clientId } });
    return c ? pick(c) : null;
  },
  async findRecentDuplicate(userId, rawText, since) {
    const c = await prisma.capture.findFirst({ where: { userId, rawText, capturedAt: { gte: since } } });
    return c ? pick(c) : null;
  },
  async placesFor(userId) {
    return prisma.place.findMany({ where: { userId }, select: { id: true, name: true, aliases: true } });
  },
  async bumpShopping(_userId, title) {
    const hit = await findOpenShopping(prisma, title);
    if (!hit) return null;
    await prisma.item.update({ where: { id: hit.id }, data: { qty: { increment: 1 } } });
    return hit.id;
  },
  async createWithPlaceholder(input: CaptureInput, placeholder: ItemDraft | null, now: Date) {
    try {
      if (!placeholder) {
        // Shopping duplicate already bumped: keep the raw capture, no new item, nothing to sort.
        const c = await prisma.capture.create({
          data: { userId: input.userId, clientId: input.clientId, rawText: input.rawText, source: input.source, context: (input.context ?? undefined) as Prisma.InputJsonValue | undefined, forUserId: input.forUserId ?? null, shared: !!input.shared, capturedAt: now, sortState: "sorted" },
        });
        return pick(c);
      }
      const r = routing(placeholder, { userId: input.userId, forUserId: input.forUserId ?? null, shared: !!input.shared });
      const c = await prisma.capture.create({
        data: {
          userId: input.userId,
          clientId: input.clientId,
          rawText: input.rawText,
          source: input.source,
          context: (input.context ?? undefined) as Prisma.InputJsonValue | undefined,
          forUserId: input.forUserId ?? null,
          shared: !!input.shared,
          capturedAt: now,
          items: {
            create: {
              ...itemData(placeholder),
              ...r,
              ...waitingData(placeholder, now),
              fromName: fromNameOf(input.context),
            },
          },
        },
      });
      return pick(c);
    } catch (e) {
      // Two identical requests racing: the unique clientId makes the second one a no-op.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const c = await prisma.capture.findUniqueOrThrow({ where: { clientId: input.clientId } });
        return pick(c);
      }
      throw e;
    }
  },
  async getForSort(captureId) {
    const c = await prisma.capture.findUnique({ where: { id: captureId } });
    if (!c) return null;
    const [projects, places] = await Promise.all([
      prisma.project.findMany({ where: { ownerId: c.userId }, select: { id: true, name: true } }),
      prisma.place.findMany({ where: { userId: c.userId }, select: { id: true, name: true, aliases: true } }),
    ]);
    return { ...pick(c), projects, places, sortState: c.sortState };
  },
  async applySort(captureId, inDrafts) {
    return prisma.$transaction(async (tx) => {
      const cap = await tx.capture.findUniqueOrThrow({ where: { id: captureId } });
      // Quick add from the Shopping view: everything in it is shopping.
      const drafts = isShoppingCapture(cap.context)
        ? inDrafts.map((d) => (d.shopping ? d : { ...d, kind: "todo" as const, shopping: true, aisle: d.aisle ?? guessAisle(d.title), area: "home" as const, person: null, dueAt: null, remindAt: null }))
        : inDrafts;
      const placeholder = await tx.item.findFirst({ where: { captureId }, orderBy: { createdAt: "asc" } });
      const fromName = fromNameOf(cap.context);
      const ids: string[] = [];
      // If Matt already edited or finished the placeholder, leave it alone and only add the extras.
      // (Any edit clears needsCheck. Timestamps can't tell: queuing its reminder also updates the row.)
      const untouched = placeholder && placeholder.status === "inbox" && placeholder.needsCheck && (placeholder.sortConfidence ?? 0) === 0;
      let placeholderFree = !!placeholder && !!untouched;
      for (let i = 0; i < drafts.length; i++) {
        const d = drafts[i];
        const data = { ...itemData(d), ...routing(d, cap), ...waitingData(d, cap.capturedAt), fromName };
        if (d.shopping) {
          const dup = await findOpenShopping(tx, d.title, captureId);
          if (dup) {
            await tx.item.update({ where: { id: dup.id }, data: { qty: { increment: 1 } } });
            ids.push(dup.id);
            continue;
          }
        }
        if (i === 0 && placeholderFree && placeholder) {
          await tx.item.update({ where: { id: placeholder.id }, data });
          ids.push(placeholder.id);
          placeholderFree = false;
          continue;
        }
        if (i === 0 && placeholder && !untouched) {
          ids.push(placeholder.id); // edited by hand already: keep it as it is
          continue;
        }
        const it = await tx.item.create({ data: { ...data, captureId } });
        ids.push(it.id);
      }
      // The placeholder became a duplicate of something already on the list: remove it.
      if (placeholderFree && placeholder) await tx.item.delete({ where: { id: placeholder.id } });
      await tx.capture.update({ where: { id: captureId }, data: { sortState: "sorted", sortError: null, sortTries: { increment: 1 } } });
      return [...new Set(ids)];
    });
  },
  async markSortFailed(captureId, error) {
    await prisma.capture.update({ where: { id: captureId }, data: { sortState: "failed", sortError: error, sortTries: { increment: 1 } } });
  },
};
