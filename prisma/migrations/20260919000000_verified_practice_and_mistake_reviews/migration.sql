BEGIN;

ALTER TABLE "practice_sessions" ADD COLUMN "clientId" TEXT, ADD COLUMN "verified" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "practice_sessions_userId_clientId_key" ON "practice_sessions"("userId", "clientId");

CREATE TABLE "practice_grade_credits" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "sessionId" TEXT NOT NULL REFERENCES "practice_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "practice_grade_credits_sessionId_idx" ON "practice_grade_credits"("sessionId");

CREATE TABLE "mistake_reviews" (
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "questionId" TEXT NOT NULL REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "selectedOption" TEXT NOT NULL,
  "isCorrect" BOOLEAN NOT NULL,
  "nextReviewAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "mistake_reviews_pkey" PRIMARY KEY ("userId", "questionId")
);
CREATE INDEX "mistake_reviews_userId_nextReviewAt_idx" ON "mistake_reviews"("userId", "nextReviewAt");
CREATE INDEX "mistake_reviews_questionId_idx" ON "mistake_reviews"("questionId");

CREATE INDEX "vocabularies_userId_nextReviewDate_idx" ON "vocabularies"("userId", "nextReviewDate");
CREATE INDEX "test_questions_questionId_idx" ON "test_questions"("questionId");
CREATE INDEX "questions_partNumber_difficulty_idx" ON "questions"("partNumber", "difficulty");

COMMIT;
