import type { Item, Prisma, User } from "@prisma/client";
import { prisma } from "./db";
import { pushToUser } from "./push";
import { syncReminder } from "./reminders";
import { HttpError } from "./http";
import { dateKey, keyToDbDate } from "./time";
import { canSee, visibleTo } from "./visibility";

export const itemInclude = {
  owner: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true } },
  doneBy: { select: { id: true, name: true } },
  project: { select: { id: true, name: true } },
} satisfies Prisma.ItemInclude;

export type ItemWithPeople = Prisma.ItemGetPayload<{ include: typeof itemInclude }>;

/** Load an item the user may see, or 404 (never reveal that a private item exists). */
export async function loadVisible(userId: string, id: string): Promise<Item> {
  const item = await prisma.item.findUnique({ where: { id } });
  if (!item || !canSee(item, userId)) throw new HttpError(404, "Not found");
  return item;
}

export function listItems(userId: string, where: Prisma.ItemWhereInput, orderBy: Prisma.ItemOrderByWithRelationInput[] = [{ createdAt: "desc" }]) {
  return prisma.item.findMany({ where: { AND: [visibleTo(userId), where] }, include: itemInclude, orderBy, take: 300 });
}

export async function markDone(user: User, id: string) {
  const item = await loadVisible(user.id, id);
  if (item.status === "done") return item;
  const updated = await prisma.item.update({
    where: { id },
    data: { status: "done", doneAt: new Date(), doneById: user.id, focusOrder: null },
  });
  await syncReminder(id);
  // Tell whoever sent it (e.g. Naomi's "For Matt" item) that it's done.
  if (item.ownerId !== user.id && (item.assigneeId === user.id || item.visibility === "private")) {
    await pushToUser(item.ownerId, { title: `${user.name} finished: ${item.title}`, url: "/", tag: `done-${id}` });
  }
  return updated;
}

export async function snooze(user: User, id: string, minutes = 60) {
  await loadVisible(user.id, id);
  const remindAt = new Date(Date.now() + minutes * 60e3);
  const updated = await prisma.item.update({ where: { id }, data: { remindAt, reminderSentAt: null } });
  await syncReminder(id);
  return updated;
}

export async function promote(user: User, id: string) {
  await loadVisible(user.id, id);
  return prisma.item.update({ where: { id }, data: { kind: "todo", status: "inbox", needsCheck: false } });
}

export type ItemPatch = Partial<{
  title: string;
  body: string | null;
  kind: Item["kind"];
  area: Item["area"];
  projectId: string | null;
  person: string | null;
  status: Item["status"];
  dueAt: string | null;
  remindAt: string | null;
  assigneeId: string | null;
  visibility: Item["visibility"];
}>;

export async function updateItem(user: User, id: string, patch: ItemPatch) {
  const item = await loadVisible(user.id, id);
  const data: Prisma.ItemUncheckedUpdateInput = {};
  if (patch.title !== undefined) data.title = patch.title.slice(0, 200);
  if (patch.body !== undefined) data.body = patch.body;
  if (patch.kind) data.kind = patch.kind;
  if (patch.area !== undefined) data.area = patch.area;
  if (patch.person !== undefined) data.person = patch.person;
  if (patch.projectId !== undefined) {
    if (patch.projectId) {
      const p = await prisma.project.findFirst({ where: { id: patch.projectId, ownerId: user.id } });
      if (!p) throw new HttpError(400, "Unknown project");
    }
    data.projectId = patch.projectId;
  }
  if (patch.dueAt !== undefined) data.dueAt = patch.dueAt ? new Date(patch.dueAt) : null;
  if (patch.remindAt !== undefined) {
    data.remindAt = patch.remindAt ? new Date(patch.remindAt) : null;
    data.reminderSentAt = null;
  }
  // Only the owner can change who can see an item.
  if (patch.visibility && item.ownerId === user.id) data.visibility = patch.visibility;
  let notifyAssignee: string | null = null;
  if (patch.assigneeId !== undefined) {
    if (patch.assigneeId) {
      const u = await prisma.user.findUnique({ where: { id: patch.assigneeId } });
      if (!u) throw new HttpError(400, "Unknown user");
      if (patch.assigneeId !== item.assigneeId && patch.assigneeId !== user.id) notifyAssignee = patch.assigneeId;
    }
    data.assigneeId = patch.assigneeId;
  }
  if (patch.status) {
    data.status = patch.status;
    if (patch.status === "done") {
      return markDone(user, id);
    }
    if (patch.status === "today") {
      data.todayDate = keyToDbDate(dateKey(new Date()));
      if (!item.assigneeId && patch.assigneeId === undefined) data.assigneeId = user.id;
      const last = await prisma.item.aggregate({ where: { AND: [visibleTo(user.id), { status: "today" }] }, _max: { focusOrder: true } });
      data.focusOrder = (last._max.focusOrder ?? 0) + 1;
    }
    if (patch.status === "inbox" || patch.status === "dropped") data.focusOrder = null;
  }
  if (Object.keys(data).length) data.needsCheck = false;
  const updated = await prisma.item.update({ where: { id }, data });
  if (patch.remindAt !== undefined || patch.status) await syncReminder(id);
  if (notifyAssignee) await pushToUser(notifyAssignee, { title: `From ${user.name}: ${updated.title}`, url: "/inbox", tag: `assign-${id}` });
  return updated;
}
