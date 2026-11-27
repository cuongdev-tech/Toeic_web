export const seriesTargets = [
  ['TOEIC Sprint 30 — Luyện đề ngắn', 'Luyện tổng hợp'],
  ['TOEIC Listening Focus 45', 'Nghe theo tình huống'],
  ['TOEIC Reading Focus 60', 'Đọc hiểu trong công việc'],
  ['Luyện ngữ pháp Part 5 — 20 câu', 'Ngữ pháp công sở'],
  ['Đọc hiểu tổng hợp 30', 'Đọc email và thông báo'],
  ['Luyện nghe Part 2/3/4', 'Hỏi đáp và hội thoại'],
  ['Thi thử tổng hợp 60', 'Nghe và đọc tổng hợp'],
  ['Part 5 | Ngữ pháp công sở', 'Từ loại và ngữ pháp'],
  ['Part 6 | Điền từ trong email công việc', 'Điền từ trong email'],
  ['Part 7 | Đọc đối chiếu tài liệu', 'Đọc đối chiếu tài liệu'],
].map(([originalTitle, topic], index) => ({
  number: index + 2,
  originalTitle,
  title: `Thi thử TOEIC ${String(index + 2).padStart(2, '0')} | ${topic}`,
}));
