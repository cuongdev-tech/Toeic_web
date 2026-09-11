import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { validateTranscript } from '../utils/exam-validation';

function fail(res: Response, log: unknown): void {
  console.error(log);
  res.status(500).json({
    success: false,
    message: 'Lỗi server khi xử lý transcript.',
  });
}

export const TranscriptController = {
  /**
   * PATCH /api/admin/question-groups/:groupId/transcript
   * Cập nhật JSON Transcript cho một nhóm câu hỏi (Ví dụ: đoạn hội thoại Part 3)
   */
  updateTranscript: async (req: Request, res: Response) => {
    try {
      const groupId = req.params.groupId as string;
      const { transcript } = req.body;

      // Validate sâu từng đoạn (startTime số, text non-empty, giới hạn size chống payload khổng lồ)
      const parsed = validateTranscript(transcript);
      if (!parsed.ok) {
        return res.status(400).json({
          success: false,
          message: parsed.message,
        });
      }

      // 2. Kiểm tra Group có tồn tại không
      const group = await prisma.questionGroup.findUnique({
        where: { id: groupId }
      });

      if (!group) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy Question Group.' });
      }

      // 3. Cập nhật vào Database
      const updatedGroup = await prisma.questionGroup.update({
        where: { id: groupId },
        data: {
          transcript: parsed.transcript // Prisma tự động ép kiểu thành JSONB trong Postgres
        },
        select: {
          id: true,
          transcript: true
        }
      });

      return res.status(200).json({
        success: true,
        message: 'Cập nhật Transcript đồng bộ âm thanh thành công.',
        data: updatedGroup,
      });

    } catch (error: any) {
      if (error?.code === 'P2025') {
        return res.status(404).json({ success: false, message: 'Không tìm thấy Question Group.' });
      }
      console.error('[Transcript Update Error]:', error);
      return res.status(500).json({
        success: false,
        message: 'Lỗi server khi cập nhật Transcript.',
      });
    }
  },

  /**
   * GET /api/question-groups/:groupId/transcript
   * Lấy chi tiết đoạn văn, audio và Transcript để Frontend render giao diện Karaoke Sync.
   * Chống lộ đề + chống gian lận Nghe: nhóm phải thuộc đề PUBLISHED và user phải
   * ĐÃ NỘP bài (IN_PROGRESS đọc được transcript là gian lận phần Nghe). Admin xem được mọi nhóm.
   */
  getTranscript: async (req: Request, res: Response) => {
    try {
      const groupId = req.params.groupId as string;
      const groupData = await prisma.questionGroup.findUnique({
        where: { id: groupId },
        select: {
          id: true,
          testId: true,
          passageText: true,
          audioUrl: true,
          imageUrl: true,
          transcript: true,
        }
      });

      if (!groupData || !groupData.testId) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy Question Group.' });
      }

      const test = await prisma.test.findFirst({
        where: { id: groupData.testId, status: 'PUBLISHED' },
        select: { id: true },
      });
      if (!test) {
        // Đề nháp/draft: đoán groupId cũng không đọc được nội dung
        return res.status(404).json({ success: false, message: 'Không tìm thấy Question Group.' });
      }
      if (req.user?.role !== 'ADMIN') {
        const attempt = await prisma.testAttempt.findFirst({
          where: { userId: req.user!.id, testId: test.id, status: 'SUBMITTED' },
          select: { id: true },
        });
        if (!attempt) {
          return res.status(403).json({ success: false, message: 'Bạn cần nộp bài mới được xem transcript.' });
        }
      }

      // Nếu chưa có transcript, trả về mảng rỗng thay vì null để Frontend không bị lỗi khi dùng .map()
      const responseData = {
        id: groupData.id,
        passageText: groupData.passageText,
        audioUrl: groupData.audioUrl,
        imageUrl: groupData.imageUrl,
        transcript: groupData.transcript || [],
      };

      return res.status(200).json({
        success: true,
        message: 'Lấy dữ liệu Transcript thành công.',
        data: responseData,
      });

    } catch (error: any) {
      fail(res, `[Transcript Get Error]: ${error?.message}`);
    }
  }
};