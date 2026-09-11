-- Phase 3 exam integrity: cờ nộp muộn + unique chống 2 lượt IN_PROGRESS cùng (user, test)

-- 1. Cờ nộp trong ân hạn sau deadline
ALTER TABLE "test_attempts" ADD COLUMN "isLate" BOOLEAN NOT NULL DEFAULT false;

-- 2. Mỗi user chỉ có đúng 1 lượt đang làm cho mỗi đề (chống race 2 tab bấm start cùng lúc).
-- Partial index nên các lượt SUBMITTED/ABANDONED cũ không bị ảnh hưởng.
-- LƯU Ý: index này tạo bằng SQL thuần nên `prisma migrate diff`/`db pull` sẽ thấy drift;
-- đó là chủ ý (Prisma schema chưa biểu diễn được partial unique index).
CREATE UNIQUE INDEX "test_attempts_one_in_progress" ON "test_attempts"("userId", "testId") WHERE "status" = 'IN_PROGRESS';
