-- Additive only: new enums/enum values, nullable or defaulted columns, new tables and indexes.
-- Shopping mode, waiting-on items, place reminders, and the Build Queue.
-- (The full-text "search" column on Item is managed by migration 0001 and left alone.)

-- CreateEnum
CREATE TYPE "Aisle" AS ENUM ('produce', 'dairy_eggs', 'meat_fish', 'bakery', 'pantry', 'frozen', 'drinks', 'household', 'personal_care', 'other');

-- CreateEnum
CREATE TYPE "PlaceTrigger" AS ENUM ('arrive', 'leave');

-- CreateEnum
CREATE TYPE "BuildStatus" AS ENUM ('queued', 'running', 'pr_ready', 'failed');

-- AlterEnum
ALTER TYPE "Kind" ADD VALUE 'waiting';

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "aisle" "Aisle",
ADD COLUMN     "clearedAt" TIMESTAMP(3),
ADD COLUMN     "nudgeAfter" TIMESTAMP(3),
ADD COLUMN     "nudgedAt" TIMESTAMP(3),
ADD COLUMN     "personEmail" TEXT,
ADD COLUMN     "placeId" TEXT,
ADD COLUMN     "placeName" TEXT,
ADD COLUMN     "placeTrigger" "PlaceTrigger",
ADD COLUMN     "qty" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "shopping" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "store" TEXT,
ADD COLUMN     "waitingSince" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "githubBranch" TEXT;

-- AlterTable
ALTER TABLE "Suggestion" ADD COLUMN     "personEmail" TEXT,
ADD COLUMN     "since" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Place" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "radiusM" INTEGER NOT NULL DEFAULT 150,
    "lastTriggeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Place_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuildPrompt" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "dependsOn" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "runId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BuildPrompt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuildRun" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "repo" TEXT NOT NULL,
    "branch" TEXT NOT NULL,
    "prompts" JSONB NOT NULL,
    "status" "BuildStatus" NOT NULL DEFAULT 'queued',
    "ghRunId" TEXT,
    "runUrl" TEXT,
    "prUrl" TEXT,
    "error" TEXT,
    "dispatchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BuildRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Place_userId_name_key" ON "Place"("userId", "name");

-- CreateIndex
CREATE INDEX "BuildPrompt_projectId_position_idx" ON "BuildPrompt"("projectId", "position");

-- CreateIndex
CREATE INDEX "BuildRun_projectId_dispatchedAt_idx" ON "BuildRun"("projectId", "dispatchedAt");

-- CreateIndex
CREATE INDEX "Item_placeId_idx" ON "Item"("placeId");

-- CreateIndex
CREATE INDEX "Item_kind_status_idx" ON "Item"("kind", "status");

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_placeId_fkey" FOREIGN KEY ("placeId") REFERENCES "Place"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Place" ADD CONSTRAINT "Place_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildPrompt" ADD CONSTRAINT "BuildPrompt_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildPrompt" ADD CONSTRAINT "BuildPrompt_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildPrompt" ADD CONSTRAINT "BuildPrompt_runId_fkey" FOREIGN KEY ("runId") REFERENCES "BuildRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildRun" ADD CONSTRAINT "BuildRun_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildRun" ADD CONSTRAINT "BuildRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

