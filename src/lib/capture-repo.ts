import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import type { CaptureInput, CaptureRepo, SavedCapture } from "./capture";
import type { ItemDraft } from "./sort";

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
  };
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
  async createWithPlaceholder(input: CaptureInput, placeholder: ItemDraft, now: Date) {
    try {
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
              ownerId: input.userId,
              assigneeId: input.forUserId ?? null,
              visibility: input.shared ? "shared_home" : "private",
              area: input.shared ? "home" : placeholder.area,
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
    const projects = await prisma.project.findMany({ where: { ownerId: c.userId }, select: { id: true, name: true } });
    return { ...pick(c), projects };
  },
  async applySort(captureId, drafts) {
    return prisma.$transaction(async (tx) => {
      const cap = await tx.capture.findUniqueOrThrow({ where: { id: captureId } });
      const placeholder = await tx.item.findFirst({ where: { captureId }, orderBy: { createdAt: "asc" } });
      const shared = {
        ownerId: cap.userId,
        assigneeId: cap.forUserId,
        visibility: cap.shared ? ("shared_home" as const) : ("private" as const),
        fromName: fromNameOf(cap.context),
      };
      const ids: string[] = [];
      const [first, ...rest] = drafts;
      // If Matt already edited or finished the placeholder, leave it alone and only add the extras.
      const untouched = placeholder && placeholder.status === "inbox" && placeholder.needsCheck && placeholder.updatedAt.getTime() - placeholder.createdAt.getTime() < 1000;
      if (placeholder && untouched) {
        await tx.item.update({ where: { id: placeholder.id }, data: { ...itemData(first), area: cap.shared ? "home" : first.area } });
        ids.push(placeholder.id);
      } else if (placeholder) {
        ids.push(placeholder.id);
      } else {
        rest.unshift(first);
      }
      for (const d of rest) {
        const it = await tx.item.create({ data: { ...itemData(d), ...shared, captureId, area: cap.shared ? "home" : d.area } });
        ids.push(it.id);
      }
      await tx.capture.update({ where: { id: captureId }, data: { sortState: "sorted", sortError: null, sortTries: { increment: 1 } } });
      return ids;
    });
  },
  async markSortFailed(captureId, error) {
    await prisma.capture.update({ where: { id: captureId }, data: { sortState: "failed", sortError: error, sortTries: { increment: 1 } } });
  },
};
