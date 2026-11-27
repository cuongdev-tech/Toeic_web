import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { questionImportFormat } from '../middlewares/upload.middleware';
import {
  MAX_EXPLANATION,
  MAX_QUESTION_TEXT,
  normalizeOption,
  validateDifficulty,
  validateOptions,
  validatePartNumber,
  validateTags,
  validateTranscript,
} from '../utils/exam-validation';
import { getStandardLockMessage, getStructureReport } from '../utils/test-structure';

function fail(res: Response, log: unknown, message = 'Không thể xử lý yêu cầu lúc này.'): void {
  console.error(log);
  res.status(500).json({ success: false, message });
}

/** Tạo link câu hỏi vào đề với orderIndex tiếp theo; retry khi race trùng order (unique testId+orderIndex). */
export async function linkQuestionToTest(testId: string, questionId: string, attempts = 3): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    const last = await prisma.testQuestion.findFirst({
      where: { testId },
      orderBy: { orderIndex: 'desc' },
      select: { orderIndex: true },
    });
    try {
      await prisma.testQuestion.create({
        data: { testId, questionId, orderIndex: (last?.orderIndex || 0) + 1 },
      });
      return;
    } catch (e: any) {
      if (e?.code === 'P2002' && i < attempts - 1) continue; // race với admin khác -> đọc lại max và thử lại
      throw e;
    }
  }
}

