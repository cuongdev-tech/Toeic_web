import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/prisma';
import { getJwtSecret } from '../utils/auth-tokens';
import { parseQueryTags } from '../utils/exam-validation';

type Candidate = { id: string; groupId: string | null; partNumber: number; difficulty: string; tags: string[] };
type History = { id: string; correct: boolean };

function chooseGroups(groups: Candidate[][], limit: number, unseen: Set<string> | null) {
  const combinations: ({ rows: Candidate[]; priority: number } | undefined)[] = [{ rows: [], priority: 0 }];
  for (const group of groups) {
    const size = group.length;
    const priority = unseen ? group.filter(q => unseen.has(q.id)).length : 0;
    for (let count = limit; count >= size; count--) {
      const previous = combinations[count - size];
      if (previous && (!combinations[count] || combinations[count]!.priority < previous.priority + priority)) {
        combinations[count] = { rows: [...previous.rows, ...group], priority: previous.priority + priority };
      }
    }
  }
  const ranked = combinations.slice(1).filter((choice): choice is { rows: Candidate[]; priority: number } => !!choice)
    .sort((a, b) => b.priority - a.priority || b.rows.length - a.rows.length);
  return ranked[0]?.rows
    ?? [...groups].sort((a, b) => a.length - b.length)[0] ?? [];
}

export async function prepareMiniTest(req: Request, res: Response) {
  const { parts, perPart, difficulty = '', tags: rawTags, mode = 'random', attemptId } = req.body ?? {};
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > 7 || parts.some(part => !Number.isInteger(part) || part < 1 || part > 7)
      || !Number.isInteger(perPart) || perPart < 1 || perPart > 20
      || !['', 'EASY', 'MEDIUM', 'HARD'].includes(difficulty) || !['random', 'unseen', 'wrong'].includes(mode)
      || (attemptId !== undefined && (mode !== 'wrong' || typeof attemptId !== 'string' || !/^[\w-]{1,80}$/.test(attemptId)))) {
    return res.status(400).json({ success: false, message: 'Cấu hình đề mini không hợp lệ.' });
  }
  const selected: number[] = [...new Set<number>(parts)].sort((a, b) => a - b);
  const tags = parseQueryTags(rawTags);
  const userId = req.user!.id;
  const specific = attemptId ? await prisma.testAttempt.findFirst({
    where: { id: attemptId, userId, status: 'SUBMITTED' },
    select: { answers: { where: { isCorrect: false }, select: { questionId: true } } },
  }) : null;
  if (attemptId && !specific) return res.status(404).json({ success: false, message: 'Không tìm thấy lượt thi đã nộp.' });
  const history = specific ? specific.answers.map(answer => ({ id: answer.questionId, correct: false })) : mode === 'random' ? [] : await prisma.$queryRaw<History[]>`
    SELECT DISTINCT ON (id) id, correct FROM (
      SELECT aa."questionId" AS id, aa."isCorrect" AS correct, a."submittedAt" AS recorded_at
      FROM "attempt_answers" aa JOIN "test_attempts" a ON a."id" = aa."attemptId"
      WHERE a."userId" = ${userId} AND a."status" = 'SUBMITTED' AND aa."isCorrect" IS NOT NULL
      UNION ALL
      SELECT s."key", (s."value"->>'correct')::boolean, s."updatedAt"
      FROM "study_records" s WHERE s."userId" = ${userId} AND s."kind" = 'PRACTICE_LATEST'
      UNION ALL
      SELECT r."questionId", r."isCorrect", r."updatedAt" FROM "mistake_reviews" r WHERE r."userId" = ${userId}
    ) history ORDER BY id, recorded_at DESC NULLS LAST
  `;
  const candidates = await prisma.$queryRaw<Candidate[]>`
    SELECT q."id", q."groupId", q."partNumber", q."difficulty"::text AS difficulty, q."tags"
    FROM "questions" q LEFT JOIN "question_groups" g ON g."id" = q."groupId"
    WHERE q."partNumber" = ANY(${selected}::int[])
      AND (${mode} = 'wrong' AND q."id" = ANY(${history.filter(row => !row.correct).map(row => row.id)}::text[])
        OR ${mode} <> 'wrong' AND NOT EXISTS (
          SELECT 1 FROM "tests" t
          WHERE (t."status" = 'DRAFT' OR t."format" = 'STANDARD')
            AND (t."id" = g."testId" OR EXISTS (
              SELECT 1 FROM "test_questions" l WHERE l."testId" = t."id" AND l."questionId" = q."id"
            ))
        ))
    ORDER BY q."createdAt", q."id"
  `;
  const completed = new Set(history.map(row => row.id));
  const unseen = mode === 'unseen' ? new Set(candidates.filter(row => !completed.has(row.id)).map(row => row.id)) : null;
  const summary = [];
  const ids: string[] = [];
  for (const part of selected) {
    const buckets = new Map<string, Candidate[]>();
    for (const q of candidates.filter(row => row.partNumber === part)) {
      const key = [3, 4, 6, 7].includes(part) && q.groupId ? q.groupId : q.id;
      const bucket = buckets.get(key) ?? [];
      bucket.push(q);
      buckets.set(key, bucket);
    }
    const groups = [...buckets.values()].filter(group => group.length <= 20 && group.some(q =>
      (!difficulty || q.difficulty === difficulty) && (!tags.length || q.tags.some(tag => tags.includes(tag))),
    ));
    for (let i = groups.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [groups[i], groups[j]] = [groups[j], groups[i]];
    }
    const picked = chooseGroups(groups, perPart, unseen);
    summary.push({ part, available: groups.reduce((sum, group) => sum + group.length, 0), selected: picked.length });
    ids.push(...picked.map(q => q.id));
  }
  const items = await prisma.question.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, questionText: true, partNumber: true, groupId: true, options: true,
      group: { select: { audioUrl: true, imageUrl: true, passageText: true } },
    },
  });
  const byId = new Map(items.map(q => [q.id, q]));
  const questions = ids.flatMap(id => {
    const q = byId.get(id);
    if (!q) return [];
    if (q.partNumber > 4 || !q.group) return [q];
    const group = { ...q.group, passageText: /^(?:SHUTTLE SERVICE|COURSE SCHEDULE|PRINT SERVICE MENU|WORKSHOP SCHEDULE)\r?\n/
      .test(q.group.passageText ?? '') ? q.group.passageText : null };
    return [q.partNumber <= 2 && group.audioUrl
      ? { ...q, group, questionText: q.partNumber === 1 ? 'Choose the statement that describes the photograph.' : 'Choose the best response you hear.',
        options: q.partNumber === 1 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C'] }
      : { ...q, group }];
  });
  const setId = randomUUID();
  const tickets = selected.flatMap(part => {
    const questionIds = questions.filter(q => q.partNumber === part).map(q => q.id);
    return questionIds.length ? [{ questionIds, token: jwt.sign({
      kind: 'practice-set', id: userId, questions: questionIds, mini: true,
    }, getJwtSecret(), { algorithm: 'HS256', expiresIn: '24h', jwtid: setId }) }] : [];
  });
  return res.json({ success: true, data: { id: setId, questions, summary, tickets } });
}
