/**
 * Saved places (per user) and the phone's geofence list. Only the places themselves are stored:
 * never a location history. The phone reports "place X fired at T" only when it had reminders there.
 */
import type { User } from "@prisma/client";
import { prisma } from "./db";
import { HttpError } from "./http";
import { DEFAULT_RADIUS_M, MAX_GEOFENCES, placeKey, validPoint } from "./places";
import { visibleTo } from "./visibility";

export type PlaceInput = { name: string; aliases?: string[]; lat: number; lng: number; radiusM?: number };

const cleanAliases = (a: string[] | undefined) => [...new Set((a ?? []).map((x) => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 10);

export function listPlaces(userId: string) {
  return prisma.place.findMany({ where: { userId }, orderBy: { name: "asc" }, select: { id: true, name: true, aliases: true, lat: true, lng: true, radiusM: true } });
}

/** Save a place; items waiting on "Set this place?" with that name are linked to it. */
export async function savePlace(user: User, p: PlaceInput) {
  const name = p.name.trim().slice(0, 40);
  const radiusM = Math.round(p.radiusM ?? DEFAULT_RADIUS_M);
  if (!name || !validPoint(p.lat, p.lng, radiusM)) throw new HttpError(400, "Bad place");
  if ((await prisma.place.count({ where: { userId: user.id } })) >= 200) throw new HttpError(409, "Too many places");
  const place = await prisma.place.upsert({
    where: { userId_name: { userId: user.id, name } },
    update: { lat: p.lat, lng: p.lng, radiusM, aliases: cleanAliases(p.aliases) },
    create: { userId: user.id, name, lat: p.lat, lng: p.lng, radiusM, aliases: cleanAliases(p.aliases) },
  });
  await linkUnmatched(user.id, place);
  return place;
}

export async function updatePlace(user: User, id: string, p: Partial<PlaceInput>) {
  const cur = await prisma.place.findFirst({ where: { id, userId: user.id } });
  if (!cur) throw new HttpError(404, "Not found");
  const next = { name: p.name?.trim().slice(0, 40) || cur.name, lat: p.lat ?? cur.lat, lng: p.lng ?? cur.lng, radiusM: Math.round(p.radiusM ?? cur.radiusM) };
  if (!validPoint(next.lat, next.lng, next.radiusM)) throw new HttpError(400, "Bad place");
  const place = await prisma.place.update({ where: { id }, data: { ...next, ...(p.aliases ? { aliases: cleanAliases(p.aliases) } : {}) } });
  await linkUnmatched(user.id, place);
  return place;
}

export async function deletePlace(user: User, id: string) {
  const r = await prisma.place.deleteMany({ where: { id, userId: user.id } });
  if (!r.count) throw new HttpError(404, "Not found");
  return { ok: true };
}

async function linkUnmatched(userId: string, place: { id: string; name: string; aliases: string[] }) {
  const keys = new Set([place.name, ...place.aliases].map(placeKey));
  const open = await prisma.item.findMany({
    where: { ownerId: userId, placeId: null, placeName: { not: null }, status: { in: ["inbox", "today"] } },
    select: { id: true, placeName: true },
    take: 500,
  });
  const ids = open.filter((i) => keys.has(placeKey(i.placeName!))).map((i) => i.id);
  if (ids.length) {
    await prisma.item.updateMany({ where: { id: { in: ids } }, data: { placeId: place.id, placeName: place.name } });
    await prisma.item.updateMany({ where: { id: { in: ids }, placeTrigger: null }, data: { placeTrigger: "arrive" } });
  }
}

/**
 * What the phone should watch: this user's places that have open reminders, with those items
 * (most items first, at most MAX_GEOFENCES). Shopping items count when they're tied to a place.
 */
export async function geofencesFor(userId: string) {
  const items = await prisma.item.findMany({
    where: { AND: [visibleTo(userId), { placeId: { not: null }, status: { in: ["inbox", "today"] }, place: { userId } }] },
    select: { id: true, title: true, qty: true, placeId: true, placeTrigger: true },
    take: 1000,
  });
  const byPlace = new Map<string, typeof items>();
  for (const i of items) byPlace.set(i.placeId!, [...(byPlace.get(i.placeId!) ?? []), i]);
  const places = await prisma.place.findMany({ where: { userId, id: { in: [...byPlace.keys()] } } });
  return places
    .map((p) => ({
      id: p.id,
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      radiusM: p.radiusM,
      items: byPlace.get(p.id)!.map((i) => ({ id: i.id, title: i.qty > 1 ? `${i.title} ×${i.qty}` : i.title, trigger: i.placeTrigger ?? "arrive" })),
    }))
    .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name))
    .slice(0, MAX_GEOFENCES);
}

/** "Place X fired at T" from the phone. Nothing else about location is ever received. */
export async function placeFired(userId: string, placeId: string, at: Date, itemIds: string[]) {
  const place = await prisma.place.findFirst({ where: { id: placeId, userId }, select: { id: true } });
  if (!place) throw new HttpError(404, "Not found");
  const when = at.getTime() > Date.now() || Date.now() - at.getTime() > 7 * 86400e3 ? new Date() : at;
  await prisma.$transaction([
    prisma.place.update({ where: { id: placeId }, data: { lastTriggeredAt: when } }),
    prisma.item.updateMany({ where: { AND: [visibleTo(userId), { id: { in: itemIds.slice(0, 50) }, placeId }] }, data: { lastSurfacedAt: when } }),
  ]);
  return { ok: true };
}
