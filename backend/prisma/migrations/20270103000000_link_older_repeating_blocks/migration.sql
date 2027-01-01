-- Recurring time blocks made before seriesId existed aren't linked, so "this and
-- all upcoming" isn't offered for them. Each set was saved by a single insert,
-- so its blocks share their owner, title and creation time: give each such group
-- one seriesId. Nothing else about a block changes, and blocks that are already
-- linked are left alone.
WITH older_sets AS (
  SELECT "userId", "title", "createdAt", gen_random_uuid()::text AS "seriesId"
  FROM "schedules"
  WHERE "seriesId" IS NULL
  GROUP BY "userId", "title", "createdAt"
  HAVING count(*) > 1
)
UPDATE "schedules" AS block
SET "seriesId" = older_sets."seriesId"
FROM older_sets
WHERE block."seriesId" IS NULL
  AND block."userId" = older_sets."userId"
  AND block."title" = older_sets."title"
  AND block."createdAt" = older_sets."createdAt";
