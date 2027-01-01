-- Habits can be planned for chosen weekdays and linked to a goal. Both are
-- optional, so existing habits keep working exactly as before: no days means
-- every day, and no goal means unlinked.

-- AlterTable
ALTER TABLE "habits" ADD COLUMN     "daysOfWeek" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "goalId" TEXT;

-- CreateIndex
CREATE INDEX "habits_goalId_idx" ON "habits"("goalId");

-- AddForeignKey
ALTER TABLE "habits" ADD CONSTRAINT "habits_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
