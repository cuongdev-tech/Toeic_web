ALTER TABLE "test_attempts"
  ADD COLUMN "examSnapshot" JSONB,
  ADD COLUMN "answerRevision" INTEGER NOT NULL DEFAULT 0;
