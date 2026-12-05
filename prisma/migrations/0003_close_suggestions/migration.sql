-- CreateEnum
CREATE TYPE "SuggestionType" AS ENUM ('new_item', 'close_item');

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "sourceMessageId" TEXT,
ADD COLUMN     "sourceThreadId" TEXT;

-- AlterTable
ALTER TABLE "Suggestion" ADD COLUMN     "type" "SuggestionType" NOT NULL DEFAULT 'new_item';

-- CreateIndex
CREATE INDEX "Item_ownerId_sourceThreadId_idx" ON "Item"("ownerId", "sourceThreadId");

-- CreateIndex
CREATE INDEX "Suggestion_itemId_type_status_idx" ON "Suggestion"("itemId", "type", "status");


-- At most one pending "looks done?" suggestion per item.
CREATE UNIQUE INDEX "Suggestion_one_pending_close_per_item" ON "Suggestion"("itemId")
  WHERE "type" = 'close_item' AND "status" = 'pending';

-- Backfill: items already accepted from email suggestions get their Gmail thread and message ids.
UPDATE "Item" i
SET "sourceThreadId" = s."threadId",
    "sourceMessageId" = split_part(s."sourceRef", '#', 1)
FROM "Suggestion" s
WHERE s."itemId" = i."id"
  AND s."source" = 'email'
  AND s."type" = 'new_item'
  AND s."status" = 'accepted'
  AND s."threadId" IS NOT NULL
  AND i."sourceThreadId" IS NULL;
