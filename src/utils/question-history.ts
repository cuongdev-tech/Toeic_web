import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';

type QuestionHistory = {
  questionId: string;
  partNumber: number;
  isCorrect: boolean;
  timesSeen: number;
  wrongCount: number;
  lastSelected: string | null;
  lastTestTitle: string;
  lastAt: Date | null;
  nextReviewAt: Date | null;
  resolved: boolean;
  latestCorrect: boolean;
};

export function readQuestionHistory(userId: string, part = 0, search = ''): Promise<QuestionHistory[]> {
  const partFilter = part >= 1 && part <= 7 ? Prisma.sql`AND question."partNumber" = ${part}` : Prisma.empty;
  const searchFilter = search ? Prisma.sql`AND position(lower(${search}) in lower(question."questionText")) > 0` : Prisma.empty;
  return prisma.$queryRaw<QuestionHistory[]>`
    WITH history AS (
      SELECT DISTINCT ON (answer."questionId")
        answer."questionId", question."partNumber", answer."isCorrect",
        answer."selectedOption", attempt."submittedAt", attempt."id" AS "attemptId",
        test."title",
        COUNT(*) OVER (PARTITION BY answer."questionId")::int AS "timesSeen",
        COUNT(*) FILTER (WHERE NOT answer."isCorrect") OVER (PARTITION BY answer."questionId")::int AS "wrongCount"
      FROM "attempt_answers" answer
      JOIN "test_attempts" attempt ON attempt."id" = answer."attemptId"
      JOIN "questions" question ON question."id" = answer."questionId"
      JOIN "tests" test ON test."id" = attempt."testId"
      WHERE attempt."userId" = ${userId} AND attempt."status" = 'SUBMITTED' AND answer."isCorrect" IS NOT NULL
        ${partFilter}
        ${searchFilter}
      ORDER BY answer."questionId", attempt."submittedAt" DESC NULLS LAST, attempt."id" DESC
    )
    SELECT history."questionId", history."partNumber", history."isCorrect", history."timesSeen", history."wrongCount",
      CASE WHEN review."userId" IS NOT NULL THEN review."selectedOption" ELSE history."selectedOption" END AS "lastSelected",
      CASE WHEN review."userId" IS NOT NULL THEN 'Luyện lại' ELSE history."title" END AS "lastTestTitle",
      COALESCE(review."updatedAt", history."submittedAt") AS "lastAt",
      review."nextReviewAt",
      COALESCE(review."isCorrect" AND review."nextReviewAt" > ${new Date()}, history."isCorrect") AS "resolved",
      COALESCE(review."isCorrect", history."isCorrect") AS "latestCorrect"
    FROM history
    LEFT JOIN "mistake_reviews" review ON review."questionId" = history."questionId" AND review."userId" = ${userId}
      AND (history."submittedAt" IS NULL OR review."updatedAt" > history."submittedAt")
    ORDER BY history."submittedAt" DESC NULLS LAST, history."attemptId" DESC, history."questionId"
  `;
}
