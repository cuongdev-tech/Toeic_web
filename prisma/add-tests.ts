/* Cộng thêm đề thi vào kho (KHÔNG xóa gì cả, chạy lại cũng không trùng).
 * Chạy: npx tsx prisma/add-tests.ts   (DB local qua DATABASE_URL trong .env)
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '../src/config/prisma';
import { readExam } from '../src/controllers/test-attempt.controller';
import type { Prisma } from '../src/generated/prisma/client';
import { workplaceTests } from './workplace-tests';
import { loadFullMock } from './full-mock/pack';
import { seriesTargets } from './full-mock/series-targets';
import { STANDARD_PART_COUNTS } from '../src/utils/toeic-standard';


export type QDef = {
  part: number;
  text: string;
  options: string[];
  correct: string;
  explanation: string;
  tags: string[];
  difficulty?: 'EASY' | 'MEDIUM' | 'HARD';
};

type GroupDef = {
  part: number;
  title: string;
  passage?: string;
  audioUrl?: string;
  imageUrl?: string;
  transcript?: { startTime: number; endTime: number; text: string }[];
  questions: QDef[];
};

export type TestDef = {
  id?: string;
  format?: 'STANDARD' | 'CUSTOM';
  data: { title: string; description: string; duration: number };
  solo: QDef[];
  groups: GroupDef[];
};

const fmt = (letter: string, text: string) => `${letter}. ${text}`;

/* Đề 4: Ngữ pháp Part 5 — 20 câu, tag đúng 12 chủ điểm trang Ngữ pháp. */
const TEST4_SOLO: QDef[] = [
  { part: 5, text: 'The finance team ___ its budget report every Friday.', options: [fmt('A', 'submits'), fmt('B', 'submit'), fmt('C', 'submitted'), fmt('D', 'submitting')], correct: 'A', explanation: 'Thì hiện tại đơn, chủ ngữ số ít "team" + s.', tags: ['Grammar', 'Thì hiện tại'], difficulty: 'EASY' },
  { part: 5, text: 'We ___ the new supplier last month after long negotiations.', options: [fmt('A', 'choose'), fmt('B', 'chose'), fmt('C', 'chosen'), fmt('D', 'choosing')], correct: 'B', explanation: '"last month" → quá khứ đơn: chose.', tags: ['Grammar', 'Thì quá khứ'], difficulty: 'EASY' },
  { part: 5, text: 'The CEO ___ the annual results tomorrow morning.', options: [fmt('A', 'announces'), fmt('B', 'announced'), fmt('C', 'will announce'), fmt('D', 'has announced')], correct: 'C', explanation: '"tomorrow morning" → tương lai: will announce.', tags: ['Grammar', 'Thì tương lai'], difficulty: 'EASY' },
  { part: 5, text: 'All applications must ___ by the HR department.', options: [fmt('A', 'review'), fmt('B', 'reviewing'), fmt('C', 'reviewed'), fmt('D', 'be reviewed')], correct: 'D', explanation: 'Bị động với must: must be + V3.', tags: ['Grammar', 'Bị động'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The new highway ___ in 2022 to reduce traffic.', options: [fmt('A', 'built'), fmt('B', 'was built'), fmt('C', 'has build'), fmt('D', 'is build')], correct: 'B', explanation: 'Bị động quá khứ: was built in 2022.', tags: ['Grammar', 'Bị động'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The engineer ___ designed the bridge won an award.', options: [fmt('A', 'who'), fmt('B', 'which'), fmt('C', 'whose'), fmt('D', 'whom')], correct: 'A', explanation: 'Chỉ người làm chủ ngữ: who.', tags: ['Grammar', 'Mệnh đề quan hệ'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The documents ___ on the desk need your signature.', options: [fmt('A', 'lie'), fmt('B', 'lay'), fmt('C', 'lying'), fmt('D', 'lain')], correct: 'C', explanation: 'Rút gọn mệnh đề chủ động: V-ing (lying on the desk).', tags: ['Grammar', 'Mệnh đề quan hệ'], difficulty: 'HARD' },
  { part: 5, text: 'If it rains tomorrow, the match ___ indoors.', options: [fmt('A', 'will hold'), fmt('B', 'holds'), fmt('C', 'held'), fmt('D', 'will be held')], correct: 'D', explanation: 'Điều kiện loại 1 + bị động: will be held.', tags: ['Grammar', 'Câu điều kiện'], difficulty: 'MEDIUM' },
  { part: 5, text: 'If I ___ more time, I would learn Japanese.', options: [fmt('A', 'have'), fmt('B', 'have had'), fmt('C', 'will have'), fmt('D', 'had')], correct: 'D', explanation: 'Điều kiện loại 2: If + quá khứ đơn, would + V.', tags: ['Grammar', 'Câu điều kiện'], difficulty: 'MEDIUM' },
  { part: 5, text: 'This laptop is ___ than the previous model.', options: [fmt('A', 'lighter'), fmt('B', 'light'), fmt('C', 'lightest'), fmt('D', 'more light')], correct: 'A', explanation: 'So sánh hơn + than: lighter.', tags: ['Grammar', 'So sánh'], difficulty: 'EASY' },
  { part: 5, text: 'She is one of the ___ designers in the company.', options: [fmt('A', 'creative'), fmt('B', 'more creative'), fmt('C', 'most creative'), fmt('D', 'creativeness')], correct: 'C', explanation: '"one of the" + so sánh nhất: most creative.', tags: ['Grammar', 'So sánh'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The manager praised her ___ work on the project.', options: [fmt('A', 'exception'), fmt('B', 'exceptionally'), fmt('C', 'except'), fmt('D', 'exceptional')], correct: 'D', explanation: 'Trước danh từ "work" cần tính từ: exceptional.', tags: ['Grammar', 'Từ loại'], difficulty: 'MEDIUM' },
  { part: 5, text: 'Please fill in the form ___ and return it today.', options: [fmt('A', 'careful'), fmt('B', 'carefully'), fmt('C', 'carefulness'), fmt('D', 'cares')], correct: 'B', explanation: 'Bổ nghĩa cho động từ "fill in" cần trạng từ: carefully.', tags: ['Grammar', 'Từ loại'], difficulty: 'EASY' },
  { part: 5, text: 'The workshop will be held ___ June 20.', options: [fmt('A', 'in'), fmt('B', 'at'), fmt('C', 'for'), fmt('D', 'on')], correct: 'D', explanation: 'Ngày cụ thể dùng giới từ "on".', tags: ['Grammar', 'Giới từ'], difficulty: 'EASY' },
  { part: 5, text: 'He has worked here ___ 2018.', options: [fmt('A', 'for'), fmt('B', 'from'), fmt('C', 'during'), fmt('D', 'since')], correct: 'D', explanation: 'Hiện tại hoàn thành + mốc thời gian: since 2018.', tags: ['Grammar', 'Giới từ'], difficulty: 'MEDIUM' },
  { part: 5, text: '___ the storm, flights were delayed for hours.', options: [fmt('A', 'Because'), fmt('B', 'Although'), fmt('C', 'Despite'), fmt('D', 'Unless')], correct: 'C', explanation: '"Despite + cụm danh từ" = mặc dù.', tags: ['Grammar', 'Liên từ'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The price is high ___ the quality is excellent.', options: [fmt('A', 'so'), fmt('B', 'but'), fmt('C', 'or'), fmt('D', 'for')], correct: 'B', explanation: 'Hai vế tương phản: nối bằng "but".', tags: ['Grammar', 'Liên từ'], difficulty: 'EASY' },
  { part: 5, text: 'She enjoys ___ with international clients.', options: [fmt('A', 'work'), fmt('B', 'to work'), fmt('C', 'working'), fmt('D', 'worked')], correct: 'C', explanation: 'Sau "enjoy" dùng danh động từ: working.', tags: ['Grammar', 'Danh động từ'], difficulty: 'EASY' },
  { part: 5, text: 'They agreed ___ the deadline by two weeks.', options: [fmt('A', 'extend'), fmt('B', 'to extend'), fmt('C', 'extending'), fmt('D', 'extended')], correct: 'B', explanation: 'Sau "agree" dùng to-V: to extend.', tags: ['Grammar', 'Danh động từ'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The committee will announce ___ decision tomorrow.', options: [fmt('A', 'its'), fmt('B', 'their'), fmt('C', 'them'), fmt('D', 'it')], correct: 'A', explanation: '"committee" số ít → tính từ sở hữu "its".', tags: ['Grammar', 'Đại từ'], difficulty: 'MEDIUM' },
];

/* Đề 5: Đọc hiểu tổng hợp — Part 5/6/7. */
const TEST5_SOLO: QDef[] = [
  { part: 5, text: 'Sales of electric cars ___ sharply last year.', options: [fmt('A', 'rose'), fmt('B', 'raised'), fmt('C', 'risen'), fmt('D', 'rise')], correct: 'A', explanation: 'Nội động từ quá khứ: rose (rise–rose–risen).', tags: ['Vocabulary'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The report must be submitted ___ noon tomorrow.', options: [fmt('A', 'until'), fmt('B', 'during'), fmt('C', 'by'), fmt('D', 'within')], correct: 'C', explanation: '"by noon" = hạn chót trước buổi trưa.', tags: ['Grammar'], difficulty: 'EASY' },
  { part: 5, text: 'Our office is ___ on the 15th floor of the tower.', options: [fmt('A', 'location'), fmt('B', 'locating'), fmt('C', 'locate'), fmt('D', 'located')], correct: 'D', explanation: 'Bị động "is located on" = tọa lạc tại.', tags: ['Vocabulary'], difficulty: 'MEDIUM' },
  { part: 5, text: '___ you need help, press the assistance button.', options: [fmt('A', 'Should'), fmt('B', 'Had'), fmt('C', 'Were'), fmt('D', 'Will')], correct: 'A', explanation: 'Đảo ngữ điều kiện loại 1: Should + S + V.', tags: ['Grammar', 'Câu điều kiện'], difficulty: 'HARD' },
  { part: 5, text: 'The new policy takes ___ next Monday.', options: [fmt('A', 'affect'), fmt('B', 'effect'), fmt('C', 'effective'), fmt('D', 'effectively')], correct: 'B', explanation: '"take effect" = có hiệu lực (cụm cố định).', tags: ['Vocabulary'], difficulty: 'MEDIUM' },
  { part: 5, text: 'Customers ___ complain receive a full refund.', options: [fmt('A', 'who'), fmt('B', 'which'), fmt('C', 'whose'), fmt('D', 'whom')], correct: 'A', explanation: 'Chỉ người làm chủ ngữ: who.', tags: ['Grammar', 'Mệnh đề quan hệ'], difficulty: 'EASY' },
  { part: 5, text: 'The train leaves ___ platform 4 every hour.', options: [fmt('A', 'of'), fmt('B', 'with'), fmt('C', 'from'), fmt('D', 'by')], correct: 'C', explanation: '"leave from" = khởi hành từ.', tags: ['Grammar', 'Giới từ'], difficulty: 'EASY' },
  { part: 5, text: 'The delay was ___ heavy traffic on the highway.', options: [fmt('A', 'because'), fmt('B', 'due to'), fmt('C', 'although'), fmt('D', 'unless')], correct: 'B', explanation: '"due to + N" = do, bởi vì.', tags: ['Grammar', 'Liên từ'], difficulty: 'MEDIUM' },
];

const TEST5_GROUPS: GroupDef[] = [
  {
    part: 6, title: 'Thông báo tuyển dụng',
    passage: 'We are hiring a full-time marketing assistant (1) ---- our Hanoi office. Candidates should have at least two years of experience and be fluent (2) ---- English. Please send your CV and a cover letter (3) ---- recruit@brightco.com. Shortlisted applicants will be contacted (4) ---- phone within one week.',
    questions: [
      { part: 6, text: '(1)', options: [fmt('A', 'for'), fmt('B', 'at'), fmt('C', 'in'), fmt('D', 'to')], correct: 'A', explanation: '"hiring ... for our office" = tuyển cho văn phòng.', tags: ['Grammar', 'Giới từ'], difficulty: 'EASY' },
      { part: 6, text: '(2)', options: [fmt('A', 'to'), fmt('B', 'in'), fmt('C', 'on'), fmt('D', 'with')], correct: 'B', explanation: '"fluent in English" là cụm cố định.', tags: ['Vocabulary'], difficulty: 'MEDIUM' },
      { part: 6, text: '(3)', options: [fmt('A', 'with'), fmt('B', 'for'), fmt('C', 'to'), fmt('D', 'at')], correct: 'C', explanation: '"send ... to" = gửi tới địa chỉ.', tags: ['Grammar'], difficulty: 'EASY' },
      { part: 6, text: '(4)', options: [fmt('A', 'with'), fmt('B', 'by'), fmt('C', 'from'), fmt('D', 'through')], correct: 'B', explanation: '"contacted by phone" = liên lạc qua điện thoại.', tags: ['Vocabulary'], difficulty: 'MEDIUM' },
    ],
  },
  {
    part: 7, title: 'Email xác nhận đơn hàng',
    passage: 'Dear Mr. Nam,\n\nThank you for your order #A1024 placed on March 3. Your items (a laptop stand and a wireless mouse) have been shipped and should arrive March 6–8. You can track the package with the link below. If anything is missing, reply to this email within 7 days for a free replacement.',
    questions: [
      { part: 7, text: 'What is the purpose of the email?', options: [fmt('A', 'To confirm a shipment'), fmt('B', 'To request payment'), fmt('C', 'To cancel an order'), fmt('D', 'To offer a discount')], correct: 'A', explanation: 'Email xác nhận đơn hàng đã được gửi đi.', tags: ['Detail'], difficulty: 'EASY' },
      { part: 7, text: 'When should the items arrive?', options: [fmt('A', 'On March 3'), fmt('B', 'March 6–8'), fmt('C', 'Within 7 days'), fmt('D', 'Next month')], correct: 'B', explanation: '"should arrive March 6–8".', tags: ['Detail'], difficulty: 'EASY' },
      { part: 7, text: 'What should the customer do if an item is missing?', options: [fmt('A', 'Call the store'), fmt('B', 'Reply to the email within 7 days'), fmt('C', 'Place a new order'), fmt('D', 'Visit the office')], correct: 'B', explanation: '"reply to this email within 7 days for a free replacement".', tags: ['Detail'], difficulty: 'MEDIUM' },
    ],
  },
  {
    part: 7, title: 'Thông báo đi thực tế',
    passage: 'MEMO\nTo: Sales team\nFrom: Ms. Brown\nDate: April 10\n\nThis Friday’s client visit is moved to the factory in Binh Duong (not our office). Buses leave at 7:30 a.m. sharp from the main gate. Bring safety helmets — the site provides the rest. Lunch is included.',
    questions: [
      { part: 7, text: 'Where will Friday’s visit take place?', options: [fmt('A', 'At the main office'), fmt('B', 'At the factory in Binh Duong'), fmt('C', 'At the main gate'), fmt('D', 'At a restaurant')], correct: 'B', explanation: 'Chuyến thăm chuyển sang nhà máy ở Bình Dương.', tags: ['Detail'], difficulty: 'EASY' },
      { part: 7, text: 'What time do the buses leave?', options: [fmt('A', '7:30 a.m.'), fmt('B', '7:00 a.m.'), fmt('C', '8:00 a.m.'), fmt('D', 'At noon')], correct: 'A', explanation: '"Buses leave at 7:30 a.m. sharp".', tags: ['Detail'], difficulty: 'EASY' },
      { part: 7, text: 'What must employees bring?', options: [fmt('A', 'Safety helmets'), fmt('B', 'Lunch'), fmt('C', 'Uniforms'), fmt('D', 'ID cards')], correct: 'A', explanation: '"Bring safety helmets — the site provides the rest."', tags: ['Detail'], difficulty: 'MEDIUM' },
    ],
  },
];

/* Đề 6: Luyện nghe Part 2/3/4 (kèm transcript để đối chiếu). */
const TEST6_SOLO: QDef[] = [
  { part: 2, text: 'When does the store close on Sundays?', options: [fmt('A', 'At 9 p.m.'), fmt('B', 'On Main Street.'), fmt('C', 'Once a week.')], correct: 'A', explanation: 'Hỏi "when" → đáp án chỉ thời gian.', tags: ['Detail'], difficulty: 'EASY' },
  { part: 2, text: 'Who approved the budget?', options: [fmt('A', 'In April.'), fmt('B', 'Mr. Park did.'), fmt('C', 'A big budget.')], correct: 'B', explanation: 'Hỏi "who" → đáp án chỉ người.', tags: ['Detail'], difficulty: 'EASY' },
  { part: 2, text: 'Why is the flight delayed?', options: [fmt('A', 'At gate 5.'), fmt('B', 'Because of fog.'), fmt('C', 'A window seat.')], correct: 'B', explanation: 'Hỏi "why" → đáp án chỉ lý do.', tags: ['Detail'], difficulty: 'MEDIUM' },
  { part: 2, text: 'How often is the report published?', options: [fmt('A', 'Every quarter.'), fmt('B', 'Quite detailed.'), fmt('C', 'By email.')], correct: 'A', explanation: 'Hỏi "how often" → đáp án chỉ tần suất.', tags: ['Detail'], difficulty: 'MEDIUM' },
  { part: 2, text: 'Did you book the tickets?', options: [fmt('A', 'At the station.'), fmt('B', 'Yes, two seats.'), fmt('C', 'A long trip.')], correct: 'B', explanation: 'Câu hỏi Yes/No → đáp án Yes/No.', tags: ['Detail'], difficulty: 'EASY' },
  { part: 2, text: 'Where’s the nearest ATM?', options: [fmt('A', 'At noon.'), fmt('B', 'Some cash.'), fmt('C', 'Across the street.')], correct: 'C', explanation: 'Hỏi "where" → đáp án chỉ nơi chốn.', tags: ['Detail'], difficulty: 'EASY' },
  { part: 2, text: 'The printer isn’t working, is it?', options: [fmt('A', 'Yes, new paper.'), fmt('B', 'On the desk.'), fmt('C', 'No, use the one upstairs.')], correct: 'C', explanation: 'Câu hỏi đuôi phủ định → "No" + giải pháp.', tags: ['Detail'], difficulty: 'MEDIUM' },
  { part: 2, text: 'Would you prefer morning or afternoon?', options: [fmt('A', 'At 10 a.m.'), fmt('B', 'Morning suits me.'), fmt('C', 'Yes, I prefer tea.')], correct: 'B', explanation: 'Câu hỏi lựa chọn → đáp án nêu lựa chọn.', tags: ['Detail'], difficulty: 'MEDIUM' },
];

const TEST6_GROUPS: GroupDef[] = [
  {
    part: 3, title: 'Hủy đặt phòng',
    passage: 'M: Hello, I’d like to cancel my reservation for this Friday.\nW: May I have your name and booking number?\nM: David Kim, booking B-447. Something urgent came up.\nW: Done. A full refund will go to your card within five days.',
    transcript: [
      { startTime: 0.5, endTime: 3.5, text: 'Hello, I’d like to cancel my reservation for this Friday.' },
      { startTime: 3.7, endTime: 8.0, text: 'May I have your name and booking number? David Kim, booking B-447. Something urgent came up.' },
      { startTime: 8.2, endTime: 11.0, text: 'Done. A full refund will go to your card within five days.' },
    ],
    questions: [
      { part: 3, text: 'What does the man want to do?', options: [fmt('A', 'Cancel a reservation'), fmt('B', 'Change the date'), fmt('C', 'Book a room'), fmt('D', 'Pay a bill')], correct: 'A', explanation: 'Anh ấy muốn hủy đặt phòng thứ Sáu này.', tags: ['Detail'], difficulty: 'EASY' },
      { part: 3, text: 'What is his booking number?', options: [fmt('A', 'B-744'), fmt('B', 'B-447'), fmt('C', 'D-447'), fmt('D', 'B-477')], correct: 'B', explanation: '"booking B-447" — nghe kỹ số dễ nhầm.', tags: ['Detail'], difficulty: 'MEDIUM' },
      { part: 3, text: 'What will happen next?', options: [fmt('A', 'A fee must be paid'), fmt('B', 'A new booking is made'), fmt('C', 'A full refund within five days'), fmt('D', 'A manager will call')], correct: 'C', explanation: 'Hoàn tiền đầy đủ vào thẻ trong 5 ngày.', tags: ['Detail'], difficulty: 'MEDIUM' },
    ],
  },
  {
    part: 3, title: 'Phỏng vấn xin việc',
    passage: 'W: Thanks for coming. Why do you want this sales position?\nM: I enjoy working with people, and your company is growing fast.\nW: Great. Can you start on the first of next month?\nM: Yes, that works for me.',
    transcript: [
      { startTime: 0.5, endTime: 3.5, text: 'Thanks for coming. Why do you want this sales position?' },
      { startTime: 3.7, endTime: 7.0, text: 'I enjoy working with people, and your company is growing fast.' },
      { startTime: 7.2, endTime: 11.0, text: 'Great. Can you start on the first of next month? Yes, that works for me.' },
    ],
    questions: [
      { part: 3, text: 'Where does the conversation take place?', options: [fmt('A', 'At a job interview'), fmt('B', 'At a sales meeting'), fmt('C', 'At a training session'), fmt('D', 'At a party')], correct: 'A', explanation: 'Hỏi lý do ứng tuyển + ngày bắt đầu → phỏng vấn xin việc.', tags: ['Inference'], difficulty: 'EASY' },
      { part: 3, text: 'Why does the man want the job?', options: [fmt('A', 'For a high salary'), fmt('B', 'He likes working with people'), fmt('C', 'It is near his home'), fmt('D', 'His friend works there')], correct: 'B', explanation: '"I enjoy working with people".', tags: ['Detail'], difficulty: 'MEDIUM' },
      { part: 3, text: 'When can he start?', options: [fmt('A', 'Today'), fmt('B', 'Next week'), fmt('C', 'On the first of next month'), fmt('D', 'Next year')], correct: 'C', explanation: '"start on the first of next month".', tags: ['Detail'], difficulty: 'EASY' },
    ],
  },
  {
    part: 4, title: 'Nội quy thư viện',
    passage: 'Attention library users: starting next Monday, opening hours extend to 10 p.m. on weekdays. The new study zone on the third floor offers 80 extra seats with power outlets. Please keep food and drinks outside the study zone.',
    transcript: [
      { startTime: 0.5, endTime: 4.5, text: 'Attention library users: starting next Monday, opening hours extend to 10 p.m. on weekdays.' },
      { startTime: 4.7, endTime: 9.0, text: 'The new study zone on the third floor offers 80 extra seats with power outlets.' },
      { startTime: 9.2, endTime: 12.0, text: 'Please keep food and drinks outside the study zone.' },
    ],
    questions: [
      { part: 4, text: 'What is changing next Monday?', options: [fmt('A', 'Longer weekday hours'), fmt('B', 'New entrance fees'), fmt('C', 'Weekend closure'), fmt('D', 'New books')], correct: 'A', explanation: 'Giờ mở cửa các ngày trong tuần kéo dài đến 10 giờ tối.', tags: ['Detail'], difficulty: 'EASY' },
      { part: 4, text: 'What is on the third floor?', options: [fmt('A', 'A café'), fmt('B', 'A study zone with 80 seats'), fmt('C', 'A help desk'), fmt('D', 'Printing machines')], correct: 'B', explanation: 'Khu tự học mới 80 chỗ ngồi có ổ cắm điện.', tags: ['Detail'], difficulty: 'MEDIUM' },
      { part: 4, text: 'What is NOT allowed in the study zone?', options: [fmt('A', 'Laptops'), fmt('B', 'Quiet talking'), fmt('C', 'Food and drinks'), fmt('D', 'Books')], correct: 'C', explanation: '"keep food and drinks outside the study zone".', tags: ['Detail'], difficulty: 'MEDIUM' },
    ],
  },
];

/* Đề 7: Thi thử tổng hợp — phủ 6 Part trong 60 phút. */
const TEST7_SOLO: QDef[] = [
  { part: 2, text: 'Has the package arrived yet?', options: [fmt('A', 'Not yet, maybe tomorrow.'), fmt('B', 'In a box.'), fmt('C', 'A big package.')], correct: 'A', explanation: 'Câu hỏi hiện tại hoàn thành → đáp án về trạng thái.', tags: ['Detail'], difficulty: 'EASY' },
  { part: 2, text: 'Who’s giving the presentation?', options: [fmt('A', 'At 2 p.m.'), fmt('B', 'Ms. Alvarez is.'), fmt('C', 'In the hall.')], correct: 'B', explanation: 'Hỏi "who" → đáp án chỉ người.', tags: ['Detail'], difficulty: 'EASY' },
  { part: 2, text: 'Why did you move offices?', options: [fmt('A', 'On the fifth floor.'), fmt('B', 'Last year.'), fmt('C', 'To be near clients.')], correct: 'C', explanation: 'Hỏi "why" → đáp án chỉ lý do.', tags: ['Detail'], difficulty: 'MEDIUM' },
  { part: 2, text: 'How do I get to the museum?', options: [fmt('A', 'Very old.'), fmt('B', 'Take bus 12.'), fmt('C', 'By myself.')], correct: 'B', explanation: 'Hỏi "how" (cách thức) → đáp án chỉ cách đi.', tags: ['Detail'], difficulty: 'MEDIUM' },
  { part: 2, text: 'You haven’t seen my keys, have you?', options: [fmt('A', 'At home.'), fmt('B', 'Yes, new keys.'), fmt('C', 'They’re on the counter.')], correct: 'C', explanation: 'Câu hỏi đuôi → đáp án nêu vị trí thấy chìa khóa.', tags: ['Detail'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The seminar ___ at 9 a.m. sharp.', options: [fmt('A', 'starts'), fmt('B', 'start'), fmt('C', 'started'), fmt('D', 'starting')], correct: 'A', explanation: 'Lịch trình dùng hiện tại đơn: starts.', tags: ['Grammar', 'Thì hiện tại'], difficulty: 'EASY' },
  { part: 5, text: 'She has worked as an accountant ___ five years.', options: [fmt('A', 'since'), fmt('B', 'for'), fmt('C', 'during'), fmt('D', 'from')], correct: 'B', explanation: 'Hiện tại hoàn thành + khoảng thời gian: for five years.', tags: ['Grammar', 'Giới từ'], difficulty: 'EASY' },
  { part: 5, text: 'The proposal was ___ unanimously by the board.', options: [fmt('A', 'approve'), fmt('B', 'approval'), fmt('C', 'approved'), fmt('D', 'approving')], correct: 'C', explanation: 'Bị động quá khứ: was approved.', tags: ['Grammar', 'Bị động'], difficulty: 'MEDIUM' },
  { part: 5, text: 'This is the ___ popular product this quarter.', options: [fmt('A', 'more'), fmt('B', 'much'), fmt('C', 'many'), fmt('D', 'most')], correct: 'D', explanation: '"the" + so sánh nhất: most popular.', tags: ['Grammar', 'So sánh'], difficulty: 'EASY' },
  { part: 5, text: 'If you heat ice, it ___.', options: [fmt('A', 'melts'), fmt('B', 'melting'), fmt('C', 'melt'), fmt('D', 'melted')], correct: 'A', explanation: 'Chân lý (điều kiện loại 0): hiện tại đơn cả 2 vế.', tags: ['Grammar', 'Câu điều kiện'], difficulty: 'MEDIUM' },
  { part: 5, text: 'The manager asked for a ___ report.', options: [fmt('A', 'detail'), fmt('B', 'detailed'), fmt('C', 'detailing'), fmt('D', 'details')], correct: 'B', explanation: 'Trước danh từ "report" cần tính từ: detailed.', tags: ['Grammar', 'Từ loại'], difficulty: 'MEDIUM' },
  { part: 5, text: 'He succeeded ___ hard work and patience.', options: [fmt('A', 'because'), fmt('B', 'through'), fmt('C', 'during'), fmt('D', 'unless')], correct: 'B', explanation: '"through hard work" = nhờ vào sự chăm chỉ.', tags: ['Vocabulary'], difficulty: 'MEDIUM' },
  { part: 5, text: 'Neither of the solutions ___ perfect.', options: [fmt('A', 'is'), fmt('B', 'are'), fmt('C', 'be'), fmt('D', 'been')], correct: 'A', explanation: '"Neither of" + động từ số ít: is.', tags: ['Grammar'], difficulty: 'HARD' },
];

const TEST7_GROUPS: GroupDef[] = [
  {
    part: 3, title: 'Buổi chiếu phim công ty',
    passage: 'W: The company movie night is this Friday at 7. Shall I book 30 tickets?\nM: Make it 35 — the interns want to join too.\nW: OK. I’ll collect 50,000 dong per person by Wednesday.',
    transcript: [
      { startTime: 0.5, endTime: 4.0, text: 'The company movie night is this Friday at 7. Shall I book 30 tickets?' },
      { startTime: 4.2, endTime: 6.5, text: 'Make it 35 — the interns want to join too.' },
      { startTime: 6.7, endTime: 10.0, text: 'OK. I’ll collect 50,000 dong per person by Wednesday.' },
    ],
    questions: [
      { part: 3, text: 'What are they planning?', options: [fmt('A', 'A company movie night'), fmt('B', 'An intern training'), fmt('C', 'A holiday trip'), fmt('D', 'An office party')], correct: 'A', explanation: 'Buổi chiếu phim của công ty tối thứ Sáu.', tags: ['Detail'], difficulty: 'EASY' },
      { part: 3, text: 'How many tickets in total?', options: [fmt('A', '30'), fmt('B', '35'), fmt('C', '50'), fmt('D', '7')], correct: 'B', explanation: '30 vé + thêm cho thực tập sinh = 35.', tags: ['Detail'], difficulty: 'MEDIUM' },
      { part: 3, text: 'When is the payment deadline?', options: [fmt('A', 'This Friday'), fmt('B', 'Next month'), fmt('C', 'Wednesday'), fmt('D', 'Today')], correct: 'C', explanation: '"collect ... by Wednesday".', tags: ['Detail'], difficulty: 'MEDIUM' },
    ],
  },
  {
    part: 3, title: 'Máy lạnh hỏng',
    passage: 'M: The air conditioner in room 204 stopped working again.\nW: I sent a technician yesterday, but the part hasn’t arrived.\nM: Please call them again — we have guests checking in at 3.',
    transcript: [
      { startTime: 0.5, endTime: 4.0, text: 'The air conditioner in room 204 stopped working again.' },
      { startTime: 4.2, endTime: 8.0, text: 'I sent a technician yesterday, but the part hasn’t arrived.' },
      { startTime: 8.2, endTime: 11.5, text: 'Please call them again — we have guests checking in at 3.' },
    ],
    questions: [
      { part: 3, text: 'What is the problem?', options: [fmt('A', 'The air conditioner in room 204 is broken'), fmt('B', 'The guests are noisy'), fmt('C', 'The room is overbooked'), fmt('D', 'The technician is late')], correct: 'A', explanation: 'Máy lạnh phòng 204 lại hỏng.', tags: ['Detail'], difficulty: 'EASY' },
      { part: 3, text: 'Why isn’t it fixed yet?', options: [fmt('A', 'There is no money'), fmt('B', 'The part hasn’t arrived'), fmt('C', 'No technician came'), fmt('D', 'The room is occupied')], correct: 'B', explanation: 'Linh kiện thay thế chưa về.', tags: ['Detail'], difficulty: 'MEDIUM' },
      { part: 3, text: 'What does the man ask the woman to do?', options: [fmt('A', 'Ask for a refund'), fmt('B', 'Buy a new unit'), fmt('C', 'Call the technician again'), fmt('D', 'Move the guests')], correct: 'C', explanation: '"Please call them again".', tags: ['Detail'], difficulty: 'MEDIUM' },
    ],
  },
  {
    part: 4, title: 'Thông báo ga tàu',
    passage: 'Passengers for the 8:15 express to Hue, please note the platform change from 3 to 5. The train is delayed about 15 minutes due to track work. We apologize and thank you for your patience.',
    transcript: [
      { startTime: 0.5, endTime: 4.5, text: 'Passengers for the 8:15 express to Hue, please note the platform change from 3 to 5.' },
      { startTime: 4.7, endTime: 8.5, text: 'The train is delayed about 15 minutes due to track work.' },
      { startTime: 8.7, endTime: 11.0, text: 'We apologize and thank you for your patience.' },
    ],
    questions: [
      { part: 4, text: 'Which train is mentioned?', options: [fmt('A', 'The 8:15 express to Hue'), fmt('B', 'The 8:50 local train'), fmt('C', 'The 5:15 train to Da Nang'), fmt('D', 'A freight train')], correct: 'A', explanation: 'Tàu nhanh 8:15 đi Huế.', tags: ['Detail'], difficulty: 'EASY' },
      { part: 4, text: 'What changed?', options: [fmt('A', 'The departure time'), fmt('B', 'The platform, from 3 to 5'), fmt('C', 'The destination'), fmt('D', 'The train is cancelled')], correct: 'B', explanation: 'Đổi sân ga từ số 3 sang số 5.', tags: ['Detail'], difficulty: 'MEDIUM' },
      { part: 4, text: 'Why is the train delayed?', options: [fmt('A', 'Bad weather'), fmt('B', 'A strike'), fmt('C', 'Track work'), fmt('D', 'An accident')], correct: 'C', explanation: '"delayed ... due to track work".', tags: ['Detail'], difficulty: 'MEDIUM' },
    ],
  },
  {
    part: 6, title: 'Email nghỉ lễ',
    passage: 'Dear team,\n\nOur office will be closed December 24–26 (1) ---- the holidays. Urgent matters should be sent (2) ---- support@brightco.com. We wish you a restful break and thank you for a year of (3) ---- work. The office reopens (4) ---- December 27 at 8 a.m.',
    questions: [
      { part: 6, text: '(1)', options: [fmt('A', 'for'), fmt('B', 'during'), fmt('C', 'from'), fmt('D', 'to')], correct: 'B', explanation: '"during the holidays" = trong kỳ nghỉ.', tags: ['Grammar', 'Giới từ'], difficulty: 'EASY' },
      { part: 6, text: '(2)', options: [fmt('A', 'for'), fmt('B', 'with'), fmt('C', 'to'), fmt('D', 'at')], correct: 'C', explanation: '"sent to" = gửi tới địa chỉ.', tags: ['Grammar'], difficulty: 'EASY' },
      { part: 6, text: '(3)', options: [fmt('A', 'dedicate'), fmt('B', 'dedication'), fmt('C', 'dedicated'), fmt('D', 'dedicating')], correct: 'C', explanation: 'Trước danh từ "work" cần tính từ: dedicated.', tags: ['Grammar', 'Từ loại'], difficulty: 'MEDIUM' },
      { part: 6, text: '(4)', options: [fmt('A', 'in'), fmt('B', 'on'), fmt('C', 'at'), fmt('D', 'for')], correct: 'B', explanation: 'Ngày cụ thể "December 27" dùng "on".', tags: ['Grammar', 'Giới từ'], difficulty: 'EASY' },
    ],
  },
  {
    part: 7, title: 'Đợt giảm giá áo khoác',
    passage: 'SALE: All winter coats 30% off through Sunday at Hanoi Outlet. Members get an extra 5% with code COAT5 at checkout.',
    questions: [
      { part: 7, text: 'How long does the sale last?', options: [fmt('A', 'Through Sunday'), fmt('B', 'One day only'), fmt('C', 'A whole month'), fmt('D', 'Today only')], correct: 'A', explanation: '"30% off through Sunday".', tags: ['Detail'], difficulty: 'EASY' },
      { part: 7, text: 'What do members get?', options: [fmt('A', 'Free shipping'), fmt('B', 'An extra 5% with a code'), fmt('C', 'Double discount'), fmt('D', 'A free gift')], correct: 'B', explanation: '"extra 5% with code COAT5".', tags: ['Detail'], difficulty: 'MEDIUM' },
      { part: 7, text: 'Where is the store?', options: [fmt('A', 'At Hanoi Outlet'), fmt('B', 'Online only'), fmt('C', 'In Da Nang'), fmt('D', 'In Ho Chi Minh City')], correct: 'A', explanation: '"at Hanoi Outlet".', tags: ['Detail'], difficulty: 'EASY' },
    ],
  },
  {
    part: 7, title: 'Xe buýt sân bay',
    passage: 'Weekend shuttle: City Center → Airport every 30 minutes from 5:30 a.m. to 10:30 p.m. Travel time about 40 minutes. Tickets 60,000 dong, buy on board.',
    questions: [
      { part: 7, text: 'How often do the shuttles run?', options: [fmt('A', 'Every 30 minutes'), fmt('B', 'Every hour'), fmt('C', 'Every 15 minutes'), fmt('D', 'Twice a day')], correct: 'A', explanation: '"every 30 minutes".', tags: ['Detail'], difficulty: 'EASY' },
      { part: 7, text: 'How long is the ride?', options: [fmt('A', '30 minutes'), fmt('B', '40 minutes'), fmt('C', '60 minutes'), fmt('D', '90 minutes')], correct: 'B', explanation: '"Travel time about 40 minutes."', tags: ['Detail'], difficulty: 'EASY' },
      { part: 7, text: 'When does the last shuttle leave City Center?', options: [fmt('A', 'At 10:30 p.m.'), fmt('B', 'At 10:00 p.m.'), fmt('C', 'At 11:30 p.m.'), fmt('D', 'At midnight')], correct: 'A', explanation: 'Chuyến cuối trong khung "to 10:30 p.m.".', tags: ['Detail'], difficulty: 'MEDIUM' },
    ],
  },
];

async function createTestWithContent(
  tx: Prisma.TransactionClient,
  { id, data: testData, solo, groups, format = 'CUSTOM' }: TestDef,
  versioned: boolean,
) {
  const renamed = seriesTargets.find(target => target.originalTitle === testData.title)?.title;
  const titles = [testData.title, ...(renamed ? [renamed] : [])];
  const existed = await tx.test.findFirst({
    where: id ? { OR: [{ id }, { title: { in: titles } }] } : { title: { in: titles } }, select: { id: true },
  });
  if (existed) return `Bo qua (da co): ${testData.title}`;
  const test = { id: id ?? randomUUID(), ...testData, format };
  if (versioned) {
    await tx.test.create({ data: { ...test, status: 'PUBLISHED', reviewState: 'PUBLISHED' }, select: { id: true } });
  } else {
    // Prisma's generated defaults reference reviewState even when the caller omits it.
    await tx.$executeRaw`
      INSERT INTO "tests" ("id", "title", "description", "duration", "format", "status", "updatedAt")
      VALUES (${test.id}, ${test.title}, ${test.description}, ${test.duration}, ${format}::"TestFormat", 'PUBLISHED', CURRENT_TIMESTAMP)
    `;
  }
  let order = 0;
  const perPart: Record<number, number> = {};
  let preceding = 0;
  for (const [part, count] of Object.entries(STANDARD_PART_COUNTS)) {
    perPart[Number(part)] = preceding;
    preceding += count;
  }
  const addQuestion = async (q: QDef, groupId: string | null) => {
    const created = await tx.question.create({
      data: {
        groupId, partNumber: q.part, questionText: q.text, options: q.options,
        correctAnswer: q.correct, explanation: q.explanation, difficulty: q.difficulty ?? 'MEDIUM', tags: q.tags,
      },
      select: { id: true },
    });
    order += 1;
    const orderIndex = format === 'STANDARD' ? ++perPart[q.part] : order;
    await tx.testQuestion.create({ data: { testId: test.id, questionId: created.id, orderIndex }, select: { id: true } });
  };
  for (const q of solo) {
    await addQuestion(q, null);
  }
  for (const g of groups) {
    const group = await tx.questionGroup.create({
      data: {
        testId: test.id, title: g.title, partNumber: g.part,
        passageText: g.passage || null, transcript: g.transcript || [], audioUrl: g.audioUrl, imageUrl: g.imageUrl,
      },
      select: { id: true },
    });
    for (const q of g.questions) {
      await addQuestion(q, group.id);
    }
  }
  if (versioned) {
    const snapshot = await readExam(tx, test.id, test);
    await tx.testVersion.create({
      data: { testId: test.id, number: 1, snapshot: snapshot as unknown as Prisma.InputJsonValue }, select: { id: true },
    });
  }
  return `Da them: ${testData.title} (${order} cau)`;
}

async function main() {
  const dbHost = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid').hostname;
  if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(dbHost)) {
    throw new Error('Dữ liệu đề mẫu chỉ được nạp vào PostgreSQL local.');
  }
  const fullMock = loadFullMock().definition;
  const defs: TestDef[] = process.argv.includes('--full-mock') ? [fullMock] : [
    {
      data: { title: 'Luyện ngữ pháp Part 5 — 20 câu', description: '20 câu ngữ pháp Part 5 đúng 12 chủ điểm: thì, bị động, mệnh đề quan hệ, so sánh, từ loại... Mỗi câu đều có giải thích.', duration: 20 },
      solo: TEST4_SOLO, groups: [],
    },
    {
      data: { title: 'Đọc hiểu tổng hợp 30', description: 'Luyện Đọc Part 5/6/7 trong 30 phút: từ vựng, điền đoạn văn, email và thông báo thực tế.', duration: 30 },
      solo: TEST5_SOLO, groups: TEST5_GROUPS,
    },
    {
      data: { title: 'Luyện nghe Part 2/3/4', description: 'Luyện Nghe 25 phút: hỏi-đáp nhanh, hội thoại và thông báo. Mỗi đoạn đều có transcript để đối chiếu.', duration: 25 },
      solo: TEST6_SOLO, groups: TEST6_GROUPS,
    },
    {
      data: { title: 'Thi thử tổng hợp 60', description: 'Đề tổng hợp 60 phút phủ 6 Part Nghe–Đọc: làm 1 lượt là biết trình độ hiện tại.', duration: 60 },
      solo: TEST7_SOLO, groups: TEST7_GROUPS,
    },
    ...workplaceTests,
    fullMock,
  ];
  const messages = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(193059254)`;
    const [schema] = await tx.$queryRaw<{ versioned: boolean }[]>`
      SELECT to_regclass('test_versions') IS NOT NULL AS versioned
    `;
    const results = [];
    for (const definition of defs) results.push(await createTestWithContent(tx, definition, schema.versioned));
    return results;
  }, { timeout: 60_000 });
  for (const message of messages) console.log(message);
  const totalQ = await prisma.question.count();
  const totalT = await prisma.test.count();
  console.log(`Tong kho hien tai: ${totalT} de, ${totalQ} cau hoi.`);
}

main()
  .catch((e) => {
    console.error('Loi khi them de:', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
