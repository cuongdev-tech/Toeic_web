import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';

export class VocabController {
  // 1. Lấy danh sách từ vựng (Hỗ trợ Tìm kiếm & Lọc theo cấp độ status)
  static async getVocabs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) { 
        res.status(401).json({ status: 'error', message: 'Unauthorized' }); 
        return; 
      }

      const { search, level, due, kind } = req.query;
      const whereClause: any = { userId };

      // Lọc từ đơn / cụm từ: cụm từ = chứa khoảng trắng (không cần migrate schema).
      if (kind === 'phrase') {
        whereClause.word = { contains: ' ' };
      } else if (kind === 'word') {
        whereClause.NOT = { word: { contains: ' ' } };
      }

      if (search && typeof search === 'string' && search.trim()) {
        const q = search.trim().slice(0, 100);
        whereClause.OR = [
          { word: { contains: q, mode: 'insensitive' } },
          { meaning: { contains: q, mode: 'insensitive' } }
        ];
      }

      if (level !== undefined && level !== '') {
        if (String(level) === '3+') whereClause.status = { gte: 3 };
        else if (String(level) === '3') whereClause.status = { gte: 3 };
        else {
          const parsedLevel = Number(level);
          if (Number.isInteger(parsedLevel) && parsedLevel >= 0) {
            whereClause.status = parsedLevel;
          }
        }
      }

      if (due === 'true') whereClause.nextReviewDate = { lte: new Date() };

      const vocabs = await prisma.vocabulary.findMany({
        where: whereClause,
        orderBy: { nextReviewDate: 'asc' },
      });

      res.status(200).json({ status: 'success', data: { vocabs } });
    } catch (error) { 
      next(error); 
    }
  }

  // 2. Thêm từ vựng cá nhân (trim + chống trùng không phân biệt hoa/thường)
  static async addVocab(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      const word = typeof req.body.word === 'string' ? req.body.word.trim() : '';
      const meaning = typeof req.body.meaning === 'string' ? req.body.meaning.trim() : '';
      const example = typeof req.body.example === 'string' ? req.body.example.trim().slice(0, 600) : null;

      if (!userId) {
        res.status(401).json({ status: 'error', message: 'Unauthorized' });
        return;
      }
      if (!word || !meaning) {
        res.status(400).json({ status: 'error', message: 'Thiếu từ vựng hoặc ý nghĩa.' });
        return;
      }
      if (word.length > 100 || meaning.length > 500) {
        res.status(400).json({ status: 'error', message: 'Từ/nghĩa quá dài.' });
        return;
      }

      // Chống trùng "Contract"/"contract "/"CONTRACT": unique DB phân biệt hoa/thường nên check thêm insensitive.
      const dup = await prisma.vocabulary.findFirst({
        where: { userId, word: { equals: word, mode: 'insensitive' } },
        select: { id: true },
      });
      if (dup) {
        res.status(409).json({ status: 'error', message: 'Từ này đã có trong sổ tay.' });
        return;
      }
      try {
        const newVocab = await prisma.vocabulary.create({
          data: { userId, word, meaning, example, status: 0, nextReviewDate: new Date() },
        });
        res.status(201).json({ status: 'success', data: { vocab: newVocab } });
      } catch (e: any) {
        // Race double-click: unique (userId, word) chặn lượt thứ 2.
        if (e?.code === 'P2002') {
          res.status(409).json({ status: 'error', message: 'Từ này đã có trong sổ tay.' });
          return;
        }
        throw e;
      }
    } catch (error) {
      next(error);
    }
  }

  // 3. Nạp bộ từ vựng mẫu TOEIC phổ biến
  static async seedDefaultVocabs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) { 
        res.status(401).json({ status: 'error', message: 'Unauthorized' }); 
        return; 
      }

      const defaultVocabs = [
        { word: 'Contract', meaning: 'Hợp đồng' },
        { word: 'Negotiate', meaning: 'Đàm phán' },
        { word: 'Recruit', meaning: 'Tuyển dụng' },
        { word: 'Invoice', meaning: 'Hóa đơn' },
        { word: 'Schedule', meaning: 'Lịch trình / Lên lịch' },
        { word: 'Client', meaning: 'Khách hàng' },
        { word: 'Budget', meaning: 'Ngân sách' },
        { word: 'Conference', meaning: 'Hội nghị' },
        { word: 'Merger', meaning: 'Sự sáp nhập công ty' },
        { word: 'Performance', meaning: 'Hiệu suất làm việc' },
        // Cụm từ cố định hay gặp trong TOEIC (kind suy từ khoảng trắng, không cần field riêng).
        { word: 'look forward to', meaning: 'Mong đợi, trông chờ' },
        { word: 'in charge of', meaning: 'Phụ trách, chịu trách nhiệm' },
        { word: 'take off', meaning: 'Cất cánh / Bùng nổ (doanh số)' },
        { word: 'put off', meaning: 'Hoãn lại, trì hoãn' },
        { word: 'carry out', meaning: 'Thực hiện, tiến hành' },
        { word: 'come up with', meaning: 'Nghĩ ra (ý tưởng, giải pháp)' },
        { word: 'take part in', meaning: 'Tham gia vào' },
        { word: 'run out of', meaning: 'Hết, cạn kiệt (hàng, thời gian)' }
      ];

      const existingWords = await prisma.vocabulary.findMany({
        where: { userId, word: { in: defaultVocabs.map((item) => item.word) } },
        select: { word: true },
      });
      const existingSet = new Set(existingWords.map((item) => item.word.toLowerCase()));

      const toCreate = defaultVocabs.filter((item) => !existingSet.has(item.word.toLowerCase()));
      if (toCreate.length) {
        try {
          await prisma.vocabulary.createMany({
            data: toCreate.map(item => ({
              userId,
              word: item.word,
              meaning: item.meaning,
              status: 0,
              nextReviewDate: new Date()
            })),
            // Chống race double-click + biến thể hoa/thường lọt lưới check insensitive (unique LOWER index).
            skipDuplicates: true,
          });
        } catch (e: any) {
          // Unique (kể cả LOWER index) chặn lượt trùng -> coi như đã nạp, không 500.
          if (e?.code !== 'P2002') throw e;
        }
      }

      res.status(200).json({
        status: 'success',
        message: 'Đã nạp bộ từ vựng mẫu TOEIC thành công!'
      });
    } catch (error) {
      next(error);
    }
  }

  // 4. Sửa từ vựng (Update, trim + chống trùng)
  static async updateVocab(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      const { id } = req.params;

      if (!userId) {
        res.status(401).json({ status: 'error', message: 'Unauthorized' });
        return;
      }

      const vocab = await prisma.vocabulary.findUnique({ where: { id: String(id) } });
      if (!vocab || vocab.userId !== userId) {
        res.status(404).json({ status: 'error', message: 'Không tìm thấy từ vựng.' });
        return;
      }

      const data: { word?: string; meaning?: string } = {};
      if (req.body.word !== undefined) {
        const w = String(req.body.word).trim();
        if (!w) { res.status(400).json({ status: 'error', message: 'Từ không được trống.' }); return; }
        if (w.length > 100) { res.status(400).json({ status: 'error', message: 'Từ quá dài.' }); return; }
        const dup = await prisma.vocabulary.findFirst({
          where: { userId, word: { equals: w, mode: 'insensitive' }, NOT: { id: String(id) } },
          select: { id: true },
        });
        if (dup) { res.status(409).json({ status: 'error', message: 'Từ này đã có trong sổ tay.' }); return; }
        data.word = w;
      }
      if (req.body.meaning !== undefined) {
        const m = String(req.body.meaning).trim();
        if (!m) { res.status(400).json({ status: 'error', message: 'Nghĩa không được trống.' }); return; }
        if (m.length > 500) { res.status(400).json({ status: 'error', message: 'Nghĩa quá dài.' }); return; }
        data.meaning = m;
      }
      if (!Object.keys(data).length) {
        res.status(400).json({ status: 'error', message: 'Không có gì để cập nhật.' });
        return;
      }

      try {
        const updatedVocab = await prisma.vocabulary.update({
          where: { id: String(id) },
          data,
        });
        res.status(200).json({ status: 'success', data: { vocab: updatedVocab } });
      } catch (e: any) {
        if (e?.code === 'P2002') {
          res.status(409).json({ status: 'error', message: 'Từ này đã có trong sổ tay.' });
          return;
        }
        throw e;
      }
    } catch (error) {
      next(error);
    }
  }

  // 5. Xóa từ vựng (Delete)
  static async deleteVocab(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      const { id } = req.params;

      if (!userId) { 
        res.status(401).json({ status: 'error', message: 'Unauthorized' }); 
        return; 
      }

      const vocab = await prisma.vocabulary.findUnique({ where: { id: String(id) } });
      if (!vocab || vocab.userId !== userId) {
        res.status(404).json({ status: 'error', message: 'Không tìm thấy từ vựng.' });
        return;
      }

      await prisma.vocabulary.delete({ where: { id: String(id) } });

      res.status(200).json({ status: 'success', message: 'Đã xóa từ vựng thành công.' });
    } catch (error) { 
      next(error); 
    }
  }

  // 6. Ôn tập từ vựng (Spaced Repetition Review)
  // - status chặn trần MAX_STATUS (2^status vô biên sẽ tràn Date).
  // - Quên (false) -> về Level 0 và due sau 10 phút: vẫn hiện "cần ôn hôm nay" nhưng
  //   chặn vòng farm Quên->Nhớ instant trong cùng mili-giây để cày Level.
  // - Nhớ (true) -> yêu cầu đã đến hạn (chống spam cày Level bằng cách gọi API liên tục).
  static async reviewVocab(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      const { id } = req.params;
      const { isRemembered } = req.body;

      if (!userId) {
        res.status(401).json({ status: 'error', message: 'Unauthorized' });
        return;
      }
      if (isRemembered !== true && isRemembered !== false) {
        res.status(400).json({ status: 'error', message: 'isRemembered phải là true/false.' });
        return;
      }

      const vocab = await prisma.vocabulary.findUnique({ where: { id: String(id) } });
      if (!vocab || vocab.userId !== userId) {
        res.status(404).json({ status: 'error', message: 'Không tìm thấy từ vựng.' });
        return;
      }

      const now = new Date();
      const MAX_STATUS = 8; // 2^8 = 256 ngày, chặn trần rồi cap tiếp 180 ngày để không tràn Date.
      const MAX_DAYS = 180;

      if (!isRemembered) {
        const updatedVocab = await prisma.vocabulary.update({
          where: { id: String(id) },
          data: { status: 0, nextReviewDate: new Date(now.getTime() + 10 * 60 * 1000), reviewCount: { increment: 1 }, missCount: { increment: 1 } },
        });
        res.status(200).json({ status: 'success', data: { vocab: updatedVocab } });
        return;
      }

      // Nhớ: chưa đến hạn thì từ chối để khỏi farm Level (FE flashcard chỉ query due=true nên luồng chuẩn không chạm).
      if (vocab.nextReviewDate > now) {
        res.status(400).json({
          status: 'error',
          message: 'Chưa đến hạn ôn từ này.',
          data: { nextReviewDate: vocab.nextReviewDate },
        });
        return;
      }

      const newStatus = Math.min(vocab.status + 1, MAX_STATUS);
      const daysToAdd = Math.min(Math.pow(2, newStatus), MAX_DAYS);
      const nextReviewDate = new Date(now.getTime() + daysToAdd * 24 * 60 * 60 * 1000);

      const updatedVocab = await prisma.vocabulary.update({
        where: { id: String(id) },
        data: { status: newStatus, nextReviewDate, reviewCount: { increment: 1 } },
      });

      res.status(200).json({ status: 'success', data: { vocab: updatedVocab } });
    } catch (error) {
      next(error);
    }
  }

  // 7. Ngữ cảnh của từ (Phase 5): câu ví dụ trong kho chung + câu hỏi TOEIC
  // được admin gắn từ (QuestionWord). Cố ý KHÔNG trả options/correctAnswer
  // để endpoint này không thành vector cào đáp án (practice đã rate-limit riêng).
  static async getContextByWord(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user?.id) {
        res.status(401).json({ status: 'error', message: 'Unauthorized' });
        return;
      }
      const word = typeof req.query.word === 'string' ? req.query.word.trim().slice(0, 100) : '';
      if (!word) {
        res.status(400).json({ status: 'error', message: 'Thiếu từ cần tra.' });
        return;
      }
      const ctx = await findWordContext(word);
      res.status(200).json({ status: 'success', data: { word, ...ctx } });
    } catch (error) {
      next(error);
    }
  }

  // 8. Ngữ cảnh của một từ trong sổ tay (check ownership rồi tra như trên).
  static async getVocabContext(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ status: 'error', message: 'Unauthorized' });
        return;
      }
      const vocab = await prisma.vocabulary.findUnique({ where: { id: String(req.params.id) } });
      if (!vocab || vocab.userId !== userId) {
        res.status(404).json({ status: 'error', message: 'Không tìm thấy từ vựng.' });
        return;
      }
      const ctx = await findWordContext(vocab.word);
      res.status(200).json({ status: 'success', data: { word: vocab.word, meaning: vocab.meaning, ...ctx } });
    } catch (error) {
      next(error);
    }
  }
}

