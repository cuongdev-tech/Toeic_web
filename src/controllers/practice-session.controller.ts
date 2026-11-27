import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../utils/auth-tokens';
import { Request, Response } from 'express';
import { prisma } from '../config/prisma';

const KINDS = ['PRACTICE', 'LISTENING', 'QUIZ', 'MATCH', 'SPEAK'] as const;

export const PracticeSessionController = {
  /**
   * POST /api/v1/practice-sessions — ghi 1 phiên luyện nhẹ.
   * FE gọi fire-and-forget khi vào màn result (lỗi thì bỏ qua, không chặn UX).
   * Dùng để mở rộng streak (nộp bài HOẶC luyện giữ streak) + accuracy Part cho analytics.
   */
  create: async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }

      const kind = typeof req.body.kind === 'string' ? req.body.kind.trim().toUpperCase() : '';
      if (!(KINDS as readonly string[]).includes(kind)) {
        res.status(400).json({ success: false, message: 'kind phải là PRACTICE, LISTENING, QUIZ, MATCH hoặc SPEAK.' });
        return;
      }

      // partNumber null với QUIZ/MATCH trộn nhiều Part; PRACTICE/LISTENING nên có 1-7
      // (thiếu vẫn nhận để khỏi mất session vì 1 field phụ).
      let partNumber: number | null = null;
      if (req.body.partNumber !== undefined && req.body.partNumber !== null) {
        const p = Number(req.body.partNumber);
        if (!Number.isInteger(p) || p < 1 || p > 7) {
          res.status(400).json({ success: false, message: 'partNumber phải từ 1 đến 7.' });
          return;
        }
        partNumber = p;
      }

      const total = Number(req.body.total);
      const correct = Number(req.body.correct);
      if (!Number.isInteger(total) || total < 1 || total > 200) {
        res.status(400).json({ success: false, message: 'total phải từ 1 đến 200.' });
        return;
      }
      if (!Number.isInteger(correct) || correct < 0 || correct > total) {
        res.status(400).json({ success: false, message: 'correct phải từ 0 đến total.' });
        return;
      }

      let seconds = 0;
      if (req.body.seconds !== undefined && req.body.seconds !== null) {
        const s = Number(req.body.seconds);
        if (!Number.isFinite(s) || s < 0) {
          res.status(400).json({ success: false, message: 'seconds không hợp lệ.' });
          return;
        }
        seconds = Math.min(86400, Math.floor(s));
      }

      const clientId = req.body.clientId;
      if (clientId !== undefined && (typeof clientId !== 'string' || !/^[0-9a-f-]{36}$/i.test(clientId))) {
        res.status(400).json({ success: false, message: 'ID phiên luyện không hợp lệ.' });
        return;
      }
      if (req.body.receipts !== undefined && (!Array.isArray(req.body.receipts) || req.body.receipts.length > 200)) {
        res.status(400).json({ success: false, message: 'Dữ liệu kết quả không hợp lệ.' });
        return;
      }
      const receipts = new Map<string, { questionId: string; setId: string; correct: boolean; mini: boolean }>();
      if (kind === 'PRACTICE' || kind === 'LISTENING') {
        for (const receipt of req.body.receipts ?? []) {
          if (typeof receipt !== 'string' || receipt.length > 1024) continue;
          try {
            const result = jwt.verify(receipt, getJwtSecret(), { algorithms: ['HS256'] });
            if (typeof result === 'object' && result.kind === 'practice-result' && result.id === userId &&
                typeof result.setId === 'string' && typeof result.questionId === 'string' && typeof result.correct === 'boolean' &&
                (partNumber === null || result.partNumber === partNumber)) {
              receipts.set(result.questionId, { questionId: result.questionId, setId: result.setId, correct: result.correct, mini: result.mini === true });
            }
          } catch { /* Expired or invalid grade receipt. */ }
        }
      }

      const recorded = await prisma.$transaction(async (tx) => {
        // Serialize per account so the same set and retry cannot earn credit twice.
        await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
        if (clientId && await tx.practiceSession.findUnique({ where: { userId_clientId: { userId, clientId } } })) {
          return false;
        }
        const setIds = [...new Set([...receipts.values()].map(({ setId }) => setId))];
        const priorCredits = await tx.practiceGradeCredit.findMany({ where: { id: { in: setIds } }, select: { id: true } });
        const used = new Set(priorCredits.map(({ id }) => id));
        const usable = [...receipts.values()].filter(({ setId }) => !used.has(setId));
        const verified = usable.length >= 3;
        const session = await tx.practiceSession.create({
          data: {
            userId, kind, partNumber, seconds, clientId, verified,
            total: verified ? usable.length : total,
            correct: verified ? usable.filter((row) => row.correct).length : correct,
          },
        });
        const evidence = verified ? usable : usable.filter(row => row.mini);
        if (evidence.length) {
          await tx.practiceGradeCredit.createMany({
            data: [...new Set(evidence.map(({ setId }) => setId))].map((id) => ({ id, sessionId: session.id })),
          });
          const questions = await tx.question.findMany({
            where: { id: { in: evidence.map(row => row.questionId) } },
            select: { id: true, partNumber: true, difficulty: true },
          });
          const results = new Map(evidence.map(row => [row.questionId, row]));
          const rows = questions.map(q => ({
            questionId: q.id, part: q.partNumber, difficulty: q.difficulty,
            correct: results.get(q.id)!.correct, mini: results.get(q.id)!.mini,
          }));
          await tx.studyRecord.createMany({ data: rows.map(value => ({
            userId, kind: 'PRACTICE_EVIDENCE', key: `${session.id}:${value.questionId}`, value,
          })) });
          for (const value of rows) {
            const key = value.questionId;
            await tx.studyRecord.upsert({
              where: { userId_kind_key: { userId, kind: 'PRACTICE_LATEST', key } },
              create: { userId, kind: 'PRACTICE_LATEST', key, value }, update: { value },
            });
          }
        }
        return true;
      });
      res.status(recorded ? 201 : 200).json({ success: true, message: 'Đã ghi nhận phiên luyện.' });
    } catch (error) {
      console.error('[PracticeSession Error]:', error);
      res.status(500).json({ success: false, message: 'Không thể ghi nhận phiên luyện lúc này.' });
    }
  },
};
