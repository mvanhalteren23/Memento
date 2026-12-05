/**
 * Linked Android phones. Each phone gets its own random token; only its SHA-256 is stored,
 * so a database leak can't be replayed. Tokens can be revoked from Settings.
 *
 * A request's token is checked for shape *before* any database work, so junk or missing
 * tokens are refused without waking the database.
 */
import { createHash, randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "./db";
import { isAllowed } from "./env";
import { HttpError } from "./http";

export const DEVICE_TOKEN_PREFIX = "mdt1_";
const TOKEN_RE = /^mdt1_[A-Za-z0-9_-]{43}$/;
/** lastUsedAt is refreshed at most this often (fewer writes). */
const TOUCH_MS = 3600e3;
export const MAX_ACTIVE_DEVICES = 10;

export function newDeviceToken(): string {
  return DEVICE_TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** The device token in "Authorization: Bearer mdt1_…", or null if there is none or it's malformed. */
export function bearerDeviceToken(authHeader: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(authHeader ?? "");
  if (!m || !TOKEN_RE.test(m[1])) return null;
  return m[1];
}

export async function createDevice(user: User, name: string) {
  const active = await prisma.device.count({ where: { userId: user.id, revokedAt: null } });
  if (active >= MAX_ACTIVE_DEVICES) throw new HttpError(409, "Too many linked phones. Revoke one first.");
  const token = newDeviceToken();
  const device = await prisma.device.create({
    data: { userId: user.id, name: name.trim().slice(0, 60) || "Android phone", tokenHash: hashDeviceToken(token) },
    select: { id: true, name: true, createdAt: true },
  });
  // The token is returned exactly once, here. It is never stored or shown again.
  return { device, token };
}

export function listDevices(userId: string) {
  return prisma.device.findMany({
    where: { userId },
    orderBy: [{ revokedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
    select: { id: true, name: true, createdAt: true, lastUsedAt: true, revokedAt: true },
    take: 50,
  });
}

/** Revoke one of *your own* devices. Someone else's device id is a 404. */
export async function revokeDevice(user: User, id: string) {
  const r = await prisma.device.updateMany({ where: { id, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count === 0) {
    const mine = await prisma.device.findFirst({ where: { id, userId: user.id }, select: { id: true } });
    if (!mine) throw new HttpError(404, "Not found");
  }
  return { ok: true };
}

/**
 * The user behind a device token, or throws 401. The token's shape is checked first
 * (no database work for junk). Revoked devices and people removed from ALLOWED_EMAILS are refused.
 */
export async function deviceUser(req: Request): Promise<{ user: User; deviceId: string }> {
  const token = bearerDeviceToken(req.headers.get("authorization"));
  if (!token) throw new HttpError(401, "Bad device token");
  const device = await prisma.device.findUnique({ where: { tokenHash: hashDeviceToken(token) }, include: { user: true } });
  if (!device || device.revokedAt || !isAllowed(device.user.email)) throw new HttpError(401, "Bad device token");
  if (!device.lastUsedAt || Date.now() - device.lastUsedAt.getTime() > TOUCH_MS) {
    await prisma.device.update({ where: { id: device.id }, data: { lastUsedAt: new Date() } });
  }
  return { user: device.user, deviceId: device.id };
}

/** True when the request carries an Authorization header (so it must be a device, not a browser session). */
export function hasBearer(req: Request): boolean {
  return /^Bearer\s/i.test(req.headers.get("authorization") ?? "");
}
