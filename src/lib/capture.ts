/**
 * Capture pipeline. Step 1 (save) never depends on AI. Step 2 (sort) may fail,
 * and the placeholder item survives as "needs check".
 *
 * Database access goes through CaptureRepo so the rules can be tested without Postgres.
 */
import type { PlaceRef } from "./places";
import { ItemDraft, normalizeSortItems, placeholderDraft } from "./sort";

export type Source = "phone" | "voice" | "share" | "watch" | "claude" | "gemini" | "message";

/** Quick add from the Shopping view: context { shopping: true }. */
export function isShoppingCapture(context: unknown): boolean {
  return !!context && typeof context === "object" && (context as Record<string, unknown>).shopping === true;
}

export type CaptureInput = {
  userId: string;
  clientId: string;
  rawText: string;
  source: Source;
  context?: Record<string, unknown> | null;
  forUserId?: string | null;
  shared?: boolean;
};

export type SavedCapture = {
  id: string;
  userId: string;
  rawText: string;
  forUserId: string | null;
  shared: boolean;
  capturedAt: Date;
};

export interface CaptureRepo {
  findByClientId(clientId: string): Promise<SavedCapture | null>;
  /** Same user, same text, captured at or after `since`: a double tap. */
  findRecentDuplicate(userId: string, rawText: string, since: Date): Promise<SavedCapture | null>;
  /** Save the capture and its placeholder item in one transaction. */
  createWithPlaceholder(input: CaptureInput, placeholder: ItemDraft | null, now: Date): Promise<SavedCapture>;
  getForSort(captureId: string): Promise<(SavedCapture & { projects: { id: string; name: string }[]; places?: PlaceRef[]; sortState?: string }) | null>;
  /** The user's saved places (for "when I get home"). */
  placesFor?(userId: string): Promise<PlaceRef[]>;
  /** Shopping duplicate guard: bump an unticked item with the same name; returns its id, or null. */
  bumpShopping?(userId: string, title: string): Promise<string | null>;
  /** Replace the placeholder with sorted items (first draft updates it, the rest are new). */
  applySort(captureId: string, drafts: ItemDraft[]): Promise<string[]>;
  markSortFailed(captureId: string, error: string): Promise<void>;
}

export type Sorter = (input: { rawText: string; now: Date; projects: { name: string }[]; source?: string }) => Promise<unknown>;

export const DUPLICATE_WINDOW_MS = 15_000;
export const MAX_CAPTURE_LENGTH = 10_000;

export async function saveCapture(
  repo: CaptureRepo,
  input: CaptureInput,
  now = new Date(),
): Promise<{ capture: SavedCapture; created: boolean }> {
  const rawText = input.rawText.trim().slice(0, MAX_CAPTURE_LENGTH);
  if (!rawText) throw new Error("empty capture");
  if (!input.clientId || input.clientId.length > 100) throw new Error("bad clientId");

  const existing = await repo.findByClientId(input.clientId);
  if (existing) {
    if (existing.userId !== input.userId) throw new Error("clientId belongs to another user");
    return { capture: existing, created: false };
  }
  const dup = await repo.findRecentDuplicate(input.userId, rawText, new Date(now.getTime() - DUPLICATE_WINDOW_MS));
  if (dup) return { capture: dup, created: false };

  const shopping = isShoppingCapture(input.context);
  const places = repo.placesFor ? await repo.placesFor(input.userId) : [];
  const placeholder = placeholderDraft(rawText, now, { shopping, places });
  // "milk" quick-added while an unticked "milk" is on the list: bump it to "milk ×2" instead.
  if (shopping && !rawText.includes("\n") && repo.bumpShopping && (await repo.bumpShopping(input.userId, placeholder.title))) {
    const capture = await repo.createWithPlaceholder({ ...input, rawText }, null, now);
    return { capture, created: true };
  }
  const capture = await repo.createWithPlaceholder({ ...input, rawText }, placeholder, now);
  return { capture, created: true };
}

export async function sortCapture(
  repo: CaptureRepo,
  sorter: Sorter,
  captureId: string,
  now = new Date(),
): Promise<{ ok: boolean; itemIds: string[]; error?: string }> {
  const cap = await repo.getForSort(captureId);
  if (!cap) return { ok: false, itemIds: [], error: "not found" };
  if (cap.sortState === "sorted") return { ok: true, itemIds: [] }; // e.g. a bumped shopping duplicate
  try {
    // Dates are read relative to when Matt said it, not when sorting ran (retries can be hours later).
    const said = cap.capturedAt ?? now;
    const raw = await sorter({ rawText: cap.rawText, now: said, projects: cap.projects });
    const drafts = normalizeSortItems(raw, { rawText: cap.rawText, now: said, projects: cap.projects, places: cap.places });
    const itemIds = await repo.applySort(captureId, drafts);
    return { ok: true, itemIds };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await repo.markSortFailed(captureId, msg.slice(0, 500));
    return { ok: false, itemIds: [], error: msg };
  }
}
