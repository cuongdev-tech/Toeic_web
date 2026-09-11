-- Chong trung tu vung khac hoa/thuong ("Contract" vs "contract"):
-- unique thuong cua Postgres phan biet hoa/thuong, them unique index tren LOWER().
-- P2002 tu index nay duoc app bat san (409), khong doi hanh vi hien tai.

CREATE UNIQUE INDEX "vocabularies_userId_lower_word_unique" ON "vocabularies"("userId", (LOWER("word")));

CREATE UNIQUE INDEX "topic_words_topicId_lower_word_unique" ON "topic_words"("topicId", (LOWER("word")));
