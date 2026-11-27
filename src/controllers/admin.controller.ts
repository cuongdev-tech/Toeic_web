import { examContentHash, readExam } from './test-attempt.controller';
import { Prisma } from '../generated/prisma/client';
import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { prisma } from '../config/prisma';
import { AttemptStatus, Role } from '../generated/prisma/client';
import { computeStreak, toVnDayNumber } from '../utils/streak';
import { STANDARD_DURATION_MIN } from '../utils/toeic-standard';
import { getStandardLockMessage, getStructureReport } from '../utils/test-structure';
import { checkExamQuality } from '../utils/exam-quality';
import type { StructureReport } from '../utils/toeic-standard';
import {
  MAX_EXPLANATION,
  MAX_QUESTION_TEXT,
  normalizeOption,
  validateDifficulty,
  validateDuration,
  validateOptions,
  validatePartNumber,
  validateTags,
} from '../utils/exam-validation';
import { validatePassword } from '../utils/auth-tokens';

function fail(res: Response, log: unknown, message = 'Không thể xử lý yêu cầu lúc này.'): void {
  console.error(log);
}

/** Audit best-effort: không ghi được log cũng không chặn nghiệp vụ chính. */
async function audit(actorId: string, action: string, entity: string, entityId?: string, metadata?: unknown): Promise<void> {
  try {
    await prisma.auditLog.create({ data: { actorId, action, entity, entityId, metadata: metadata as any } });
  } catch (e) {
    console.error(`[audit] ${action} ${entityId} không ghi được log:`, e);
  }
}

export const createTest = async (req: Request, res: Response) => {
  try {
    const { title, description, duration, format } = req.body;
    const trimmedTitle = typeof title === 'string' ? title.trim() : '';
    if (!trimmedTitle || trimmedTitle.length > 200) {
      return res.status(400).json({ success: false, message: 'Tiêu đề đề thi bắt buộc, tối đa 200 ký tự.' });
    }
    const parsedDuration = validateDuration(duration ?? 120);
    if (!parsedDuration.ok) {
      return res.status(400).json({ success: false, message: parsedDuration.message });
    }
    // STANDARD = de chuan TOEIC 200 cau / 120 phut (ep du so cau tung Part luc publish).
    // CUSTOM = de luyen ngan tu chon. Mac dinh CUSTOM de tuong thich nguoc.
    const parsedFormat = format === undefined || format === null || String(format).trim() === ''
      ? 'CUSTOM'
      : String(format).trim().toUpperCase();
    if (parsedFormat !== 'STANDARD' && parsedFormat !== 'CUSTOM') {
      return res.status(400).json({ success: false, message: 'format phải là STANDARD hoặc CUSTOM.' });
    }

    const test = await prisma.test.create({
      data: {
        authorId: req.user!.id,
        title: trimmedTitle,
        description: typeof description === 'string' ? description.slice(0, 2000) : '',
        duration: parsedDuration.duration,
        format: parsedFormat as 'STANDARD' | 'CUSTOM',
      }
    });
    await audit(req.user!.id, 'TEST_CREATED', 'Test', test.id, { title: trimmedTitle, format: test.format });

    return res.status(201).json({
      success: true,
      message: 'Tạo đề thi thành công',
      data: { test }
    });
  } catch (error: any) {
    fail(res, `Lỗi tạo đề thi: ${error?.message}`);
  }
};

