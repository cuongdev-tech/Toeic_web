BEGIN;

ALTER TABLE "users" ADD COLUMN "leaderboardVisible" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "rate_limit_buckets" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "count" INTEGER NOT NULL,
  "resetAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "rate_limit_buckets_resetAt_idx" ON "rate_limit_buckets"("resetAt");

COMMIT;
