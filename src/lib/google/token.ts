import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/**
 * Checks "Authorization: Bearer <GOOGLE_SCRIPT_TOKEN>" from the Apps Script.
 * Compares SHA-256 digests in constant time (equal lengths, no early exit).
 */
export function scriptTokenOk(authHeader: string | null | undefined, expected = process.env.GOOGLE_SCRIPT_TOKEN): boolean {
  if (!expected || expected.length < 24) return false; // refuse weak or missing config
  const m = /^Bearer\s+(.+)$/i.exec(authHeader ?? "");
  if (!m) return false;
  return timingSafeEqual(digest(m[1].trim()), digest(expected));
}