export const addQuestionToTest = async (req: Request, res: Response) => {
  try {
    const testId = String(req.params.testId);
    const { groupId, partNumber, questionText, options, correctAnswer, explanation, difficulty, tags } = req.body;

    const test = await prisma.test.findUnique({ where: { id: testId } });
    if (!test) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đề thi' });
    }
    const standardLock = await getStandardLockMessage(testId);
    if (standardLock) {
      return res.status(409).json({ success: false, message: standardLock });
    }

    if (typeof questionText !== 'string' || !questionText.trim() || questionText.length > MAX_QUESTION_TEXT) {
      return res.status(400).json({ success: false, message: 'Thiếu nội dung câu hỏi hợp lệ.' });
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
      return res.status(400).json({ success: false, message: 'Giải thích quá dài.' });
    }

    if (groupId) {
      const group = await prisma.questionGroup.findFirst({ where: { id: String(groupId), testId } });
      if (!group) return res.status(400).json({ success: false, message: 'Question Group không thuộc đề thi này' });
      if (group.partNumber !== part.part) {
        return res.status(400).json({ success: false, message: `Câu Part ${part.part} không thể nằm trong nhóm Part ${group.partNumber}.` });
      }
    }

    const question = await prisma.$transaction(async (tx) => {
      const createdQuestion = await tx.question.create({
        data: {
          groupId: groupId ? String(groupId) : null,
          partNumber: part.part,
          questionText: questionText.trim(),
          options: parsedOptions.options,
          correctAnswer: letter,
          explanation: explanation ? String(explanation) : null,
          difficulty: parsedDifficulty.difficulty,
          tags: validateTags(tags),
        }
      });

      const lastQuestion = await tx.testQuestion.findFirst({
        where: { testId },
        orderBy: { orderIndex: 'desc' },
        select: { orderIndex: true },
      });
      try {
        await tx.testQuestion.create({
          data: {
            testId,
            questionId: createdQuestion.id,
            orderIndex: (lastQuestion?.orderIndex || 0) + 1,
          },
        });
      } catch (e: any) {
        // Race hiếm trong transaction: thử lại 1 lần với max mới
        if (e?.code !== 'P2002') throw e;
        const retry = await tx.testQuestion.findFirst({ where: { testId }, orderBy: { orderIndex: 'desc' }, select: { orderIndex: true } });
        await tx.testQuestion.create({
          data: { testId, questionId: createdQuestion.id, orderIndex: (retry?.orderIndex || 0) + 1 },
        });
      }
      return createdQuestion;
    });
    await audit(req.user!.id, 'TEST_QUESTION_ADDED', 'TestQuestion', `${testId}:${question.id}`, { testId, questionId: question.id, part: part.part });
    return res.status(201).json({
      success: true,
      message: 'Thêm câu hỏi thành công',
      data: { question }
    });
  } catch (error: any) {
    fail(res, `Lỗi thêm câu hỏi: ${error?.message}`);
  }
};

