-- Additive only: new enum values, nullable/defaulted columns, new indexes and one new table.
-- Part 1: "Looks done?" close suggestions. Part 2: the Android app.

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

-- ---------------- Android app ----------------

-- Captures and suggestions that come from text messages read on Matt's phone.
ALTER TYPE "Source" ADD VALUE 'message';
ALTER TYPE "SuggestionSource" ADD VALUE 'message';

-- "from Naomi" tag on items made from her texts.
ALTER TABLE "Item" ADD COLUMN "fromName" TEXT;

-- Names Naomi appears under in Matt's messaging apps (empty = her Memento name).
ALTER TABLE "User" ADD COLUMN "messagesSyncedAt" TIMESTAMP(3),
ADD COLUMN "partnerContactNames" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Linked phones. Only the SHA-256 of each device token is stored.
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Device_tokenHash_key" ON "Device"("tokenHash");
CREATE INDEX "Device_userId_idx" ON "Device"("userId");
ALTER TABLE "Device" ADD CONSTRAINT "Device_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
