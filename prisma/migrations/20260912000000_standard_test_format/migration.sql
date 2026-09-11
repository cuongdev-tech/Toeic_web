-- Standard TOEIC test format: Test.format + TestAttempt.listeningDeadlineAt
-- De cu giu format=CUSTOM (khong ep chuan nguoc), luot thi cu fallback startedAt + 45 phut.

-- 1. Enum dinh dang de thi
CREATE TYPE "TestFormat" AS ENUM ('STANDARD', 'CUSTOM');

-- 2. Cot format cho de thi (default CUSTOM de tuong thich nguoc)
ALTER TABLE "tests" ADD COLUMN "format" "TestFormat" NOT NULL DEFAULT 'CUSTOM';

-- 3. Moc het gio phan Nghe cho luot thi chuan (null voi luot cu -> fallback +45 phut)
ALTER TABLE "test_attempts" ADD COLUMN "listeningDeadlineAt" TIMESTAMP(3);
