BEGIN;

-- CreateEnum
CREATE TYPE "ExamSection" AS ENUM ('FULL', 'LISTENING', 'READING');

-- CreateEnum
CREATE TYPE "ContentRole" AS ENUM ('EDITOR', 'REVIEWER');

-- CreateEnum
CREATE TYPE "ReviewState" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "contentRole" "ContentRole",
ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "totpLastStep" INTEGER,
ADD COLUMN     "totpPendingSecret" TEXT,
ADD COLUMN     "totpPendingUntil" TIMESTAMP(3),
ADD COLUMN     "totpSecret" TEXT;

-- AlterTable
ALTER TABLE "tests" ADD COLUMN     "authorId" TEXT,
ADD COLUMN     "reviewState" "ReviewState" NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "test_attempts" ADD COLUMN     "partSeconds" JSONB,
ADD COLUMN     "section" "ExamSection" NOT NULL DEFAULT 'FULL';

-- AlterTable
ALTER TABLE "vocabularies" ADD COLUMN     "audioUrl" TEXT,
ADD COLUMN     "collection" TEXT,
ADD COLUMN     "example" TEXT,
ADD COLUMN     "missCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reviewCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "mistake_reviews" ADD COLUMN     "correctCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reviewCount" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "study_records" (
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "study_records_pkey" PRIMARY KEY ("userId","kind","key")
);

-- CreateTable
CREATE TABLE "test_versions" (
    "id" TEXT NOT NULL,
    "testId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "test_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_reports" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_verifications" (
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verifications_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "study_records_userId_kind_createdAt_idx" ON "study_records"("userId", "kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "test_versions_testId_number_key" ON "test_versions"("testId", "number");

-- CreateIndex
CREATE INDEX "content_reports_resolvedAt_createdAt_idx" ON "content_reports"("resolvedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "content_reports_userId_attemptId_questionId_category_key" ON "content_reports"("userId", "attemptId", "questionId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "email_verifications_tokenHash_key" ON "email_verifications"("tokenHash");

-- CreateIndex
CREATE INDEX "tests_authorId_idx" ON "tests"("authorId");

-- CreateIndex
CREATE INDEX "vocabularies_userId_collection_idx" ON "vocabularies"("userId", "collection");

-- AddForeignKey
ALTER TABLE "tests" ADD CONSTRAINT "tests_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_records" ADD CONSTRAINT "study_records_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_versions" ADD CONSTRAINT "test_versions_testId_fkey" FOREIGN KEY ("testId") REFERENCES "tests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_verifications" ADD CONSTRAINT "email_verifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Separate active attempts per skill while retaining the original full-test guard.
DROP INDEX "test_attempts_one_in_progress";
CREATE UNIQUE INDEX "test_attempts_one_in_progress" ON "test_attempts"("userId", "testId", "section") WHERE "status" = 'IN_PROGRESS';

UPDATE "tests" SET "reviewState" = 'PUBLISHED' WHERE "status" = 'PUBLISHED';
UPDATE "mistake_reviews" SET "correctCount" = CASE WHEN "isCorrect" THEN 1 ELSE 0 END;

COMMIT;
