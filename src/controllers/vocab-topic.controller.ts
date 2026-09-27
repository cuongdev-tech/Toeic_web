import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';

/** Audit best-effort cho thao tác kho từ chung của admin. */
async function audit(req: Request, action: string, entityId: string, metadata?: unknown): Promise<void> {
  const actorId = req.user?.id;
  if (!actorId) return;
  try {
    await prisma.auditLog.create({ data: { actorId, action, entity: 'VocabTopic', entityId, metadata: metadata as any } });
  } catch (e) {
    console.error(`[audit] ${action} ${entityId} không ghi được log:`, e);
  }
}

export class VocabTopicController {
  // ---- Admin: danh sách chủ đề kèm số từ ----
  static async listTopics(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const topics = await prisma.vocabTopic.findMany({
        include: { _count: { select: { words: true } } },
        orderBy: { createdAt: 'asc' },
      });
      res.status(200).json({ status: 'success', success: true, data: { topics } });
    } catch (error) { next(error); }
  }

  static async createTopic(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const title = String(req.body.title || '').trim().slice(0, 200);
      if (!title) { res.status(400).json({ status: 'error', success: false, message: 'Tiêu đề chủ đề là bắt buộc.' }); return; }
      const topic = await prisma.vocabTopic.create({
        data: { title, description: typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 2000) || null : null },
      });
      await audit(req, 'TOPIC_CREATED', topic.id, { title });
      res.status(201).json({ status: 'success', success: true, data: { topic } });
    } catch (error) { next(error); }
  }

  static async updateTopic(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data: { title?: string; description?: string | null } = {};
      if (req.body.title !== undefined) {
        // Chỉ nhận string: null/object mà String() sẽ thành "null"/"[object Object]" rác.
        if (typeof req.body.title !== 'string') { res.status(400).json({ status: 'error', success: false, message: 'Tiêu đề không hợp lệ.' }); return; }
        const title = req.body.title.trim().slice(0, 200);
        if (!title) { res.status(400).json({ status: 'error', success: false, message: 'Tiêu đề không được trống.' }); return; }
        data.title = title;
      }
      if (req.body.description !== undefined) {
        // null = xóa mô tả; string = trim; kiểu khác thì bỏ qua thay vì lưu chuỗi rác.
        if (req.body.description === null) data.description = null;
        else if (typeof req.body.description === 'string') data.description = req.body.description.trim().slice(0, 2000) || null;
      }
      const topic = await prisma.vocabTopic.update({ where: { id: String(req.params.id) }, data });
      await audit(req, 'TOPIC_UPDATED', topic.id, { fields: Object.keys(data) });
      res.status(200).json({ status: 'success', success: true, data: { topic } });
    } catch (error) { next(error); }
  }

  static async deleteTopic(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await prisma.vocabTopic.delete({ where: { id: String(req.params.id) } });
      await audit(req, 'TOPIC_DELETED', String(req.params.id));
      res.status(200).json({ status: 'success', success: true, message: 'Đã xóa chủ đề (kèm các từ bên trong).' });
    } catch (error) { next(error); }
  }

  // ---- Admin: từ trong chủ đề ----
  static async listWords(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const words = await prisma.topicWord.findMany({
        where: { topicId: String(req.params.id) },
        orderBy: { createdAt: 'asc' },
      });
      res.status(200).json({ status: 'success', success: true, data: { words } });
    } catch (error) { next(error); }
  }

  static async addWord(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const topicId = String(req.params.id);
      const word = String(req.body.word || '').trim().slice(0, 100);
      const meaning = String(req.body.meaning || '').trim().slice(0, 500);
      if (!word || !meaning) { res.status(400).json({ status: 'error', success: false, message: 'Thiếu từ hoặc nghĩa.' }); return; }
      const topic = await prisma.vocabTopic.findUnique({ where: { id: topicId }, select: { id: true } });
      if (!topic) { res.status(404).json({ status: 'error', success: false, message: 'Không tìm thấy chủ đề.' }); return; }
      const dup = await prisma.topicWord.findFirst({
        where: { topicId, word: { equals: word, mode: 'insensitive' } },
        select: { id: true },
      });
      if (dup) { res.status(409).json({ status: 'error', success: false, message: 'Từ này đã có trong chủ đề.' }); return; }
      try {
        const created = await prisma.topicWord.create({
          data: {
            topicId,
            word,
            meaning,
            example: typeof req.body.example === 'string' && req.body.example.trim() ? req.body.example.trim().slice(0, 1000) : null,
          },
        });
        await audit(req, 'TOPIC_WORD_ADDED', created.id, { topicId, word });
        res.status(201).json({ status: 'success', success: true, data: { word: created } });
      } catch (e: any) {
        if (e?.code === 'P2002') { res.status(409).json({ status: 'error', success: false, message: 'Từ này đã có trong chủ đề.' }); return; }
        throw e;
      }
    } catch (error) { next(error); }
  }

  static async updateWord(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const wordId = String(req.params.wordId);
      const current = await prisma.topicWord.findUnique({ where: { id: wordId }, select: { id: true, topicId: true } });
      if (!current) { res.status(404).json({ status: 'error', success: false, message: 'Không tìm thấy từ.' }); return; }
      const data: { word?: string; meaning?: string; example?: string | null } = {};
      if (req.body.word !== undefined) {
        const word = String(req.body.word).trim().slice(0, 100);
        if (!word) { res.status(400).json({ status: 'error', success: false, message: 'Từ không được trống.' }); return; }
        const dup = await prisma.topicWord.findFirst({
          where: { topicId: current.topicId, word: { equals: word, mode: 'insensitive' }, NOT: { id: wordId } },
          select: { id: true },
        });
        if (dup) { res.status(409).json({ status: 'error', success: false, message: 'Từ này đã có trong chủ đề.' }); return; }
        data.word = word;
      }
      if (req.body.meaning !== undefined) {
        const meaning = String(req.body.meaning).trim().slice(0, 500);
        if (!meaning) { res.status(400).json({ status: 'error', success: false, message: 'Nghĩa không được trống.' }); return; }
        data.meaning = meaning;
      }
      if (req.body.example !== undefined) {
        data.example = String(req.body.example).trim().slice(0, 1000) || null;
      }
      if (!Object.keys(data).length) { res.status(400).json({ status: 'error', success: false, message: 'Không có gì để cập nhật.' }); return; }
      try {
        const updated = await prisma.topicWord.update({ where: { id: wordId }, data });
        await audit(req, 'TOPIC_WORD_UPDATED', wordId, { fields: Object.keys(data) });
        res.status(200).json({ status: 'success', success: true, data: { word: updated } });
      } catch (e: any) {
        if (e?.code === 'P2002') { res.status(409).json({ status: 'error', success: false, message: 'Từ này đã có trong chủ đề.' }); return; }
        throw e;
      }
    } catch (error) { next(error); }
  }

  static async deleteWord(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await prisma.topicWord.delete({ where: { id: String(req.params.wordId) } });
      await audit(req, 'TOPIC_WORD_DELETED', String(req.params.wordId));
      res.status(200).json({ status: 'success', success: true, message: 'Đã xóa từ khỏi chủ đề.' });
    } catch (error) { next(error); }
  }

  // ---- Học viên: duyệt kho từ chung (kèm số từ đã có trong sổ tay) ----
  // total lấy từ _count DB; added/preview tính từ 1 query nhẹ (chỉ cột word, không lôi meaning/example).
  static async browseTopics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) { res.status(401).json({ status: 'error', success: false, message: 'Unauthorized' }); return; }
      const [topics, myVocabs] = await Promise.all([
        prisma.vocabTopic.findMany({
          include: {
            words: { select: { word: true }, orderBy: { createdAt: 'asc' } },
            _count: { select: { words: true } },
          },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.vocabulary.findMany({ where: { userId }, select: { word: true } }),
      ]);
      const mine = new Set(myVocabs.map((v) => v.word.trim().toLowerCase()));
      res.status(200).json({
        status: 'success',
        success: true,
        data: {
          topics: topics.map((t) => ({
            id: t.id,
            title: t.title,
            description: t.description,
            total: t._count.words,
            added: t.words.filter((w) => mine.has(w.word.trim().toLowerCase())).length,
            preview: t.words.slice(0, 3).map((w) => w.word),
          })),
        },
      });
    } catch (error) { next(error); }
  }

  static async getTopicDetail(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) { res.status(401).json({ status: 'error', success: false, message: 'Unauthorized' }); return; }
      const topic = await prisma.vocabTopic.findUnique({
        where: { id: String(req.params.id) },
        include: { words: { orderBy: { createdAt: 'asc' } } },
      });
      if (!topic) { res.status(404).json({ status: 'error', success: false, message: 'Không tìm thấy chủ đề.' }); return; }
      const myVocabs = await prisma.vocabulary.findMany({ where: { userId }, select: { word: true } });
      const mine = new Set(myVocabs.map((v) => v.word.trim().toLowerCase()));
      res.status(200).json({
        status: 'success',
        success: true,
        data: {
          topic: {
            ...topic,
            words: topic.words.map((w) => ({ ...w, added: mine.has(w.word.trim().toLowerCase()) })),
          },
        },
      });
    } catch (error) { next(error); }
  }

  // ---- Học viên: thêm 1 từ / cả chủ đề về sổ tay (bỏ qua từ đã có, chống double-click) ----
  // @@unique(userId, word) là chốt chặn cuối: double-click song song -> 1 thắng, 1 bắt P2002 trả added:0.
  static async copyWord(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) { res.status(401).json({ status: 'error', success: false, message: 'Unauthorized' }); return; }
      const source = await prisma.topicWord.findUnique({ where: { id: String(req.params.wordId) } });
      if (!source) { res.status(404).json({ status: 'error', success: false, message: 'Không tìm thấy từ.' }); return; }
      const existing = await prisma.vocabulary.findFirst({
        where: { userId, word: { equals: source.word.trim(), mode: 'insensitive' } },
        select: { id: true },
      });
      if (existing) {
        res.status(200).json({ status: 'success', success: true, data: { added: 0, skipped: 1 } });
        return;
      }
      try {
        await prisma.vocabulary.create({ data: { userId, word: source.word.trim(), meaning: source.meaning } });
      } catch (e: any) {
        // TOCTOU double-click: unique chặn lượt thứ 2 -> coi như đã có, không 500.
        if (e?.code === 'P2002') {
          res.status(200).json({ status: 'success', success: true, data: { added: 0, skipped: 1 } });
          return;
        }
        throw e;
      }
      res.status(201).json({ status: 'success', success: true, data: { added: 1, skipped: 0 } });
    } catch (error) { next(error); }
  }

  static async copyTopic(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) { res.status(401).json({ status: 'error', success: false, message: 'Unauthorized' }); return; }
      const topic = await prisma.vocabTopic.findUnique({
        where: { id: String(req.params.id) },
        include: { words: true },
      });
      if (!topic) { res.status(404).json({ status: 'error', success: false, message: 'Không tìm thấy chủ đề.' }); return; }
      const existing = await prisma.vocabulary.findMany({ where: { userId }, select: { word: true } });
      const mine = new Set(existing.map((v) => v.word.trim().toLowerCase()));
      const fresh = topic.words.filter((w) => !mine.has(w.word.trim().toLowerCase()));
      let added = 0;
      if (fresh.length) {
        // skipDuplicates + P2002: double-click 2 request song song không tạo trùng, không 500.
        try {
          const result = await prisma.vocabulary.createMany({
            data: fresh.map((w) => ({ userId, word: w.word, meaning: w.meaning })),
            skipDuplicates: true,
          });
          added = result.count;
        } catch (e: any) {
          if (e?.code === 'P2002') {
            added = 0;
          } else {
            throw e;
          }
        }
      }
      res.status(201).json({
        status: 'success',
        success: true,
        data: { added, skipped: topic.words.length - added },
      });
    } catch (error) { next(error); }
  }
}
