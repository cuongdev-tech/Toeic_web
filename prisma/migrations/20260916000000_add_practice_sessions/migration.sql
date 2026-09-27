-- Phien luyen nhe (Practice/Listening/Quiz/Match) cho streak mo rong + accuracy Part.
-- Ghi fire-and-forget tu man result, xoa user thi xoa kem (Cascade).

CREATE TABLE "practice_sessions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "kind" TEXT NOT NULL,
    "partNumber" INTEGER,
    "total" INTEGER NOT NULL,
    "correct" INTEGER NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "practice_sessions_user_created_idx" ON "practice_sessions"("userId", "createdAt");
