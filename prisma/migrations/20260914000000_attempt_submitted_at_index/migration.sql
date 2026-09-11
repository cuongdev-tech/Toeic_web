-- Index cho submittedAt: dashboard/analytics/admin sort + filter theo moc nop bai.
-- Truoc day chi co index startedAt nen de lon phai sort in-memory / full-scan.

CREATE INDEX "test_attempts_submittedAt_idx" ON "test_attempts"("submittedAt");
