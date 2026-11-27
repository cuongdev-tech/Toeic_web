-- The original migration created the PascalCase tables. Later migrations
-- assumed the normalized core already existed, including on databases that
-- were initialized with Prisma db push before those migrations were added.
DO $migration$
BEGIN
  IF to_regclass('users') IS NOT NULL
     AND to_regclass('tests') IS NOT NULL
     AND to_regclass('questions') IS NOT NULL
     AND to_regclass('question_groups') IS NOT NULL
     AND to_regclass('test_questions') IS NOT NULL
     AND to_regclass('test_attempts') IS NOT NULL
     AND to_regclass('attempt_answers') IS NOT NULL
     AND to_regclass('vocabularies') IS NOT NULL THEN
    RETURN;
  END IF;

  IF to_regclass('"User"') IS NULL OR to_regclass('"Test"') IS NULL
     OR to_regclass('"Question"') IS NULL OR to_regclass('"TestResult"') IS NULL
     OR to_regclass('"UserAnswer"') IS NULL OR to_regclass('"Vocabulary"') IS NULL THEN
    RAISE EXCEPTION 'Cannot upgrade a database with an incomplete legacy TOEIC schema';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "UserAnswer" GROUP BY "testResultId", "questionId" HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Resolve duplicate legacy answers for the same result and question before upgrading';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "Vocabulary" GROUP BY "userId", LOWER("word") HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Resolve duplicate legacy vocabulary for the same user and word before upgrading';
  END IF;

  CREATE TYPE "TestStatus" AS ENUM ('DRAFT', 'PUBLISHED');
  CREATE TYPE "AttemptStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'ABANDONED');
  CREATE TYPE "Difficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

  ALTER TABLE "User" RENAME TO "users";
  ALTER TABLE "users" RENAME CONSTRAINT "User_pkey" TO "users_pkey";
  ALTER INDEX "User_email_key" RENAME TO "users_email_key";
  ALTER TABLE "users" ADD COLUMN "updatedAt" TIMESTAMP(3);
  UPDATE "users" SET "fullName" = COALESCE("fullName", "email"), "updatedAt" = "createdAt";
  ALTER TABLE "users" ALTER COLUMN "fullName" SET NOT NULL, ALTER COLUMN "updatedAt" SET NOT NULL;

  ALTER TABLE "Test" RENAME TO "tests";
  ALTER TABLE "tests" RENAME CONSTRAINT "Test_pkey" TO "tests_pkey";
  -- Legacy tests were all visible to students.
  ALTER TABLE "tests"
    ALTER COLUMN "duration" DROP DEFAULT,
    ADD COLUMN "status" "TestStatus" NOT NULL DEFAULT 'PUBLISHED',
    ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
  ALTER TABLE "tests" ALTER COLUMN "status" SET DEFAULT 'DRAFT', ALTER COLUMN "updatedAt" DROP DEFAULT;

  CREATE TABLE "question_groups" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT,
    "partNumber" INTEGER NOT NULL,
    "audioUrl" TEXT,
    "imageUrl" TEXT,
    "passageText" TEXT,
    "transcript" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
  );
  CREATE INDEX "question_groups_partNumber_idx" ON "question_groups"("partNumber");

  ALTER TABLE "Question" RENAME TO "questions";
  ALTER TABLE "questions" RENAME CONSTRAINT "Question_pkey" TO "questions_pkey";
  ALTER TABLE "questions"
    ADD COLUMN "groupId" TEXT,
    ALTER COLUMN "partNumber" SET DEFAULT 1,
    ADD COLUMN "difficulty" "Difficulty" NOT NULL DEFAULT 'MEDIUM',
    ADD COLUMN "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
  ALTER TABLE "questions" ALTER COLUMN "updatedAt" DROP DEFAULT;
  UPDATE "questions" SET "questionText" = '' WHERE "questionText" IS NULL;
  ALTER TABLE "questions" ALTER COLUMN "questionText" SET NOT NULL;

  -- The legacy model stored media per question and had no group identity.
  INSERT INTO "question_groups" ("id", "partNumber", "audioUrl", "imageUrl", "passageText", "updatedAt")
  SELECT "id", "partNumber", "audioUrl", "imageUrl", "groupText", "updatedAt"
  FROM "questions"
  WHERE "partNumber" IN (3, 4, 6, 7)
     OR "audioUrl" IS NOT NULL OR "imageUrl" IS NOT NULL OR "groupText" IS NOT NULL;
  UPDATE "questions" AS question
    SET "groupId" = question."id"
    FROM "question_groups" AS question_group WHERE question_group."id" = question."id";
  -- Preserve ownership until the existing migration adds question_groups.testId.
  CREATE TABLE "_legacy_question_group_owners" AS
  SELECT "groupId", "testId" FROM "questions" WHERE "groupId" IS NOT NULL;
  ALTER TABLE "questions" ADD CONSTRAINT "questions_groupId_fkey"
    FOREIGN KEY ("groupId") REFERENCES "question_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  CREATE INDEX "questions_groupId_idx" ON "questions"("groupId");

  CREATE TABLE "test_questions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "testId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    CONSTRAINT "test_questions_testId_fkey"
      FOREIGN KEY ("testId") REFERENCES "tests"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "test_questions_questionId_fkey"
      FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE
  );
  CREATE UNIQUE INDEX "test_questions_testId_questionId_key" ON "test_questions"("testId", "questionId");
  CREATE INDEX "test_questions_testId_idx" ON "test_questions"("testId");
  INSERT INTO "test_questions" ("id", "testId", "questionId", "orderIndex")
  SELECT "id", "testId", "id",
    (ROW_NUMBER() OVER (PARTITION BY "testId" ORDER BY "partNumber", "id"))::INTEGER
  FROM "questions";

  ALTER TABLE "questions"
    DROP CONSTRAINT "Question_testId_fkey",
    DROP COLUMN "testId",
    DROP COLUMN "groupText",
    DROP COLUMN "audioUrl",
    DROP COLUMN "imageUrl";

  ALTER TABLE "TestResult" RENAME TO "test_attempts";
  ALTER TABLE "test_attempts" RENAME CONSTRAINT "TestResult_pkey" TO "test_attempts_pkey";
  ALTER TABLE "test_attempts" RENAME CONSTRAINT "TestResult_userId_fkey" TO "test_attempts_userId_fkey";
  ALTER TABLE "test_attempts" RENAME CONSTRAINT "TestResult_testId_fkey" TO "test_attempts_testId_fkey";
  ALTER TABLE "test_attempts"
    ADD COLUMN "status" "AttemptStatus" NOT NULL DEFAULT 'SUBMITTED',
    ADD COLUMN "timeRemaining" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "cheatWarningCount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "skillAnalytics" JSONB,
    ADD COLUMN "startedAt" TIMESTAMP(3),
    ALTER COLUMN "listeningScore" DROP NOT NULL,
    ALTER COLUMN "readingScore" DROP NOT NULL,
    ALTER COLUMN "totalScore" DROP NOT NULL,
    ALTER COLUMN "submittedAt" DROP NOT NULL,
    ALTER COLUMN "submittedAt" DROP DEFAULT;
  UPDATE "test_attempts" SET "startedAt" = "submittedAt";
  ALTER TABLE "test_attempts"
    ALTER COLUMN "status" SET DEFAULT 'IN_PROGRESS',
    ALTER COLUMN "timeRemaining" DROP DEFAULT,
    ALTER COLUMN "startedAt" SET DEFAULT CURRENT_TIMESTAMP,
    ALTER COLUMN "startedAt" SET NOT NULL;
  CREATE INDEX "test_attempts_userId_idx" ON "test_attempts"("userId");
  CREATE INDEX "test_attempts_testId_idx" ON "test_attempts"("testId");
  CREATE INDEX "test_attempts_status_idx" ON "test_attempts"("status");

  ALTER TABLE "UserAnswer" RENAME TO "attempt_answers";
  ALTER TABLE "attempt_answers" RENAME COLUMN "testResultId" TO "attemptId";
  ALTER TABLE "attempt_answers" RENAME COLUMN "selectedAnswer" TO "selectedOption";
  ALTER TABLE "attempt_answers" RENAME CONSTRAINT "UserAnswer_pkey" TO "attempt_answers_pkey";
  ALTER TABLE "attempt_answers" RENAME CONSTRAINT "UserAnswer_questionId_fkey" TO "attempt_answers_questionId_fkey";
  ALTER TABLE "attempt_answers"
    DROP CONSTRAINT "UserAnswer_testResultId_fkey",
    ALTER COLUMN "selectedOption" DROP NOT NULL,
    ALTER COLUMN "isCorrect" DROP NOT NULL,
    ADD CONSTRAINT "attempt_answers_attemptId_fkey"
      FOREIGN KEY ("attemptId") REFERENCES "test_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  CREATE UNIQUE INDEX "attempt_answers_attemptId_questionId_key" ON "attempt_answers"("attemptId", "questionId");
  CREATE INDEX "attempt_answers_attemptId_idx" ON "attempt_answers"("attemptId");

  ALTER TABLE "Vocabulary" RENAME TO "vocabularies";
  ALTER TABLE "vocabularies" RENAME CONSTRAINT "Vocabulary_pkey" TO "vocabularies_pkey";
  ALTER TABLE "vocabularies"
    DROP CONSTRAINT "Vocabulary_userId_fkey",
    ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD CONSTRAINT "vocabularies_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  ALTER TABLE "vocabularies" ALTER COLUMN "updatedAt" DROP DEFAULT;
  CREATE INDEX "vocabularies_userId_idx" ON "vocabularies"("userId");
END;
$migration$;
