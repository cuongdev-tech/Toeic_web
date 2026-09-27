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

      await prisma.practiceSession.create({
        data: { userId, kind, partNumber, total, correct, seconds },
      });
      res.status(201).json({ success: true, message: 'Đã ghi nhận phiên luyện.' });
    } catch (error) {
      console.error('[PracticeSession Error]:', error);
      res.status(500).json({ success: false, message: 'Không thể ghi nhận phiên luyện lúc này.' });
    }
  },
};