export const AdminTestController = {
  // 1. Lấy chi tiết đề thi và danh sách các nhóm câu hỏi
  getTestDetails: async (req: Request, res: Response): Promise<void> => {
    try {
      const testId = String(req.params.testId);

      const test = await prisma.test.findUnique({
        where: { id: testId as string },
      });

      if (!test) {
        res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
        return;
      }

const vocabInclude = {
  include: { word: { select: { id: true, word: true, meaning: true, topicId: true } } },
} as const;

const groups = await prisma.questionGroup.findMany({
  where: { testId: testId as string } as any,
  include: {
    questions: { include: { vocabLinks: vocabInclude } },
  },
  orderBy: { createdAt: 'asc' }
});

// Danh sách câu hỏi theo đúng thứ tự đề (kể cả câu rời không thuộc group nào —
// loại Part 1/2/5 tạo từ trang AdminTests mà groups không bao phủ).
const orderedLinks = await prisma.testQuestion.findMany({
  where: { testId: testId as string },
  include: { question: { include: { vocabLinks: vocabInclude } } },
  orderBy: { orderIndex: 'asc' },
});

      // Bao cao cau truc chuan TOEIC (de STANDARD phai compliant moi duoc publish).
      const structure = await getStructureReport(testId, test.format);

      res.status(200).json({
        success: true,
        data: {
          test,
          structure,
          groups,
          questions: orderedLinks.map((link) => ({ orderIndex: link.orderIndex, ...link.question })),
        },
      });
    } catch (error: any) {
      fail(res, `Lỗi getTestDetails: ${error?.message}`);
    }
  },

  // 2. Tạo mới Cụm câu hỏi (Question Group - Part 3, 4, 6, 7)
  createQuestionGroup: async (req: Request, res: Response): Promise<void> => {
    try {
      const { testId, partNumber, title, passageText, audioUrl, imageUrl, transcript } = req.body;

      if (!testId) {
        res.status(400).json({ success: false, message: 'Thiếu thông tin testId.' });
        return;
      }
      const part = validatePartNumber(partNumber);
      if (!part.ok) {
        res.status(400).json({ success: false, message: part.message });
        return;
      }
      const parsedTranscript = validateTranscript(transcript ?? []);
      if (!parsedTranscript.ok) {
        res.status(400).json({ success: false, message: parsedTranscript.message });
        return;
      }
      const test = await prisma.test.findUnique({ where: { id: String(testId) }, select: { id: true } });
      if (!test) {
        res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
        return;
      }

      const newGroup = await prisma.questionGroup.create({
        data: {
          test: { connect: { id: String(testId) } },
          title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : null,
          partNumber: part.part,
          passageText: passageText ? String(passageText) : null,
          audioUrl: audioUrl ? String(audioUrl) : null,
          imageUrl: imageUrl ? String(imageUrl) : null,
          transcript: parsedTranscript.transcript // Lưu mảng JSON transcript đồng bộ âm thanh
        }
      });

      res.status(201).json({ success: true, message: 'Tạo cụm câu hỏi thành công.', data: { group: newGroup } });
    } catch (error: any) {
      if (error?.code === 'P2003') {
        res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
        return;
      }
      fail(res, `Lỗi createQuestionGroup: ${error?.message}`);
    }
  },

  // 3. Thêm câu hỏi chi tiết vào cụm câu hỏi
  createQuestion: async (req: Request, res: Response): Promise<void> => {
    try {
      const { groupId, partNumber, questionText, options, correctAnswer, explanation, difficulty, tags } = req.body;

      if (!groupId) {
        res.status(400).json({ success: false, message: 'Thiếu groupId.' });
        return;
      }
      if (typeof questionText !== 'string' || !questionText.trim() || questionText.length > MAX_QUESTION_TEXT) {
        res.status(400).json({ success: false, message: 'Vui lòng điền nội dung câu hỏi hợp lệ.' });
        return;
      }
      const part = validatePartNumber(partNumber);
      if (!part.ok) {
        res.status(400).json({ success: false, message: part.message });
        return;
      }
      const parsedOptions = validateOptions(options, part.part);
      if (!parsedOptions.ok) {
        res.status(400).json({ success: false, message: parsedOptions.message });
        return;
      }
      const letter = normalizeOption(correctAnswer);
      if (!letter || !parsedOptions.options.some((o) => o.id === letter)) {
        res.status(400).json({ success: false, message: 'correctAnswer phải là A-D và nằm trong options.' });
        return;
      }
      const parsedDifficulty = difficulty === undefined ? { ok: true as const, difficulty: 'MEDIUM' as const } : validateDifficulty(difficulty);
      if (!parsedDifficulty.ok) {
        res.status(400).json({ success: false, message: parsedDifficulty.message });
        return;
      }
      if (explanation !== undefined && explanation !== null && (typeof explanation !== 'string' || explanation.length > MAX_EXPLANATION)) {
        res.status(400).json({ success: false, message: 'Giải thích quá dài.' });
        return;
      }

      const group = await prisma.questionGroup.findUnique({
        where: { id: String(groupId) },
        select: { id: true, testId: true, partNumber: true },
      });
      if (!group) {
        res.status(404).json({ success: false, message: 'Không tìm thấy nhóm câu hỏi.' });
        return;
      }
      // Nhóm mồ côi (chưa gắn đề) thì từ chối rõ ràng thay vì tạo câu rồi im lặng bỏ link
      if (!group.testId) {
        res.status(400).json({ success: false, message: 'Nhóm chưa gắn vào đề thi nào. Hãy gắn nhóm vào đề trước.' });
        return;
      }
      if (group.partNumber !== part.part) {
        res.status(400).json({ success: false, message: `Câu Part ${part.part} không thể nằm trong nhóm Part ${group.partNumber}.` });
        return;
      }
      const standardLock = await getStandardLockMessage(group.testId);
      if (standardLock) {
        res.status(409).json({ success: false, message: standardLock });
        return;
      }

      const newQuestion = await prisma.question.create({
        data: {
          groupId: String(groupId),
          partNumber: part.part,
          questionText: questionText.trim(),
          options: parsedOptions.options,
          correctAnswer: letter,
          explanation: explanation ? String(explanation) : null,
          difficulty: parsedDifficulty.difficulty,
          tags: validateTags(tags),
        }
      });

      await linkQuestionToTest(group.testId, newQuestion.id);

      res.status(201).json({ success: true, message: 'Thêm câu hỏi thành công.', data: { question: newQuestion } });
    } catch (error: any) {
      fail(res, `Lỗi createQuestion: ${error?.message}`);
    }
  }
  ,

  reorderQuestions: async (req: Request, res: Response): Promise<void> => {
    try {
      const testId = String(req.params.testId);
      const questionIds = req.body.questionIds;
      if (!Array.isArray(questionIds) || questionIds.length === 0) {
        res.status(400).json({ success: false, message: 'questionIds phải là mảng không rỗng.' });
        return;
      }

      const links = await prisma.testQuestion.findMany({ where: { testId }, select: { questionId: true } });
      const allowedIds = new Set(links.map((link) => link.questionId));
      if (questionIds.some((id: unknown) => typeof id !== 'string' || !allowedIds.has(id)) || questionIds.length !== allowedIds.size || new Set(questionIds).size !== questionIds.length) {
        res.status(400).json({ success: false, message: 'Danh sách câu hỏi không thuộc đề hoặc bị trùng.' });
        return;
      }

      // Đổi thứ tự an toàn với unique(testId, orderIndex): đi qua giá trị tạm âm rồi mới chốt số cuối
      await prisma.$transaction(async (tx) => {
        for (let i = 0; i < questionIds.length; i++) {
          await tx.testQuestion.update({
            where: { testId_questionId: { testId, questionId: questionIds[i] as string } },
            data: { orderIndex: -(i + 1) },
          });
        }
        for (let i = 0; i < questionIds.length; i++) {
          await tx.testQuestion.update({
            where: { testId_questionId: { testId, questionId: questionIds[i] as string } },
            data: { orderIndex: i + 1 },
          });
        }
      });
      res.json({ success: true, message: 'Đã cập nhật thứ tự câu hỏi.' });
    } catch (error: any) {
      fail(res, `Lỗi reorderQuestions: ${error?.message}`, 'Không thể sắp xếp câu hỏi.');
    }
  },

  // 4. Gỡ câu hỏi khỏi đề (giữ lại trong kho Question Bank, chỉ xóa link + dồn thứ tự)
  removeQuestionFromTest: async (req: Request, res: Response): Promise<void> => {
    try {
      const testId = String(req.params.testId);
      const questionId = String(req.params.questionId);
      const link = await prisma.testQuestion.findUnique({
        where: { testId_questionId: { testId, questionId } },
      });
      if (!link) {
        res.status(404).json({ success: false, message: 'Câu hỏi không thuộc đề thi này.' });
        return;
      }
      const standardLock = await getStandardLockMessage(testId);
      if (standardLock) {
        res.status(409).json({ success: false, message: standardLock });
        return;
      }
      await prisma.$transaction(async (tx) => {
        await tx.testQuestion.delete({ where: { testId_questionId: { testId, questionId } } });
        const remaining = await tx.testQuestion.findMany({
          where: { testId },
          orderBy: { orderIndex: 'asc' },
          select: { questionId: true },
        });
        await Promise.all(remaining.map((row, index) => tx.testQuestion.update({
          where: { testId_questionId: { testId, questionId: row.questionId } },
          data: { orderIndex: index + 1 },
        })));
      });
      await prisma.auditLog.create({
        data: { actorId: req.user!.id, action: 'TEST_QUESTION_REMOVED', entity: 'TestQuestion', entityId: `${testId}:${questionId}`, metadata: { testId, questionId } },
      }).catch((auditError) => console.error(`[audit] TEST_QUESTION_REMOVED ${testId}:${questionId} không ghi được log:`, auditError));
      res.json({ success: true, message: 'Đã gỡ câu hỏi khỏi đề thi (vẫn giữ trong kho).' });
    } catch (error: any) {
      fail(res, `Lỗi removeQuestionFromTest: ${error?.message}`, 'Không thể gỡ câu hỏi khỏi đề.');
    }
  },

  // 5. Phân tích độ khó từng câu trong đề: tỷ lệ đúng + phân bố đáp án A/B/C/D.
  // Chỉ tính lượt đã nộp (SUBMITTED) để đáp án nháp không làm lệch số liệu.
  getQuestionStats: async (req: Request, res: Response): Promise<void> => {
    try {
      const testId = String(req.params.testId);
      const test = await prisma.test.findUnique({ where: { id: testId }, select: { id: true, title: true } });
      if (!test) {
        res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
        return;
      }

      const [links, answers, submittedCount] = await Promise.all([
        prisma.testQuestion.findMany({
          where: { testId },
          include: {
            question: {
              select: { id: true, questionText: true, partNumber: true, correctAnswer: true, difficulty: true },
            },
          },
          orderBy: { orderIndex: 'asc' },
        }),
        prisma.attemptAnswer.findMany({
          where: { attempt: { testId, status: 'SUBMITTED' } },
          select: { questionId: true, selectedOption: true, isCorrect: true },
        }),
        prisma.testAttempt.count({ where: { testId, status: 'SUBMITTED' } }),
      ]);

      const byQuestion = new Map<string, { answered: number; correct: number; dist: Record<string, number> }>();
      for (const ans of answers) {
        let entry = byQuestion.get(ans.questionId);
        if (!entry) {
          entry = { answered: 0, correct: 0, dist: { A: 0, B: 0, C: 0, D: 0, blank: 0 } };
          byQuestion.set(ans.questionId, entry);
        }
        // Mẫu số gồm cả câu bỏ trống (blank lúc nộp chấm sai) — khớp accuracy dashboard,
        // nếu không 2 đúng + 8 trống sẽ ảo thành 100%.
        entry.answered += 1;
        if (ans.selectedOption) {
          const key = ['A', 'B', 'C', 'D'].includes(ans.selectedOption) ? ans.selectedOption : 'blank';
          entry.dist[key] += 1;
        } else {
          entry.dist.blank += 1;
        }
        if (ans.isCorrect) entry.correct += 1;
      }

      const stats = links.map((link) => {
        const entry = byQuestion.get(link.questionId) ?? { answered: 0, correct: 0, dist: { A: 0, B: 0, C: 0, D: 0, blank: 0 } };
        return {
          questionId: link.questionId,
          orderIndex: link.orderIndex,
          questionText: link.question.questionText,
          partNumber: link.question.partNumber,
          correctAnswer: link.question.correctAnswer,
          difficulty: link.question.difficulty,
          answered: entry.answered,
          correct: entry.correct,
          accuracy: entry.answered ? Math.round((entry.correct / entry.answered) * 100) : null,
          dist: entry.dist,
        };
      });

      const answeredStats = stats.filter((s) => s.answered > 0);
      // Trung bình có trọng số (tổng đúng / tổng lượt trả lời), không phải trung bình cộng tỷ lệ từng câu
      const totalAnswered = answeredStats.reduce((sum, s) => sum + s.answered, 0);
      const totalCorrect = answeredStats.reduce((sum, s) => sum + s.correct, 0);
      res.json({
        success: true,
        data: {
          test,
          submittedCount,
          summary: {
            questions: stats.length,
            answeredQuestions: answeredStats.length,
            avgAccuracy: totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : null,
            hardest: [...answeredStats].sort((a, b) => (a.accuracy ?? 0) - (b.accuracy ?? 0)).slice(0, 3),
            easiest: [...answeredStats].sort((a, b) => (b.accuracy ?? 100) - (a.accuracy ?? 100)).slice(0, 3),
          },
          stats,
        },
      });
    } catch (error: any) {
      fail(res, `Lỗi getQuestionStats: ${error?.message}`, 'Không thể tải phân tích câu hỏi.');
    }
  },

  importQuestionsFromExcel: async (req: Request, res: Response): Promise<void> => {
    try {
      const testId = String(req.params.testId);
      const test = await prisma.test.findUnique({ where: { id: testId } });
      const file = req.file;
      if (!test) { res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' }); return; }
      if (!file) { res.status(400).json({ success: false, message: 'Thiếu file Excel.' }); return; }
      const standardLock = await getStandardLockMessage(testId);
      if (standardLock) {
        res.status(409).json({ success: false, message: standardLock });
        return;
      }
      let rows: Record<string, unknown>[];
      try {
        const cells = questionImportFormat(file) === 'csv'
          ? parse(file.buffer, { bom: true, max_record_size: 64_000, relax_column_count_less: true, to: 502 }) as string[][]
          : await (await import('read-excel-file/node')).readSheet(file.buffer, 1);
        const [header = [], ...data] = cells;
        const fields = header.map((value) => String(value ?? '').trim());
        rows = data.map((row) => Object.fromEntries(fields.map((field, index) => [field, row[index] ?? ''])));
      } catch {
        res.status(400).json({ success: false, message: 'Không đọc được file .xlsx hoặc .csv.' });
        return;
      }
      if (rows.length === 0) { res.status(400).json({ success: false, message: 'File Excel không có dòng nào.' }); return; }
      if (rows.length > 500) { res.status(400).json({ success: false, message: 'File tối đa 500 câu mỗi lần import.' }); return; }

      // Validate TOÀN BỘ trước khi ghi dòng nào (tránh import dở dang 49/50 dòng khi lỗi ở dòng 50)
      type PreparedRow = {
        index: number;
        questionText: string;
        part: number;
        options: Array<{ id: string; text: string }>;
        correctAnswer: string;
        explanation: string | null;
        difficulty: 'EASY' | 'MEDIUM' | 'HARD';
        tags: string[];
        groupId: string | null;
      };
      const prepared: PreparedRow[] = [];
      const errors: Array<{ row: number; message: string }> = [];
      // Cache group đã kiểm tra để không query N lần
      const groupCache = new Map<string, boolean>();
      for (let i = 0; i < rows.length; i++) {
        const rowNumber = i + 2; // +1 header, +1 vì Excel đếm từ 1
        const row = rows[i];
        const questionText = String(row.questionText || '').trim();
        const letter = normalizeOption(row.correctAnswer);
        if (!questionText) { errors.push({ row: rowNumber, message: 'Thiếu questionText.' }); continue; }
        if (questionText.length > MAX_QUESTION_TEXT) { errors.push({ row: rowNumber, message: 'questionText quá dài.' }); continue; }
        if (!letter) { errors.push({ row: rowNumber, message: 'correctAnswer phải là A-D.' }); continue; }
        const part = validatePartNumber(row.partNumber);
        if (!part.ok) { errors.push({ row: rowNumber, message: part.message }); continue; }
        // Chuẩn hóa options về dạng mảng chuỗi "A. ...", "B. ..." để FE render đồng nhất.
        // Part 2 chỉ có 3 đáp án nên optionD được phép trống.
        const rawOptions = part.part === 2 ? [row.optionA, row.optionB, row.optionC] : [row.optionA, row.optionB, row.optionC, row.optionD];
        const letters = ['A', 'B', 'C', 'D'];
        const stringOptions = rawOptions.map((opt, idx) => {
          const text = String(opt ?? '').trim().replace(/^[A-D][\.\):\-]\s*/, '');
          return `${letters[idx]}. ${text}`;
        });
        if (stringOptions.some((opt) => opt.length <= 3)) {
          errors.push({ row: rowNumber, message: part.part === 2 ? 'Thiếu nội dung option A/B/C.' : 'Thiếu nội dung option A/B/C/D.' });
          continue;
        }
        const parsedOptions = validateOptions(stringOptions.map((s) => {
          const id = s.charAt(0);
          return { id, text: s.slice(1).replace(/^[\s.\):\-]+/, '').trim() };
        }), part.part);
        if (!parsedOptions.ok || !parsedOptions.options.some((o) => o.id === letter)) {
          errors.push({ row: rowNumber, message: 'options/correctAnswer không khớp.' }); continue;
        }
        // difficulty không phân biệt hoa thường, lạ -> 400 rõ ràng thay vì im lặng thành MEDIUM
        const parsedDifficulty = validateDifficulty(row.difficulty === undefined || row.difficulty === '' ? 'MEDIUM' : row.difficulty);
        if (!parsedDifficulty.ok) { errors.push({ row: rowNumber, message: `difficulty "${row.difficulty}" không hợp lệ (EASY/MEDIUM/HARD).` }); continue; }
        let groupId: string | null = null;
        if (row.groupId) {
          groupId = String(row.groupId);
          let belongs = groupCache.get(groupId);
          if (belongs === undefined) {
            const group = await prisma.questionGroup.findUnique({ where: { id: groupId }, select: { testId: true } });
            belongs = !!group && group.testId === testId;
            groupCache.set(groupId, belongs);
          }
          if (!belongs) { errors.push({ row: rowNumber, message: 'groupId không thuộc đề thi này.' }); continue; }
        }
        prepared.push({
          index: i,
          questionText,
          part: part.part,
          options: parsedOptions.options,
          correctAnswer: letter,
          explanation: row.explanation ? String(row.explanation).slice(0, MAX_EXPLANATION) : null,
          difficulty: parsedDifficulty.difficulty,
          tags: validateTags(String(row.tags || '').split('|')),
          groupId,
        });
      }
      if (errors.length) {
        res.status(400).json({ success: false, message: `Có ${errors.length} dòng lỗi, chưa import dòng nào.`, data: { errors: errors.slice(0, 20), errorCount: errors.length } });
        return;
      }
      if (req.query.preview === 'true') {
        res.json({ success: true, data: { count: prepared.length, titles: prepared.slice(0, 5).map((row) => row.questionText) } });
        return;
      }

      const imported = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "tests" WHERE "id" = ${testId} FOR UPDATE`;
        const current = await tx.test.findUnique({ where: { id: testId }, select: { format: true, status: true } });
        if (!current || (current.format === 'STANDARD' && current.status === 'PUBLISHED')) return null;
        const last = await tx.testQuestion.findFirst({
          where: { testId }, orderBy: { orderIndex: 'desc' }, select: { orderIndex: true },
        });
        const questions = prepared.map(({ questionText, part, options, correctAnswer, explanation, difficulty, tags, groupId }) => ({
          id: randomUUID(), questionText, partNumber: part, options, correctAnswer, explanation, difficulty, tags, groupId,
        }));
        await tx.question.createMany({ data: questions });
        await tx.testQuestion.createMany({
          data: questions.map(({ id }, index) => ({ testId, questionId: id, orderIndex: (last?.orderIndex ?? 0) + index + 1 })),
        });
        await tx.auditLog.create({
          data: { actorId: req.user!.id, action: 'TEST_QUESTIONS_IMPORTED', entity: 'Test', entityId: testId, metadata: { count: questions.length } },
        });
        return questions.length;
      }, { timeout: 20_000 });
      if (imported === null) {
        res.status(409).json({ success: false, message: 'Đề thi đã thay đổi trạng thái. Vui lòng tải lại.' });
        return;
      }
      res.status(201).json({ success: true, data: { imported } });
    } catch (error: any) {
      fail(res, `Lỗi importQuestionsFromExcel: ${error?.message}`, 'File Excel không hợp lệ.');
    }
  }
};
