-- Convert Game.status from free text to an enum without losing existing rows.
CREATE TYPE "GameStatus" AS ENUM ('PLANNING', 'PLAYING', 'COMPLETED', 'DROPPED');

UPDATE "Game" SET "status" = 'PLANNING'
WHERE "status" NOT IN ('PLANNING', 'PLAYING', 'COMPLETED', 'DROPPED');

ALTER TABLE "Game" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Game" ALTER COLUMN "status" TYPE "GameStatus" USING "status"::"GameStatus";
ALTER TABLE "Game" ALTER COLUMN "status" SET DEFAULT 'PLANNING';

-- Ratings are half-star steps stored as 10..100. Older rows could hold 0 for "no rating".
UPDATE "Game" SET "rating" = NULL
WHERE "rating" IS NOT NULL AND ("rating" < 10 OR "rating" > 100 OR "rating" % 10 <> 0);

ALTER TABLE "Game" ADD CONSTRAINT "Game_rating_check"
  CHECK ("rating" IS NULL OR ("rating" BETWEEN 10 AND 100 AND "rating" % 10 = 0));

-- Deleting a user removes their library.
ALTER TABLE "Game" DROP CONSTRAINT "Game_userId_fkey";
ALTER TABLE "Game" ADD CONSTRAINT "Game_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Library pages filter by user and status, newest first.
CREATE INDEX "Game_userId_status_updatedAt_idx" ON "Game"("userId", "status", "updatedAt");