export const getAdminStats = async (req: Request, res: Response) => {
  try {
    const [totalStudents, activeStudents, totalTests, publishedTests, totalAttempts, submittedAttempts, scoreAggregate, submittedDates, wrongAnswers, perTestStats] = await Promise.all([
      prisma.user.count({
        where: { role: Role.STUDENT },
      }),
      prisma.user.count({ where: { role: Role.STUDENT, isActive: true } }),
      prisma.test.count(),
      prisma.test.count({ where: { status: 'PUBLISHED' } }),
      prisma.testAttempt.count(),
      prisma.testAttempt.count({ where: { status: 'SUBMITTED' } }),
      prisma.testAttempt.aggregate({ where: { status: 'SUBMITTED', totalScore: { not: null } }, _avg: { totalScore: true } }),
      // Chart + student/admin khớp nhau: chỉ lượt ĐÃ NỘP, mốc submittedAt (startedAt là lúc mở đề).
      prisma.testAttempt.findMany({
        where: { status: 'SUBMITTED', submittedAt: { not: null } },
        select: { submittedAt: true },
      }),
      // Chỉ tính câu sai trên lượt đã nộp (loại autosave IN_PROGRESS), gồm cả câu bỏ trống (isCorrect=false).
      prisma.attemptAnswer.groupBy({
        by: ['questionId'],
        where: { attempt: { status: 'SUBMITTED' }, isCorrect: false },
        _count: { questionId: true },
        orderBy: { _count: { questionId: 'desc' } },
        take: 5,
      }),
      prisma.test.findMany({
        select: {
          id: true, title: true, status: true, duration: true,
          _count: { select: { questions: true } },
          attempts: {
            where: { status: 'SUBMITTED', totalScore: { not: null } },
            select: { totalScore: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const wrongQuestionIds = wrongAnswers.map((item) => item.questionId);
    const wrongQuestions = wrongQuestionIds.length
      ? await prisma.question.findMany({ where: { id: { in: wrongQuestionIds } }, select: { id: true, questionText: true, partNumber: true } })
      : [];
    const wrongQuestionMap = new Map(wrongQuestions.map((question) => [question.id, question]));

    // Template 7 ngày VN (UTC+7) để khớp streak/weeklyProgress phía học viên.
    const now = new Date();
    const todayVn = Math.floor((now.getTime() + 7 * 60 * 60 * 1000) / 86400000);
    const last7DaysTemplate = Array.from({ length: 7 }, (_, i) => {
      const dayNum = todayVn - (6 - i);
      const start = new Date(dayNum * 86400000 - 7 * 60 * 60 * 1000);
      const shifted = new Date(start.getTime() + 7 * 60 * 60 * 1000);
      const y = shifted.getUTCFullYear();
      const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
      const d = String(shifted.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    });

    const toVnKey = (dt: Date): string => {
      const shifted = new Date(dt.getTime() + 7 * 60 * 60 * 1000);
      const y = shifted.getUTCFullYear();
      const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
      const d = String(shifted.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    };
    // Lọc và đếm lượt NỘP trong 7 ngày qua bằng JS thuần (tránh lỗi SQL dialect).
    const countByDate = new Map<string, number>();
    for (const att of submittedDates) {
      if (!att.submittedAt) continue;
      const key = toVnKey(new Date(att.submittedAt));
      countByDate.set(key, (countByDate.get(key) ?? 0) + 1);
    }
    const chartData = last7DaysTemplate.map((dateStr) => ({
      date: dateStr,
      count: countByDate.get(dateStr) ?? 0,
    }));

    return res.status(200).json({
      success: true,
      message: 'Lấy dữ liệu thống kê Admin thành công',
      data: {
        overview: {
          totalStudents,
          totalTests,
          publishedTests,
          totalAttempts,
          submittedAttempts,
          activeStudents,
          completionRate: totalAttempts ? Math.round((submittedAttempts / totalAttempts) * 100) : 0,
          averageScore: Math.round(scoreAggregate._avg.totalScore || 0),
        },
        chartData: {
          last7DaysAttempts: chartData,
        },
        mostMissedQuestions: wrongAnswers.map((item) => ({ ...wrongQuestionMap.get(item.questionId), wrongCount: item._count.questionId })),
        perTestStats: perTestStats.map((test) => {
          const scores = test.attempts.map((a) => a.totalScore || 0);
          return {
            id: test.id,
            title: test.title,
            status: test.status,
            questionCount: test._count.questions,
            submittedCount: scores.length,
            averageScore: scores.length ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length) : 0,
            bestScore: scores.length ? Math.max(...scores) : 0,
          };
        }),
      },
    });
  } catch (error: any) {
    fail(res, '[Admin Dashboard Error]', 'Lỗi server khi tính toán số liệu thống kê Admin.');
  }
};

export const getAdminTests = async (_req: Request, res: Response) => {
  try {
    const tests = await prisma.test.findMany({ orderBy: { createdAt: 'desc' } });
    return res.status(200).json({ success: true, data: tests });
  } catch (error: any) {
    fail(res, `Lỗi getAdminTests: ${error?.message}`);
  }
};

export const updateTestStatus = async (req: Request, res: Response) => {
  try {
    const status = req.body.status;
    if (status !== 'DRAFT' && status !== 'PUBLISHED') {
      return res.status(400).json({ success: false, message: 'Trạng thái đề thi không hợp lệ.' });
    }
    const testId = String(req.params.testId);
    const existing = await prisma.test.findUnique({ where: { id: testId }, select: { id: true, format: true, duration: true } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
    }
    // Đếm cấu trúc + chốt publish trong CÙNG 1 transaction: admin khác thêm/xóa câu
    // xen giữa lúc check và lúc update sẽ không lọt đề non-chuẩn lên PUBLISHED.
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "tests" WHERE "id" = ${testId} FOR UPDATE`;
      const current = await tx.test.findUniqueOrThrow({ where: { id: testId } });
      if (status === 'PUBLISHED' && current.status === 'PUBLISHED') {
        return { test: current, blocked: null, structure: null };
      }
      if (status === 'PUBLISHED' && current.reviewState !== 'APPROVED') {
        return { blocked: 'Đề cần được duyệt trong trang Biên tập trước khi xuất bản.', structure: null };
      }
      const structure: StructureReport | null = status === 'PUBLISHED'
        ? await getStructureReport(testId, current.format, tx)
        : null;
      // Không cho publish đề rỗng (học viên sẽ thấy đề không có câu nào)
      if (status === 'PUBLISHED') {
        if (!structure || structure.total === 0) {
          return { blocked: 'Đề thi chưa có câu hỏi, không thể xuất bản.', structure };
        }
        // Đề STANDARD phải đúng cấu trúc TOEIC 200 câu (6/25/39/30/30/16/54) và đúng 120 phút.
        if (current.format === 'STANDARD') {
          if (!structure.compliant) {
            return {
              blocked: `Đề STANDARD chưa đủ cấu trúc TOEIC 200 câu (${structure.total}/200). ${structure.warnings.join(' ')}`,
              structure,
            };
          }
          if (current.duration !== STANDARD_DURATION_MIN) {
            return {
              blocked: `Đề STANDARD phải đúng ${STANDARD_DURATION_MIN} phút (hiện tại ${current.duration} phút).`,
              structure,
            };
          }
          const missingListening = await tx.testQuestion.count({
            where: { testId, question: {
              partNumber: { gte: 1, lte: 4 },
              OR: [{ groupId: null }, { group: { audioUrl: null } }, { group: { audioUrl: '' } }],
            } },
          });
          if (missingListening) return { blocked: `Còn ${missingListening} câu Nghe chưa có audio.`, structure };
        }
      }
      const snapshot = status === 'PUBLISHED' ? await readExam(tx, testId, current) : null;
      if (snapshot) {
        const quality = await checkExamQuality(snapshot);
        if (quality.errors) return { blocked: `Còn ${quality.errors} lỗi nội dung. Mở mục Kiểm tra chất lượng để xem từng lỗi.`, structure, quality };
        const approval = await tx.auditLog.findFirst({
          where: { entity: 'Test', entityId: testId, action: 'TEST_REVIEW_APPROVE' },
          orderBy: { createdAt: 'desc' }, select: { metadata: true },
        });
        const metadata = approval?.metadata;
        const approvedHash = metadata && typeof metadata === 'object' && 'hash' in metadata ? metadata.hash : null;
        if (approvedHash !== examContentHash(snapshot)) {
          return { blocked: 'Nội dung đã thay đổi sau khi duyệt. Hãy trả đề về nháp rồi gửi duyệt lại.', structure };
        }
      }
      const updated = await tx.test.update({
        where: { id: testId }, data: { status, reviewState: status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT' },
      });
      if (snapshot) {
        const last = await tx.testVersion.findFirst({ where: { testId }, orderBy: { number: 'desc' }, select: { number: true } });
        await tx.testVersion.create({ data: { testId, number: (last?.number ?? 0) + 1, snapshot: snapshot as unknown as Prisma.InputJsonValue } });
      }
      await tx.auditLog.create({ data: { actorId: req.user!.id, action: `TEST_${status}`, entity: 'Test', entityId: updated.id, metadata: { status, format: existing.format } } });
      return { blocked: null as string | null, structure, test: updated };
    });
    if (result.blocked) {
      return res.status(400).json({ success: false, message: result.blocked, data: { structure: result.structure,
        ...('quality' in result ? { quality: result.quality } : {}) } });
    }
    // Đề CUSTOM chưa chuẩn thì kèm cảnh báo để admin biết (không chặn publish đề luyện).
    const structure = result.structure ?? (status === 'PUBLISHED' ? await getStructureReport(testId, result.test!.format) : null);
    return res.json({ success: true, data: { test: result.test, structure } });
  } catch (error: any) {
    if (error?.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
    }
    fail(res, `Lỗi updateTestStatus: ${error?.message}`);
  }
};

export const getUsers = async (req: Request, res: Response) => {
  try {
    const pageRaw = Number(req.query.page);
    const limitRaw = Number(req.query.limit);
    const page = req.query.page === undefined || req.query.page === '' ? 1 : Math.floor(pageRaw);
    const limit = req.query.limit === undefined || req.query.limit === '' ? 20 : Math.floor(limitRaw);
    if (!Number.isFinite(page) || page < 1) {
      return res.status(400).json({ success: false, message: 'page phải là số nguyên >= 1.' });
    }
    if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ success: false, message: 'limit phải từ 1 đến 100.' });
    }
    const where = { role: Role.STUDENT };
    const total = await prisma.user.count({ where });
    // Clamp trang (đồng nhất GET /tests và my-history): client không kẹt trang trống.
    const totalPages = Math.ceil(total / limit);
    const safePage = totalPages ? Math.min(page, totalPages) : 1;
    const users = await prisma.user.findMany({
      where,
      select: { id: true, email: true, fullName: true, isActive: true, targetScore: true, createdAt: true, _count: { select: { testAttempts: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (safePage - 1) * limit,
      take: limit,
    });
    return res.json({ success: true, data: { users, pagination: { page: safePage, limit, total, totalPages } } });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Không thể tải danh sách học viên.' });
  }
};

// Chi tiết 1 học viên: hồ sơ + tổng quan + streak + lịch sử + câu sai nhiều.
export const getUserDetail = async (req: Request, res: Response) => {
  try {
    const userId = String(req.params.userId);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, email: true, fullName: true, role: true,
        isActive: true, targetScore: true, createdAt: true,
      },
    });
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy học viên.' });

    const [submitted, recent, wrongGroups, vocabCount, sessionDates] = await Promise.all([
      prisma.testAttempt.findMany({
        where: { userId, status: AttemptStatus.SUBMITTED },
        select: { totalScore: true, submittedAt: true, startedAt: true },
        orderBy: { submittedAt: 'asc' },
      }),
      prisma.testAttempt.findMany({
        where: { userId },
        omit: { examSnapshot: true },
        include: { test: { select: { id: true, title: true } } },
        orderBy: { startedAt: 'desc' },
        take: 20,
      }),
      prisma.attemptAnswer.groupBy({
        by: ['questionId'],
        where: { attempt: { userId, status: AttemptStatus.SUBMITTED }, isCorrect: false },
        _count: { questionId: true },
        orderBy: { _count: { questionId: 'desc' } },
        take: 5,
      }),
      prisma.vocabulary.count({ where: { userId } }),
      prisma.practiceSession.findMany({ where: { userId }, select: { createdAt: true } }),
    ]);

    // Điểm null loại khỏi trung bình/cao nhất, chart dùng submittedAt — khớp dashboard/analytics.
    const scores = submitted.flatMap((a) => (typeof a.totalScore === 'number' ? [a.totalScore] : []));
    const wrongQuestions = await prisma.question.findMany({
      where: { id: { in: wrongGroups.map((g) => g.questionId) } },
      select: { id: true, questionText: true, partNumber: true },
    });
    const wrongMap = new Map(wrongQuestions.map((q) => [q.id, q]));

    return res.json({
      success: true,
      data: {
        user,
        vocabCount,
        overview: {
          totalCompleted: submitted.length,
          bestScore: scores.length ? Math.max(...scores) : 0,
          averageScore: scores.length ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length) : 0,
        },
        streak: computeStreak(
          submitted
            .filter((a) => a.submittedAt)
            .map((a) => ({ startedAt: a.submittedAt as Date, submittedAt: a.submittedAt, status: 'SUBMITTED' as const })),
          new Date(),
          sessionDates.map((s) => toVnDayNumber(new Date(s.createdAt))),
        ),
        scoreHistory: submitted
          .filter((a) => a.submittedAt && typeof a.totalScore === 'number')
          .map((a) => ({ date: a.submittedAt as Date, score: a.totalScore as number })),
        recentAttempts: recent.map((a) => ({
          id: a.id, testId: a.testId, testTitle: a.test?.title || 'Đề thi',
          status: a.status, totalScore: a.totalScore,
          listeningScore: a.listeningScore, readingScore: a.readingScore,
          cheatWarningCount: a.cheatWarningCount,
          submittedAt: a.submittedAt, startedAt: a.startedAt,
        })),
        mostMissedQuestions: wrongGroups.map((g) => ({ ...wrongMap.get(g.questionId), wrongCount: g._count.questionId })),
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Không thể tải chi tiết học viên.' });
  }
};

// Đặt lại mật khẩu cho HỌC VIÊN: admin tự nhập hoặc để hệ thống sinh mật khẩu tạm (trả 1 lần).
// Chặn: reset admin khác (leo thang), tự reset chính mình (phải qua đổi mật khẩu + currentPassword).
export const resetUserPassword = async (req: Request, res: Response) => {
  try {
    const userId = String(req.params.userId);
    if (userId === req.user?.id) {
      return res.status(400).json({ success: false, message: 'Không thể tự đặt lại mật khẩu qua API này. Hãy dùng chức năng đổi mật khẩu.' });
    }
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy học viên.' });
    if (user.role !== Role.STUDENT) {
      return res.status(403).json({ success: false, message: 'Không thể đặt lại mật khẩu của quản trị viên qua API này.' });
    }

    let tempPassword: string | null = null;
    let newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
    if (!newPassword) {
      // 128-bit entropy, không prefix đoán được
      newPassword = crypto.randomBytes(16).toString('hex');
      tempPassword = newPassword;
    }
    // Dùng chung chính sách user (gồm giới hạn 72 byte chống bcrypt truncate làm lệch login).
    const policyError = validatePassword(newPassword);
    if (policyError) {
      return res.status(400).json({ success: false, message: policyError });
    }
    const hashed = await bcrypt.hash(newPassword, 10);
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { password: hashed, mustChangePassword: true } }),
      // Vô hiệu phiên đăng nhập + link reset cũ của học viên
      prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
      prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
      prisma.auditLog.create({
        data: { actorId: req.user!.id, action: 'USER_PASSWORD_RESET', entity: 'User', entityId: userId },
      }),
    ]);
    return res.json({
      success: true,
      message: tempPassword ? 'Đã đặt lại mật khẩu. Hãy gửi mật khẩu tạm này cho học viên (chỉ hiện 1 lần).' : 'Đã đặt mật khẩu mới cho học viên.',
      data: tempPassword ? { tempPassword } : {},
    });
  } catch (error: any) {
    if (error?.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy học viên.' });
    }
    return res.status(500).json({ success: false, message: 'Không thể đặt lại mật khẩu.' });
  }
};

export const updateUserStatus = async (req: Request, res: Response) => {
  try {
    const userId = String(req.params.userId);
    // Boolean strict: "false"/"0" string không được đảo thành true
    if (req.body.isActive !== true && req.body.isActive !== false) {
      return res.status(400).json({ success: false, message: 'Trạng thái không hợp lệ.' });
    }
    if (userId === req.user?.id) {
      return res.status(400).json({ success: false, message: 'Không thể tự khóa/mở khóa chính mình.' });
    }
    const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
    if (!target) return res.status(404).json({ success: false, message: 'Không tìm thấy học viên.' });
    if (target.role !== Role.STUDENT) {
      return res.status(403).json({ success: false, message: 'Không thể khóa/mở khóa tài khoản quản trị viên.' });
    }
    const isActive = req.body.isActive as boolean;
    const ops: any[] = [
      prisma.user.update({ where: { id: userId }, data: { isActive }, select: { id: true, isActive: true } }),
      prisma.auditLog.create({ data: { actorId: req.user!.id, action: isActive ? 'USER_UNBLOCKED' : 'USER_BLOCKED', entity: 'User', entityId: userId, metadata: { isActive } } }),
    ];
    if (!isActive) {
      // Khóa tài khoản thì đá mọi phiên đang đăng nhập ra
      ops.splice(1, 0, prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }));
    }
    await prisma.$transaction(ops);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true } });
    return res.json({ success: true, data: { user } });
  } catch (error: any) {
    if (error?.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy học viên.' });
    }
    return res.status(500).json({ success: false, message: 'Không thể cập nhật trạng thái.' });
  }
};

export const getAuditLogs = async (req: Request, res: Response) => {
  try {
    const pageRaw = Number(req.query.page);
    const limitRaw = Number(req.query.limit);
    const page = req.query.page === undefined || req.query.page === '' ? 1 : Math.floor(pageRaw);
    const limit = req.query.limit === undefined || req.query.limit === '' ? 50 : Math.floor(limitRaw);
    if (!Number.isFinite(page) || page < 1) {
      return res.status(400).json({ success: false, message: 'page phải là số nguyên >= 1.' });
    }
    if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ success: false, message: 'limit phải từ 1 đến 100.' });
    }
    const total = await prisma.auditLog.count();
    // Clamp trang (đồng nhất các list khác): client không kẹt trang trống.
    const totalPages = Math.ceil(total / limit);
    const safePage = totalPages ? Math.min(page, totalPages) : 1;
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { email: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (safePage - 1) * limit,
      take: limit,
    });
    return res.json({ success: true, data: { logs, pagination: { page: safePage, limit, total, totalPages } } });
  } catch {
    return res.status(500).json({ success: false, message: 'Không thể tải audit log.' });
  }
};
