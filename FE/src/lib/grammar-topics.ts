/** Catalogue chủ điểm ngữ pháp TOEIC (Part 5/6).
 * Mỗi chủ điểm gắn với 1 tag để admin gõ vào ô Tags của câu hỏi
 * (cách nhau bởi dấu phẩy). Trang Ngữ pháp luyện đúng tag đó;
 * kho chưa gắn tag thì tự rớt về luyện Part 5 chung.
 */
export interface GrammarTopic {
  id: string;
  title: string;
  tag: string;
  parts: number[];
  summary: string;
  points: string[];
  example: string;
}

export const GRAMMAR_TOPICS: GrammarTopic[] = [
  {
    id: 'hien-tai-don-tiep-dien',
    title: 'Thì hiện tại đơn & tiếp diễn',
    tag: 'Thì hiện tại',
    parts: [5],
    summary: 'Thói quen, sự thật vs việc đang diễn ra.',
    points: [
      'Hiện tại đơn: thói quen, lịch trình, sự thật — chủ ngữ số ít thêm s/es.',
      'Hiện tại tiếp diễn: am/is/are + V-ing, việc đang diễn ra quanh lúc nói.',
      'Dấu hiệu: every day, usually → đơn; now, at the moment, currently → tiếp diễn.',
    ],
    example: 'The marketing team ___ a meeting every Monday. (holds)',
  },
  {
    id: 'qua-khu',
    title: 'Thì quá khứ đơn & hoàn thành',
    tag: 'Thì quá khứ',
    parts: [5],
    summary: 'Việc đã xong trong quá khứ và thứ tự trước–sau.',
    points: [
      'Quá khứ đơn: V-ed/V2, đi với yesterday, last week, in 2019, ago.',
      'Quá khứ hoàn thành: had + V3, việc xong TRƯỚC một mốc quá khứ khác.',
      'Thấy "by the time / before + quá khứ" thì nghĩ tới had + V3.',
    ],
    example: 'By the time we arrived, the seminar ___. (had started)',
  },
  {
    id: 'tuong-lai',
    title: 'Thì tương lai & dự đoán',
    tag: 'Thì tương lai',
    parts: [5],
    summary: 'will, be going to và hiện tại tiếp diễn chỉ tương lai.',
    points: [
      'will + V: quyết định lúc nói, hứa hẹn, dự đoán chung chung.',
      'be going to + V: đã có kế hoạch, dự đoán có căn cứ.',
      'Hiện tại tiếp diễn cũng chỉ tương lai đã sắp xếp: We are launching next month.',
    ],
    example: 'We ___ the new branch in June as planned. (will open / are opening)',
  },
  {
    id: 'bi-dong',
    title: 'Câu bị động',
    tag: 'Bị động',
    parts: [5],
    summary: 'Nhấn mạnh đối tượng chịu tác động, không cần biết ai làm.',
    points: [
      'Công thức: be + V3 (chia be theo thì: is built, was built, will be built).',
      'Thiếu be mà chỉ có V3 → câu sai; thiếu V3 mà chỉ có be → cũng sai.',
      'by + tác nhân thường bị lược; chú ý cụm be made of / be composed of.',
    ],
    example: 'The new bridge ___ completed last year. (was)',
  },
  {
    id: 'menh-de-quan-he',
    title: 'Mệnh đề quan hệ',
    tag: 'Mệnh đề quan hệ',
    parts: [5, 6],
    summary: 'who/which/that/whose và rút gọn mệnh đề.',
    points: [
      'who → người, which → vật, that → cả hai, whose → sở hữu, where/when → nơi/chốn.',
      'Rút gọn chủ động: V-ing (the man standing...); bị động: V3 (the report written...).',
      'Sau giới từ chỉ dùng whom/which, không dùng that: in which, for whom.',
    ],
    example: 'The candidate ___ resume impressed us will be interviewed. (whose)',
  },
  {
    id: 'cau-dieu-kien',
    title: 'Câu điều kiện & câu ước',
    tag: 'Câu điều kiện',
    parts: [5],
    summary: 'Loại 1 (thật), loại 2 (không thật hiện tại), loại 3 (không thật quá khứ).',
    points: [
      'Loại 1: If + hiện tại đơn, will + V.',
      'Loại 2: If + quá khứ đơn (be → were với mọi ngôi), would + V.',
      'Loại 3: If + had + V3, would have + V3. Unless = if... not.',
    ],
    example: 'If we had known earlier, we ___ differently. (would have acted)',
  },
  {
    id: 'so-sanh',
    title: 'So sánh hơn, nhất & bằng',
    tag: 'So sánh',
    parts: [5],
    summary: 'Cấu trúc so sánh và từ đi kèm từng loại.',
    points: [
      'Hơn: adj-er/more + adj + than. Nhất: the + adj-est/most.',
      'Bằng: as + adj + as; not so/as + adj + as.',
      'Tính từ ngắn 1 âm tiết → -er/-est; dài → more/most (trừ good/better/best, bad/worse/worst).',
    ],
    example: 'This is the ___ efficient route to the airport. (most)',
  },
  {
    id: 'tu-loai',
    title: 'Từ loại: danh, tính, trạng từ',
    tag: 'Từ loại',
    parts: [5],
    summary: 'Nhìn vị trí trong câu là biết cần loại từ nào.',
    points: [
      'Sau mạo từ/tính từ sở hữu cần DANH từ: a ___ (decision).',
      'Trước danh từ cần TÍNH từ: a ___ decision (final).',
      'Bổ nghĩa cho động/cả câu cần TRẠNG từ: finished ___ (promptly).',
    ],
    example: 'Please handle the matter ___ to avoid delays. (promptly)',
  },
  {
    id: 'gioi-tu',
    title: 'Giới từ thời gian & nơi chốn',
    tag: 'Giới từ',
    parts: [5],
    summary: 'in/on/at và các cụm giới từ văn phòng.',
    points: [
      'Thời gian: at + giờ, on + ngày/thứ, in + tháng/năm/buổi.',
      'Nơi chốn: at + điểm cụ thể, on + mặt phẳng/tầng, in + không gian kín.',
      'Học thuộc cụm: in charge of, prior to, in addition to, with regard to.',
    ],
    example: 'The meeting is scheduled ___ Monday morning. (on)',
  },
  {
    id: 'lien-tu',
    title: 'Liên từ & trạng từ liên kết',
    tag: 'Liên từ',
    parts: [5, 6],
    summary: 'Nối mệnh đề: nguyên nhân, nhượng bộ, mục đích, kết quả.',
    points: [
      'Nguyên nhân: because, since, as. Nhượng bộ: although, despite + N/V-ing.',
      'Mục đích: to + V / so that + mệnh đề. Kết quả: so... that, therefore.',
      'Despite/In spite of + cụm danh từ (không + mệnh đề đầy đủ).',
    ],
    example: '___ the rain, the outdoor event continued. (Despite)',
  },
  {
    id: 'danh-dong-tu',
    title: 'Danh động từ & To-V',
    tag: 'Danh động từ',
    parts: [5],
    summary: 'Sau động từ nào dùng V-ing, sau động từ nào dùng to-V.',
    points: [
      'V-ing sau: enjoy, avoid, consider, finish, suggest, mind, practice.',
      'to-V sau: agree, decide, expect, hope, plan, promise, want.',
      'Sau giới từ luôn là V-ing: interested in learning, thank you for coming.',
    ],
    example: 'We considered ___ to another supplier. (switching)',
  },
  {
    id: 'dai-tu',
    title: 'Đại từ & sở hữu',
    tag: 'Đại từ',
    parts: [5],
    summary: 'Phân biệt chủ ngữ, tân ngữ, sở hữu và phản thân.',
    points: [
      'Chủ ngữ (I/we/they) đứng đầu mệnh đề; tân ngữ (me/us/them) sau động/giới từ.',
      'Tính từ sở hữu (my/our/their) + danh từ; đại từ sở hữu (mine/ours/theirs) đứng một mình.',
      'Each/Every + danh từ SỐ ÍT; both/either/neither chỉ dùng cho 2 đối tượng.',
    ],
    example: 'Each employee must submit ___ report by Friday. (his or her / their)',
  },
];
