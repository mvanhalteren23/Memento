-- CreateEnum
CREATE TYPE "SuggestionSource" AS ENUM ('email', 'calendar');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('pending', 'accepted', 'dismissed');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Source" ADD VALUE 'email';
ALTER TYPE "Source" ADD VALUE 'calendar';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "calendarSyncEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "calendarSyncedAt" TIMESTAMP(3),
ADD COLUMN     "emailSyncEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailSyncedAt" TIMESTAMP(3),
ADD COLUMN     "outboxSyncedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Suggestion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" "SuggestionSource" NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "threadId" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "kind" "Kind" NOT NULL DEFAULT 'todo',
    "person" TEXT,
    "dueAt" TIMESTAMP(3),
    "remindAt" TIMESTAMP(3),
    "link" TEXT,
    "sender" TEXT,
    "subject" TEXT,
    "reason" TEXT NOT NULL,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'pending',
    "itemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestedRef" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" "SuggestionSource" NOT NULL,
    "ref" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IngestedRef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "allDay" BOOLEAN NOT NULL DEFAULT false,
    "location" TEXT,
    "attendeeCount" INTEGER NOT NULL DEFAULT 0,
    "descriptionSnippet" TEXT,
    "link" TEXT,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Suggestion_userId_status_idx" ON "Suggestion"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Suggestion_userId_source_sourceRef_key" ON "Suggestion"("userId", "source", "sourceRef");

-- CreateIndex
CREATE UNIQUE INDEX "IngestedRef_userId_source_ref_key" ON "IngestedRef"("userId", "source", "ref");

-- CreateIndex
CREATE INDEX "CalendarEvent_userId_start_idx" ON "CalendarEvent"("userId", "start");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarEvent_userId_calendarId_eventId_key" ON "CalendarEvent"("userId", "calendarId", "eventId");

-- AddForeignKey
ALTER TABLE "Suggestion" ADD CONSTRAINT "Suggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestedRef" ADD CONSTRAINT "IngestedRef_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

