import { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import { StructureReport, buildStructureReport } from './toeic-standard';

type PrismaReader = Pick<Prisma.TransactionClient, 'testQuestion'>;

/**
 * Chan sua cau truc de STANDARD da PUBLISHED (them/go/xoa/import cau lam vo chuan 200 cau
 * va lam lech luot thi dang dien ra). Tra ve message huong dan dua ve DRAFT khi bi chan.
 */
export async function getStandardLockMessage(testId: string): Promise<string | null> {
  const test = await prisma.test.findUnique({
    where: { id: testId },
    select: { format: true, status: true, title: true },
  });
  if (test && test.format === 'STANDARD' && test.status === 'PUBLISHED') {
    return `Đề chuẩn TOEIC "${test.title}" đã xuất bản không được thêm/gỡ/xóa câu hỏi (sẽ vỡ cấu trúc 200 câu). Hãy đưa về DRAFT, sửa xong rồi publish lại.`;
  }
  return null;
}

/** Dem so cau thuc te tung Part cua de va danh gia co dat chuan TOEIC hay khong. */
export async function getStructureReport(
  testId: string,
  format: 'STANDARD' | 'CUSTOM' = 'CUSTOM',
  client: PrismaReader = prisma,
): Promise<StructureReport> {
  const rows = await client.testQuestion.findMany({
    where: { testId },
    select: { question: { select: { partNumber: true } } },
  });
  const countsByPart: Record<number, number> = {};
  for (const row of rows) {
    const part = row.question.partNumber;
    countsByPart[part] = (countsByPart[part] ?? 0) + 1;
  }
  return buildStructureReport(countsByPart, format);
}
