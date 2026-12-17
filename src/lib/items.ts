import type { Item, Prisma, User } from "@prisma/client";
import { prisma } from "./db";
import { pushToUser } from "./push";
import { syncReminder } from "./reminders";
import { HttpError } from "./http";
import { dateKey, keyToDbDate } from "./time";
import { canSee, visibleTo } from "./visibility";
import { nudgeAfterFrom } from "./waiting";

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
  placeId: string | null;
  placeTrigger: "arrive" | "leave" | null;
  placeName: string | null;
  aisle: Item["aisle"];
  store: string | null;
  qty: number;
}>;

export async function updateItem(user: User, id: string, patch: ItemPatch) {
  const item = await loadVisible(user.id, id);
  const data: Prisma.ItemUncheckedUpdateInput = {};
  if (patch.title !== undefined) data.title = patch.title.slice(0, 200);
  if (patch.body !== undefined) data.body = patch.body;
  if (patch.kind) {
    data.kind = patch.kind;
    if (patch.kind === "waiting" && !item.nudgeAfter) {
      data.waitingSince = item.waitingSince ?? new Date();
      data.nudgeAfter = nudgeAfterFrom(new Date());
    }
  }
  if (patch.placeId !== undefined) {
    if (patch.placeId) {
      const p = await prisma.place.findFirst({ where: { id: patch.placeId, userId: user.id } });
      if (!p) throw new HttpError(400, "Unknown place");
      data.placeName = p.name;
      if (!item.placeTrigger && patch.placeTrigger === undefined) data.placeTrigger = "arrive";
    }
    data.placeId = patch.placeId;
  }
  if (patch.placeTrigger !== undefined) data.placeTrigger = patch.placeTrigger;
  if (patch.placeName !== undefined) data.placeName = patch.placeName;
  if (patch.aisle !== undefined) data.aisle = patch.aisle;
  if (patch.store !== undefined) data.store = patch.store?.trim() || null;
  if (patch.qty !== undefined) data.qty = patch.qty;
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
    // Unticking a shopping row puts it back on the list.
    if (patch.status === "inbox" && item.status === "done") {
      data.doneAt = null;
      data.doneById = null;
      data.clearedAt = null;
    }
  }
  if (Object.keys(data).length) data.needsCheck = false;
  const updated = await prisma.item.update({ where: { id }, data });
  if (patch.remindAt !== undefined || patch.status) await syncReminder(id);
  if (patch.status === "inbox" && item.status === "done" && item.shopping) await bumpOnUntick(updated.id);
  if (notifyAssignee) await pushToUser(notifyAssignee, { title: `From ${user.name}: ${updated.title}`, url: "/inbox", tag: `assign-${id}` });
  return updated;
}

/** Untick merges back into an unticked duplicate, if one was added meanwhile ("milk" + "milk" -> "milk ×2"). */
async function bumpOnUntick(id: string) {
  const { shoppingKey } = await import("./shopping");
  const me = await prisma.item.findUnique({ where: { id } });
  if (!me) return;
  const others = await prisma.item.findMany({ where: { shopping: true, visibility: "shared_home", status: { in: ["inbox", "today"] }, id: { not: id } }, select: { id: true, title: true, qty: true } });
  const dup = others.find((o) => shoppingKey(o.title) === shoppingKey(me.title));
  if (!dup) return;
  await prisma.$transaction([
    prisma.item.update({ where: { id: dup.id }, data: { qty: { increment: me.qty } } }),
    prisma.item.update({ where: { id }, data: { status: "dropped" } }),
  ]);
}

/** "Clear ticked" on the Shopping view: ticked shopping rows leave the list (they stay in the database as done). */
export async function clearTickedShopping(userId: string, store?: string | null) {
  const r = await prisma.item.updateMany({
    where: { AND: [visibleTo(userId), { shopping: true, status: "done", clearedAt: null }, store ? { store } : {}] },
    data: { clearedAt: new Date() },
  });
  return r.count;
}

/** The Shopping view: open items, plus ticked ones not cleared yet (from the last week). */
export function shoppingItems(userId: string) {
  return listItems(
    userId,
    {
      shopping: true,
      visibility: "shared_home",
      OR: [{ status: { in: ["inbox", "today"] } }, { status: "done", clearedAt: null, doneAt: { gte: new Date(Date.now() - 7 * 86400e3) } }],
    },
    [{ createdAt: "asc" }],
  );
}
