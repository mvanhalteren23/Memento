import { beforeEach, describe, expect, it } from "vitest";
import { CaptureInput, CaptureRepo, saveCapture, SavedCapture, sortCapture } from "@/lib/capture";
import { ItemDraft } from "@/lib/sort";
import { zonedToUtc } from "@/lib/time";

type StoredItem = ItemDraft & { id: string; captureId: string; ownerId: string };

/** In-memory stand-in for the Prisma repo. */
class FakeRepo implements CaptureRepo {
  captures: (SavedCapture & { clientId: string; sortState: string; sortError?: string })[] = [];
  items: StoredItem[] = [];
  n = 0;
  async findByClientId(clientId: string) {
    return this.captures.find((c) => c.clientId === clientId) ?? null;
  }
  async findRecentDuplicate(userId: string, rawText: string, since: Date) {
    return this.captures.find((c) => c.userId === userId && c.rawText === rawText && c.capturedAt >= since) ?? null;
  }
  async createWithPlaceholder(input: CaptureInput, placeholder: ItemDraft, now: Date) {
    const cap = {
      id: `c${++this.n}`,
      userId: input.userId,
      clientId: input.clientId,
      rawText: input.rawText,
      forUserId: input.forUserId ?? null,
      shared: !!input.shared,
      capturedAt: now,
      sortState: "pending",
    };
    this.captures.push(cap);
    this.items.push({ ...placeholder, id: `i${++this.n}`, captureId: cap.id, ownerId: input.userId });
    return cap;
  }
  async getForSort(id: string) {
    const c = this.captures.find((x) => x.id === id);
    return c ? { ...c, projects: [] } : null;
  }
  async applySort(captureId: string, drafts: ItemDraft[]) {
    const ph = this.items.find((i) => i.captureId === captureId)!;
    Object.assign(ph, drafts[0]);
    const ids = [ph.id];
    for (const d of drafts.slice(1)) {
      const id = `i${++this.n}`;
      this.items.push({ ...d, id, captureId, ownerId: ph.ownerId });
      ids.push(id);
    }
    this.captures.find((c) => c.id === captureId)!.sortState = "sorted";
    return ids;
  }
  async markSortFailed(captureId: string, error: string) {
    const c = this.captures.find((x) => x.id === captureId)!;
    c.sortState = "failed";
    c.sortError = error;
  }
}

const now = zonedToUtc(2026, 12, 3, 8, 15);
const input = (o: Partial<CaptureInput> = {}): CaptureInput => ({
  userId: "m",
  clientId: "dev-1",
  rawText: "remind me to call the dentist tomorrow at 10",
  source: "phone",
  ...o,
});

let repo: FakeRepo;
beforeEach(() => {
  repo = new FakeRepo();
});

describe("saveCapture", () => {
  it("saves the raw text and a placeholder before any AI", async () => {
    const { capture, created } = await saveCapture(repo, input(), now);
    expect(created).toBe(true);
    expect(repo.items).toHaveLength(1);
    expect(repo.items[0]).toMatchObject({ captureId: capture.id, needsCheck: true });
    expect(repo.items[0].remindAt?.toISOString()).toBe(zonedToUtc(2026, 12, 4, 10).toISOString());
  });

  it("a retried submission with the same clientId is stored once", async () => {
    await saveCapture(repo, input(), now);
    const again = await saveCapture(repo, input(), new Date(now.getTime() + 60_000));
    expect(again.created).toBe(false);
    expect(repo.captures).toHaveLength(1);
    expect(repo.items).toHaveLength(1);
  });

  it("a double tap (new clientId, same text within seconds) is stored once", async () => {
    await saveCapture(repo, input(), now);
    const again = await saveCapture(repo, input({ clientId: "dev-2" }), new Date(now.getTime() + 3_000));
    expect(again.created).toBe(false);
    expect(repo.captures).toHaveLength(1);
  });

  it("the same text later is a new capture", async () => {
    await saveCapture(repo, input(), now);
    const later = await saveCapture(repo, input({ clientId: "dev-3" }), new Date(now.getTime() + 60_000));
    expect(later.created).toBe(true);
  });

  it("refuses a clientId that belongs to another user", async () => {
    await saveCapture(repo, input(), now);
    await expect(saveCapture(repo, input({ userId: "n" }), now)).rejects.toThrow();
  });

  it("rejects empty text", async () => {
    await expect(saveCapture(repo, input({ rawText: "   " }), now)).rejects.toThrow();
  });
});

describe("sortCapture", () => {
  it("keeps the capture and its item when the AI fails", async () => {
    const { capture } = await saveCapture(repo, input(), now);
    const res = await sortCapture(repo, async () => {
      throw new Error("529 overloaded");
    }, capture.id, now);
    expect(res.ok).toBe(false);
    expect(repo.captures[0]).toMatchObject({ sortState: "failed", sortError: "529 overloaded" });
    expect(repo.items).toHaveLength(1);
    expect(repo.items[0].needsCheck).toBe(true);
    expect(repo.items[0].title).toBe("Call the dentist tomorrow at 10");
  });

  it("splits one capture into several items", async () => {
    const { capture } = await saveCapture(repo, input({ rawText: "send Dave the quote, buy dog food, idea: ramps" }), now);
    const res = await sortCapture(
      repo,
      async () => [
        { title: "Send Dave the quote", kind: "followup", person: "Dave", confidence: 0.9 },
        { title: "Buy dog food", confidence: 0.9 },
        { title: "Ramps", kind: "idea", confidence: 0.9 },
      ],
      capture.id,
      now,
    );
    expect(res.ok).toBe(true);
    expect(repo.items.map((i) => i.kind)).toEqual(["followup", "todo", "idea"]);
    expect(repo.items.every((i) => i.captureId === capture.id)).toBe(true);
  });
});
