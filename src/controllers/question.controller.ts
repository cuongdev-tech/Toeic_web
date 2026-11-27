import { Prisma } from '../generated/prisma/client';
import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import {
  MAX_EXPLANATION,
  MAX_QUESTION_TEXT,
  normalizeOption,
  validateDifficulty,
  validateOptions,
  validatePartNumber,
  validateTags,
} from '../utils/exam-validation';

function fail(res: Response, log: unknown): void {
  console.error(log);
  res.status(500).json({ success: false, message: 'Không thể xử lý yêu cầu lúc này.' });
}

export const QuestionController = {
  // 1. Tạo câu hỏi mới
  createQuestion: async (req: Request, res: Response) => {
    try {
      const { groupId, partNumber, questionText, options, correctAnswer, explanation, difficulty, tags } = req.body;

      if (typeof questionText !== 'string' || !questionText.trim() || questionText.length > MAX_QUESTION_TEXT) {
        return res.status(400).json({ success: false, message: `questionText bắt buộc, tối đa ${MAX_QUESTION_TEXT} ký tự.` });
      }
      const part = validatePartNumber(partNumber);
      if (!part.ok) return res.status(400).json({ success: false, message: part.message });
      const parsedOptions = validateOptions(options, part.part);
      if (!parsedOptions.ok) return res.status(400).json({ success: false, message: parsedOptions.message });
      const letter = normalizeOption(correctAnswer);
      if (!letter || !parsedOptions.options.some((o) => o.id === letter)) {
        return res.status(400).json({ success: false, message: 'correctAnswer phải là A-D và nằm trong options.' });
      }
      const parsedDifficulty = difficulty === undefined ? { ok: true as const, difficulty: 'MEDIUM' as const } : validateDifficulty(difficulty);
      if (!parsedDifficulty.ok) return res.status(400).json({ success: false, message: parsedDifficulty.message });
      if (explanation !== undefined && explanation !== null && (typeof explanation !== 'string' || explanation.length > MAX_EXPLANATION)) {
        return res.status(400).json({ success: false, message: `explanation tối đa ${MAX_EXPLANATION} ký tự.` });
      }
      if (groupId) {
        const group = await prisma.questionGroup.findUnique({ where: { id: String(groupId) }, select: { id: true, partNumber: true } });
        if (!group) return res.status(404).json({ success: false, message: 'Không tìm thấy nhóm câu hỏi.' });
        // Câu phải cùng Part với nhóm (kẻo vỡ ngữ cảnh audio/passage + chia Nghe/Đọc + khóa Nghe sai).
        if (group.partNumber !== part.part) {
          return res.status(400).json({ success: false, message: `Câu Part ${part.part} không thể nằm trong nhóm Part ${group.partNumber}.` });
        }
      }

      const newQuestion = await prisma.question.create({
        data: {
          groupId: groupId ? String(groupId) : null,
          partNumber: part.part,
          questionText: questionText.trim(),
          options: parsedOptions.options,
          correctAnswer: letter,
          explanation: explanation ? String(explanation) : null,
          difficulty: parsedDifficulty.difficulty,
          tags: validateTags(tags),
        },
      });

      return res.status(201).json({ success: true, message: 'Tạo câu hỏi thành công', data: newQuestion });
    } catch (error: any) {
      fail(res, `Lỗi createQuestion: ${error?.message}`);
    }
  },

  // 2. Đọc danh sách câu hỏi (Kèm phân trang & filter)
  getAllQuestions: async (req: Request, res: Response) => {
    try {
      const pageRaw = Number(req.query.page);
      const limitRaw = Number(req.query.limit);
      const page = Number.isFinite(pageRaw) ? Math.max(1, Math.floor(pageRaw)) : 1;
      const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 20;
      const skip = (page - 1) * limit;

      const where: any = {};
      if (req.query.difficulty !== undefined) {
        const parsed = validateDifficulty(req.query.difficulty);
        if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
        where.difficulty = parsed.difficulty;
      }
      if (req.query.groupId) where.groupId = String(req.query.groupId);

      const [questions, total] = await Promise.all([
        prisma.question.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        prisma.question.count({ where }),
      ]);

      return res.status(200).json({
        success: true,
        data: questions,
        meta: { total, page, limit },
      });
    } catch (error: any) {
      fail(res, `Lỗi getAllQuestions: ${error?.message}`);
    }
  },

  // 3. API ĐẶC BIỆT: Lấy câu hỏi ngẫu nhiên (Phục vụ việc Auto-generate Đề thi)
  getRandomQuestions: async (req: Request, res: Response) => {
    try {
      const limitRaw = Number(req.query.limit);
      const takeLimit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 10;
      const { difficulty } = req.query;

      // Cách Senior: Sử dụng PostgreSQL Raw Query với RANDOM() để tối ưu tốc độ cho database lớn.
      // Tránh việc load hàng triệu records lên Prisma rồi mới shuffle.

      let randomQuestions;

      if (difficulty) {
        const parsed = validateDifficulty(difficulty);
        if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
        // Query có filter độ khó
        randomQuestions = await prisma.$queryRaw`
          SELECT * FROM "questions"
          WHERE "difficulty" = ${parsed.difficulty}::"Difficulty"
          ORDER BY RANDOM()
          LIMIT ${takeLimit};
        `;
      } else {
        // Query ngẫu nhiên toàn kho
        randomQuestions = await prisma.$queryRaw`
          SELECT * FROM "questions"
          ORDER BY RANDOM()
          LIMIT ${takeLimit};
        `;
      }

      return res.status(200).json({
        success: true,
        message: `Đã bốc ngẫu nhiên ${takeLimit} câu hỏi`,
        data: randomQuestions,
      });
    } catch (error: any) {
      fail(res, `Lỗi getRandomQuestions: ${error?.message}`);
    }
  },

  // 4 & 5. Cập nhật và Xóa (Giữ nguyên cấu trúc chuẩn)
  updateQuestion: async (req: Request, res: Response) => {
    try {
      const { questionText, options, correctAnswer, explanation, difficulty, tags, partNumber, groupId } = req.body;
      const data: Record<string, unknown> = {};
      if (questionText !== undefined) {
        if (typeof questionText !== 'string' || !questionText.trim() || questionText.length > MAX_QUESTION_TEXT) {
          return res.status(400).json({ success: false, message: `questionText không hợp lệ (tối đa ${MAX_QUESTION_TEXT} ký tự).` });
        }
        data.questionText = questionText.trim();
      }
      // Đổi part 2<->khác mà không đổi options có thể làm số đáp án sai chuẩn (Part 2 = 3, còn lại = 4),
      // nên mọi thay đổi part/options/correctAnswer đều đối chiếu trên bộ hiệu lực cuối cùng.
      let parsedPart: number | null = null;
      if (partNumber !== undefined) {
        const parsed = validatePartNumber(partNumber);
        if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
        parsedPart = parsed.part;
        data.partNumber = parsed.part;
      }
      const needsConsistencyCheck = options !== undefined || parsedPart !== null || correctAnswer !== undefined || groupId !== undefined;
      const existingForCheck = needsConsistencyCheck
        ? await prisma.question.findUnique({
          where: { id: req.params.id as string },
          select: { options: true, correctAnswer: true, partNumber: true },
        })
        : null;
      if (needsConsistencyCheck && !existingForCheck) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy câu hỏi.' });
      }
      let nextOptions: Array<{ id: string; text: string }> | null = null;
      if (options !== undefined) {
        const effectivePart = parsedPart ?? existingForCheck!.partNumber;
        const parsed = validateOptions(options, effectivePart);
        if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
        nextOptions = parsed.options;
        data.options = parsed.options;
      } else if (parsedPart !== null && existingForCheck) {
        // Đổi part nhưng giữ options cũ: số đáp án phải vẫn đúng chuẩn part mới.
        const currentOptions = Array.isArray(existingForCheck.options) ? existingForCheck.options.length : 0;
        const expected = parsedPart === 2 ? 3 : 4;
        if (currentOptions !== expected) {
          return res.status(400).json({ success: false, message: `Part ${parsedPart} cần đúng ${expected} đáp án — hãy sửa options cùng lúc.` });
        }
      }
      if (correctAnswer !== undefined) {
        const letter = normalizeOption(correctAnswer);
        if (!letter) {
          return res.status(400).json({ success: false, message: 'correctAnswer phải là A, B, C hoặc D.' });
        }
        data.correctAnswer = letter;
      }
      // correctAnswer mới phải nằm trong options mới (hoặc options hiện tại nếu không sửa options)
      if (data.correctAnswer !== undefined || nextOptions) {
        const effectiveOptions = nextOptions ?? (Array.isArray(existingForCheck!.options) ? (existingForCheck!.options as Array<{ id?: unknown }>) : []);
        const ids = new Set(effectiveOptions.map((o) => String(o?.id).toUpperCase()));
        const effectiveAnswer = (data.correctAnswer as string | undefined) ?? existingForCheck!.correctAnswer;
        if (!ids.has(effectiveAnswer)) {
          return res.status(400).json({ success: false, message: 'correctAnswer phải nằm trong options.' });
        }
      }
      if (explanation !== undefined) {
        if (explanation !== null && (typeof explanation !== 'string' || explanation.length > MAX_EXPLANATION)) {
          return res.status(400).json({ success: false, message: `explanation tối đa ${MAX_EXPLANATION} ký tự.` });
        }
        data.explanation = explanation || null;
      }
      if (difficulty !== undefined) {
        const parsed = validateDifficulty(difficulty);
        if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
        data.difficulty = parsed.difficulty;
      }
      if (tags !== undefined) data.tags = validateTags(tags);
      if (groupId !== undefined) {
        if (groupId) {
          const group = await prisma.questionGroup.findUnique({ where: { id: String(groupId) }, select: { id: true, partNumber: true } });
          if (!group) return res.status(404).json({ success: false, message: 'Không tìm thấy nhóm câu hỏi.' });
          const effectivePart = parsedPart ?? existingForCheck?.partNumber;
          if (effectivePart !== undefined && group.partNumber !== effectivePart) {
            return res.status(400).json({ success: false, message: `Câu Part ${effectivePart} không thể nằm trong nhóm Part ${group.partNumber}.` });
          }
          data.groupId = String(groupId);
        } else {
          data.groupId = null;
        }
      }
      const updatedQuestion = await prisma.question.update({
        where: { id: req.params.id as string },
        data: data as any,
      });
      return res.status(200).json({ success: true, message: 'Cập nhật thành công', data: updatedQuestion });
    } catch (error: any) {
      if (error?.code === 'P2025') {
        return res.status(404).json({ success: false, message: 'Không tìm thấy câu hỏi.' });
      }
      fail(res, `Lỗi updateQuestion: ${error?.message}`);
    }
  },

  deleteQuestion: async (req: Request, res: Response) => {
    try {
      const id = req.params.id as string;
      // Xóa câu hỏi sẽ cascade sang TestQuestion + AttemptAnswer (làm thay đổi
      // lịch sử bài thi cũ), nên chặn khi câu đã có lượt trả lời — trừ khi force.
      const [answerCount, linkCount, standardTests, frozenAnswerCount] = await Promise.all([
        prisma.attemptAnswer.count({ where: { questionId: id } }),
        prisma.testQuestion.count({ where: { questionId: id } }),
        prisma.testQuestion.findMany({
          where: { questionId: id, test: { format: 'STANDARD', status: 'PUBLISHED' } },
          select: { test: { select: { title: true } } },
          take: 3,
        }),
        prisma.attemptAnswer.count({
          where: { questionId: id, attempt: { examSnapshot: { not: Prisma.DbNull } } },
        }),
      ]);
      // Câu thuộc đề chuẩn đã publish: cấm xóa kể cả force (sẽ vỡ cấu trúc 200 câu).
      if (standardTests.length) {
        const names = standardTests.map((l) => `"${l.test.title}"`).join(', ');
        return res.status(409).json({
          success: false,
          message: `Câu hỏi thuộc đề chuẩn TOEIC đã xuất bản (${names}). Hãy đưa đề về DRAFT, gỡ câu khỏi đề rồi mới xóa.`,
          data: { answerCount, linkCount },
        });
      }
      const publishedVersion = await prisma.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "test_versions" WHERE jsonb_path_exists("snapshot",
          '$.questions[*] ? (@.id == $question)', jsonb_build_object('question', ${id}::text)) LIMIT 1
      `;
      if (publishedVersion.length) {
        return res.status(409).json({ success: false, message: 'Câu đã có trong phiên bản đề xuất bản.' });
      }
      if (frozenAnswerCount > 0) {
        return res.status(409).json({ success: false, message: 'Câu hỏi thuộc một lượt thi đã lưu. Hãy gỡ câu khỏi đề thay vì xóa.' });
      }
      if (answerCount > 0 && req.query.force !== 'true') {
        return res.status(409).json({
          success: false,
          message: `Câu hỏi đã có ${answerCount} lượt trả lời trong lịch sử thi. Xóa sẽ làm thay đổi kết quả cũ.`,
          data: { answerCount, linkCount, forceHint: 'Thêm ?force=true để xóa buộc.' },
        });
      }
      try {
        if (answerCount > 0) {
          // Force: AttemptAnswer Restrict + Question.group Restrict nên phải xóa đáp án
          // lịch sử và gỡ khỏi nhóm trước trong cùng transaction, nếu không delete luôn
          // dính P2003 và nút "xóa buộc" không bao giờ chạy được.
          await prisma.$transaction([
            prisma.attemptAnswer.deleteMany({ where: { questionId: id } }),
            prisma.question.update({ where: { id }, data: { groupId: null } }),
            prisma.question.delete({ where: { id } }),
          ]);
        } else {
          await prisma.question.delete({ where: { id } });
        }
      } catch (e: any) {
        // FK Restrict: câu còn trong nhóm -> 409 hướng dẫn thay vì 500
        if (e?.code === 'P2003') {
          return res.status(409).json({ success: false, message: 'Câu hỏi còn ràng buộc (nhóm/đề/lịch sử). Hãy gỡ khỏi nhóm và đề trước khi xóa.' });
        }
        if (e?.code === 'P2025') {
          return res.status(404).json({ success: false, message: 'Không tìm thấy câu hỏi.' });
        }
        throw e;
      }
      try {
        await prisma.auditLog.create({
          data: {
            actorId: req.user!.id,
            action: req.query.force === 'true' ? 'QUESTION_FORCE_DELETED' : 'QUESTION_DELETED',
            entity: 'Question',
            entityId: id,
            metadata: { answerCount, linkCount },
          },
        });
      } catch (auditError) {
        console.error(`[audit] QUESTION_DELETED ${id} không ghi được log:`, auditError);
      }
      return res.status(200).json({ success: true, message: 'Xóa câu hỏi thành công' });
    } catch (error: any) {
      fail(res, `Lỗi deleteQuestion: ${error?.message}`);
    }
  },

  // 6 & 7. Gắn / gỡ từ vựng (kho chung) vào câu hỏi để gợi ý khi review.
  attachWord: async (req: Request, res: Response) => {
    try {
      const questionId = req.params.id as string;
      const wordId = String(req.body.wordId || '');
      if (!wordId) {
        return res.status(400).json({ success: false, message: 'Thiếu wordId.' });
      }
      const [question, word] = await Promise.all([
        prisma.question.findUnique({ where: { id: questionId }, select: { id: true } }),
        prisma.topicWord.findUnique({ where: { id: wordId }, select: { id: true } }),
      ]);
      if (!question) return res.status(404).json({ success: false, message: 'Không tìm thấy câu hỏi.' });
      if (!word) return res.status(404).json({ success: false, message: 'Không tìm thấy từ vựng.' });
      try {
        await prisma.questionWord.create({ data: { questionId, wordId } });
      } catch (e: any) {
        // P2002 = đã gắn rồi → coi như thành công idempotent.
        if (e?.code !== 'P2002') throw e;
      }
      return res.status(201).json({ success: true, message: 'Đã gắn từ vào câu hỏi.' });
    } catch (error: any) {
      fail(res, `Lỗi attachWord: ${error?.message}`);
    }
  },

  detachWord: async (req: Request, res: Response) => {
    try {
      await prisma.questionWord.deleteMany({
        where: { questionId: req.params.id as string, wordId: String(req.params.wordId) },
      });
      return res.status(200).json({ success: true, message: 'Đã gỡ từ khỏi câu hỏi.' });
    } catch (error: any) {
      fail(res, `Lỗi detachWord: ${error?.message}`);
    }
  }
};
