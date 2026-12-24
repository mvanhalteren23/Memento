-- Additive only: repeating to-dos.
CREATE TYPE "Repeat" AS ENUM ('daily', 'weekdays', 'weekly', 'biweekly', 'monthly', 'yearly');

ALTER TABLE "Item" ADD COLUMN "repeat" "Repeat",
ADD COLUMN "repeatDay" INTEGER,
ADD COLUMN "repeatNextId" TEXT;

CREATE INDEX "Item_status_doneAt_idx" ON "Item"("status", "doneAt");
