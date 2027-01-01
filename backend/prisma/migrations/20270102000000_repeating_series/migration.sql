-- Tasks and time blocks created together as a repeating set share a seriesId,
-- so "this and all upcoming" can find the rest. Optional: everything that
-- exists already stays on its own.

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "seriesId" TEXT;

-- AlterTable
ALTER TABLE "schedules" ADD COLUMN     "seriesId" TEXT;

-- CreateIndex
CREATE INDEX "tasks_seriesId_idx" ON "tasks"("seriesId");

-- CreateIndex
CREATE INDEX "schedules_seriesId_idx" ON "schedules"("seriesId");