interface ContextTopicWord {
  id: string;
  word: string;
  meaning: string;
  example: string | null;
  topicId: string;
  topicTitle: string;
}

interface ContextQuestion {
  id: string;
  questionText: string;
  partNumber: number;
  explanation: string | null;
  passageText: string | null;
  audioUrl: string | null;
}

/** Tra TopicWord trùng tên (insensitive) rồi qua QuestionWord lấy tối đa 5 câu hỏi chứa từ. */
async function findWordContext(wordText: string): Promise<{ topicWords: ContextTopicWord[]; questions: ContextQuestion[] }> {
  const needle = wordText.trim().slice(0, 100);
  if (!needle) return { topicWords: [], questions: [] };
  const topicWords = await prisma.topicWord.findMany({
    where: { word: { equals: needle, mode: 'insensitive' } },
    include: { topic: { select: { id: true, title: true } } },
    take: 5,
  });
  const questions: ContextQuestion[] = [];
  if (topicWords.length) {
    const links = await prisma.questionWord.findMany({
      where: { wordId: { in: topicWords.map((w) => w.id) } },
      include: {
        question: {
          select: {
            id: true,
            questionText: true,
            partNumber: true,
            explanation: true,
            group: { select: { passageText: true, audioUrl: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    const seen = new Set<string>();
    for (const link of links) {
      if (seen.has(link.question.id) || seen.size >= 5) continue;
      seen.add(link.question.id);
      questions.push({
        id: link.question.id,
        questionText: link.question.questionText,
        partNumber: link.question.partNumber,
        explanation: link.question.explanation,
        passageText: link.question.group?.passageText ?? null,
        audioUrl: link.question.group?.audioUrl ?? null,
      });
    }
  }
  return {
    topicWords: topicWords.map((w) => ({
      id: w.id,
      word: w.word,
      meaning: w.meaning,
      example: w.example,
      topicId: w.topic.id,
      topicTitle: w.topic.title,
    })),
    questions,
  };
}
