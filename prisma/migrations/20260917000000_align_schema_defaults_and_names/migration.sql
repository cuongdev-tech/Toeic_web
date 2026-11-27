BEGIN;

DO $migration$
BEGIN
  IF to_regclass('"_legacy_question_group_owners"') IS NOT NULL THEN
    UPDATE "question_groups" AS question_group
      SET "testId" = owners."testId"
      FROM "_legacy_question_group_owners" AS owners
      WHERE question_group."id" = owners."groupId" AND question_group."testId" IS NULL;
    DROP TABLE "_legacy_question_group_owners";
  END IF;
END;
$migration$;

ALTER TABLE "questions" ALTER COLUMN "tags" SET DEFAULT ARRAY[]::TEXT[];

ALTER INDEX IF EXISTS "practice_sessions_user_created_idx"
  RENAME TO "practice_sessions_userId_createdAt_idx";

ALTER TABLE "practice_sessions"
  DROP CONSTRAINT "practice_sessions_userId_fkey",
  ADD CONSTRAINT "practice_sessions_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
