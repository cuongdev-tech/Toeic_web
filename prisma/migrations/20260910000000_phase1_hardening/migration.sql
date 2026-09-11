-- Phase 1 hardening: RefreshToken + revoke support, unique/index chống race & trùng, FK an toàn giữ lịch sử

-- 0. Dedup sổ tay từ vựng trước khi gắn unique (seed cũ tạo trùng userId+word)
DELETE FROM "vocabularies" a USING "vocabularies" b
WHERE a."userId" = b."userId"
  AND a."word" = b."word"
  AND (b."createdAt" < a."createdAt" OR (b."createdAt" = a."createdAt" AND b."id" < a."id"));

-- 1. User: cờ bắt đổi mật khẩu sau khi admin reset
ALTER TABLE "users" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

-- 2. Bảng refresh token (xoay vòng + revoke được)
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "refresh_tokens_jti_key" ON "refresh_tokens"("jti");
CREATE UNIQUE INDEX "refresh_tokens_tokenHash_key" ON "refresh_tokens"("tokenHash");
CREATE INDEX "refresh_tokens_userId_idx" ON "refresh_tokens"("userId");
CREATE INDEX "refresh_tokens_expiresAt_idx" ON "refresh_tokens"("expiresAt");
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. FK an toàn: xóa User/Test/Question/Group không lặng lẽ xóa lịch sử thi & audit log
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_actorId_fkey";
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "questions" DROP CONSTRAINT "questions_groupId_fkey";
ALTER TABLE "questions" ADD CONSTRAINT "questions_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "question_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "test_attempts" DROP CONSTRAINT "test_attempts_userId_fkey";
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "test_attempts" DROP CONSTRAINT "test_attempts_testId_fkey";
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_testId_fkey" FOREIGN KEY ("testId") REFERENCES "tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "attempt_answers" DROP CONSTRAINT "attempt_answers_questionId_fkey";
ALTER TABLE "attempt_answers" ADD CONSTRAINT "attempt_answers_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4. Unique chống race & trùng dữ liệu
CREATE UNIQUE INDEX "test_questions_testId_orderIndex_key" ON "test_questions"("testId", "orderIndex");
CREATE UNIQUE INDEX "vocabularies_userId_word_key" ON "vocabularies"("userId", "word");
CREATE UNIQUE INDEX "vocab_topics_title_key" ON "vocab_topics"("title");
CREATE UNIQUE INDEX "topic_words_topicId_word_key" ON "topic_words"("topicId", "word");

-- 5. Index cho sort/filter thường dùng (tránh full-scan khi lớn)
CREATE INDEX "users_createdAt_idx" ON "users"("createdAt");
CREATE INDEX "tests_createdAt_idx" ON "tests"("createdAt");
CREATE INDEX "questions_createdAt_idx" ON "questions"("createdAt");
CREATE INDEX "test_attempts_userId_testId_status_idx" ON "test_attempts"("userId", "testId", "status");
CREATE INDEX "test_attempts_startedAt_idx" ON "test_attempts"("startedAt");
