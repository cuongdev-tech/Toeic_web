import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { validatePartNumber, validateTranscript } from '../utils/exam-validation';

function fail(res: Response, log: unknown): void {
  console.error(log);
  res.status(500).json({ success: false, message: 'Không thể xử lý yêu cầu lúc này.' });
}

/** URL media phải là string gọn (trim + cắt dài); object/số mà String() sẽ thành rác/"[object Object]". */
function cleanMediaUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, 2000);
  return trimmed || null;
}
/** Audit best-effort: không ghi được log cũng không chặn nghiệp vụ chính. */
async function audit(actorId: string | undefined, action: string, entityId: string, metadata?: unknown): Promise<void> {
  if (!actorId) return;
  try {
    await prisma.auditLog.create({ data: { actorId, action, entity: 'QuestionGroup', entityId, metadata: metadata as any } });
  } catch (e) {
    console.error(`[audit] ${action} ${entityId} không ghi được log:`, e);
  }
}

export const QuestionGroupController = {
  // 1. Tạo mới Group (Ví dụ: 1 bài nghe đoạn hội thoại Part 3)
  createGroup: async (req: Request, res: Response) => {
    try {
      const { title, testId, partNumber, audioUrl, imageUrl, passageText, transcript } = req.body;

      const part = validatePartNumber(partNumber);
      if (!part.ok) {
        return res.status(400).json({ success: false, message: part.message });
      }
      const parsedTranscript = validateTranscript(transcript ?? null);
      if (!parsedTranscript.ok) {
        return res.status(400).json({ success: false, message: parsedTranscript.message });
      }
      if (testId) {
        const test = await prisma.test.findUnique({ where: { id: String(testId) }, select: { id: true } });
        if (!test) return res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
      }

      const newGroup = await prisma.questionGroup.create({
        data: {
          title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : null,
          testId: testId ? String(testId) : null,
          partNumber: part.part,
          audioUrl: audioUrl ? cleanMediaUrl(audioUrl) : null,
          imageUrl: imageUrl ? cleanMediaUrl(imageUrl) : null,
          passageText: passageText ? String(passageText) : null,
          transcript: parsedTranscript.transcript,
        },
      });
      await audit(req.user?.id, 'GROUP_CREATED', newGroup.id, { testId: testId ? String(testId) : null, part: part.part });

      return res.status(201).json({
        success: true,
        message: 'Tạo Question Group thành công',
        data: newGroup,
      });
    } catch (error: any) {
      if (error?.code === 'P2003') {
        return res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
      }
      fail(res, `Lỗi createGroup: ${error?.message}`);
    }
  },

  // 2. Lấy danh sách Group (Có hỗ trợ filter theo Part)
  getAllGroups: async (req: Request, res: Response) => {
    try {
      const { part, testId } = req.query;
      const whereCondition: Record<string, unknown> = {};
      if (part !== undefined) {
        const parsed = validatePartNumber(part);
        if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
        whereCondition.partNumber = parsed.part;
      }
      if (testId) whereCondition.testId = String(testId);

      const groups = await prisma.questionGroup.findMany({
        where: whereCondition,
        include: {
          _count: { select: { questions: true } }, // Đếm số câu hỏi con bên trong Group
        },
        orderBy: { createdAt: 'desc' },
      });

      return res.status(200).json({ success: true, data: groups });
    } catch (error: any) {
      fail(res, `Lỗi getAllGroups: ${error?.message}`);
    }
  },

  // 3. Lấy chi tiết 1 Group (Kèm toàn bộ câu hỏi bên trong)
  getGroupById: async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const group = await prisma.questionGroup.findUnique({
        where: { id: id as string },
        include: {
          questions: {
            orderBy: { createdAt: 'asc' }
          }
        },
      });

      if (!group) return res.status(404).json({ success: false, message: 'Không tìm thấy Group.' });

      return res.status(200).json({ success: true, data: group });
    } catch (error: any) {
      fail(res, `Lỗi getGroupById: ${error?.message}`);
    }
  },

  // 4. Cập nhật Group
  updateGroup: async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { title, partNumber, audioUrl, imageUrl, passageText, transcript, testId } = req.body;
      const data: Record<string, unknown> = {};
      if (title !== undefined) data.title = (typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : null);
      if (partNumber !== undefined) {
        const parsed = validatePartNumber(partNumber);
        if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
        data.partNumber = parsed.part;
      }
      if (audioUrl !== undefined) data.audioUrl = audioUrl ? cleanMediaUrl(audioUrl) : null;
      if (imageUrl !== undefined) data.imageUrl = imageUrl ? cleanMediaUrl(imageUrl) : null;
      if (passageText !== undefined) data.passageText = passageText ? String(passageText) : null;
      if (transcript !== undefined) {
        const parsed = validateTranscript(transcript);
        if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
        data.transcript = parsed.transcript;
      }
      if (testId !== undefined) {
        if (testId) {
          const test = await prisma.test.findUnique({ where: { id: String(testId) }, select: { id: true } });
          if (!test) return res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
          data.testId = String(testId);
        } else {
          data.testId = null;
        }
      }

      if (!Object.keys(data).length) {
        return res.status(400).json({ success: false, message: 'Không có gì để cập nhật.' });
      }
      const updatedGroup = await prisma.questionGroup.update({
        where: { id: id as string },
        data: data as any,
      });
      await audit(req.user?.id, 'GROUP_UPDATED', updatedGroup.id, { fields: Object.keys(data) });

      return res.status(200).json({ success: true, message: 'Cập nhật thành công', data: updatedGroup });
    } catch (error: any) {
      if (error?.code === 'P2025') {
        return res.status(404).json({ success: false, message: 'Không tìm thấy Group.' });
      }
      if (error?.code === 'P2003') {
        return res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
      }
      fail(res, `Lỗi updateGroup: ${error?.message}`);
    }
  },

  // 5. Xóa Group (FK Restrict: còn câu hỏi thì chặn 409 thay vì để lại câu mồ côi mất ngữ cảnh)
  deleteGroup: async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const questionCount = await prisma.question.count({ where: { groupId: id as string } });
      if (questionCount > 0 && req.query.force !== 'true') {
        return res.status(409).json({
          success: false,
          message: `Nhóm còn ${questionCount} câu hỏi. Xóa nhóm sẽ làm các câu mất audio/đoạn văn. Chuyển câu sang nhóm khác hoặc thêm ?force=true để xóa buộc (câu hỏi được giữ lại, gỡ khỏi nhóm).`,
          data: { questionCount },
        });
      }
      // Nguyên tử trong 1 transaction: admin khác thêm câu xen giữa lúc đếm và lúc xóa
      // sẽ không để lại câu mồ côi trỏ nhóm đã mất.
      await prisma.$transaction(async (tx) => {
        if (questionCount > 0) {
          await tx.question.updateMany({ where: { groupId: id as string }, data: { groupId: null } });
        }
        await tx.questionGroup.delete({ where: { id: id as string } });
      });
      await audit(req.user?.id, 'GROUP_DELETED', id as string, { questionCount, forced: questionCount > 0 });
      return res.status(200).json({ success: true, message: 'Xóa Group thành công' });
    } catch (error: any) {
      if (error?.code === 'P2025') {
        return res.status(404).json({ success: false, message: 'Không tìm thấy Group.' });
      }
      fail(res, `Lỗi deleteGroup: ${error?.message}`);
    }
  },
};
