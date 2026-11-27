import type { QDef, TestDef } from './add-tests';

function question(part: 5 | 6 | 7, text: string, choices: [string, string, string, string],
  correct: 'A' | 'B' | 'C' | 'D', explanation: string, tags: string[], difficulty: QDef['difficulty'] = 'MEDIUM'): QDef {
  return { part, text, options: choices.map((choice, index) => `${'ABCD'[index]}. ${choice}`), correct, explanation, tags, difficulty };
}

export const workplaceTests: TestDef[] = [
  {
    id: 'toeic-workplace-part5',
    data: { title: 'Part 5 | Ngữ pháp công sở', description: '8 câu về lịch họp, báo cáo và dịch vụ khách hàng. Có giải thích tiếng Việt.', duration: 8 },
    solo: [
      question(5, 'By the time the courier arrived, Maya ___ the shipping labels.', ['prints', 'had printed', 'will print', 'is printing'], 'B',
        'Việc in đã xong trước khi người giao hàng đến trong quá khứ, nên dùng had printed.', ['Grammar', 'Thì quá khứ'], 'EASY'),
      question(5, 'Please submit your travel receipts ___ five business days of your return.', ['within', 'along', 'among', 'beside'], 'A',
        'Within five business days nghĩa là trong vòng năm ngày làm việc.', ['Grammar', 'Giới từ'], 'EASY'),
      question(5, 'The cafeteria will remain ___ while the kitchen floor is being replaced.', ['closure', 'closely', 'close', 'closed'], 'D',
        'Remain closed nghĩa là vẫn đóng cửa. Closed là tính từ chỉ trạng thái.', ['Grammar', 'Từ loại']),
      question(5, 'The reception desk has a list of employees ___ need access to the training room.', ['whose', 'whom', 'who', 'which'], 'C',
        'Who thay cho employees và làm chủ ngữ của động từ need.', ['Grammar', 'Mệnh đề quan hệ']),
      question(5, 'Neither of the payment terminals ___ working when the store opened.', ['was', 'would', 'have been', 'are'], 'A',
        'Neither of the payment terminals được dùng với động từ số ít trong câu này. When the store opened xác định thời điểm quá khứ.', ['Grammar', 'Hòa hợp chủ vị']),
      question(5, 'As soon as the artwork ___, the supplier can begin printing the posters.', ['approve', 'is approved', 'has approving', 'will approve'], 'B',
        'Artwork là đối tượng được duyệt. Mệnh đề thời gian sau as soon as dùng hiện tại đơn, ở đây là thể bị động.', ['Grammar', 'Bị động']),
      question(5, 'The hotel will ___ the booking fee if you cancel by noon on Monday.', ['notify', 'extend', 'assign', 'refund'], 'D',
        'Refund the booking fee nghĩa là hoàn lại phí đặt chỗ.', ['Vocabulary', 'Travel'], 'EASY'),
      question(5, '___ the new scanner is faster, it still requires documents to be fed one page at a time.', ['Unless', 'Because of', 'Although', 'In addition to'], 'C',
        'Although nối hai mệnh đề có ý nhượng bộ. Máy nhanh hơn nhưng vẫn phải đưa từng trang vào.', ['Grammar', 'Liên từ']),
    ], groups: [],
  },
  {
    id: 'toeic-workplace-part6',
    data: { title: 'Part 6 | Điền từ trong email công việc', description: '8 câu điền từ và chèn câu trong hai email về vận hành văn phòng.', duration: 10 },
    solo: [],
    groups: [
      {
        part: 6, title: 'Chuyển phòng đào tạo',
        passage: 'To: Workshop participants\nSubject: Thursday’s workshop\n\nThe spreadsheet workshop has been (1) ___ to Room 410 because the projector in Room 215 needs repair. The session will begin at 10 a.m., as (2) ___. Please bring a laptop with the sample spreadsheet already downloaded. (3) ___ If you need to borrow a laptop, email the training team by Wednesday so we can set one (4) ___ for you.',
        questions: [
          question(6, 'Choose the best answer for blank (1).', ['expanded', 'delivered', 'moved', 'repeated'], 'C',
            'Moved to Room 410 diễn đạt việc chuyển buổi học sang một phòng khác.', ['Vocabulary', 'Email']),
          question(6, 'Choose the best answer for blank (2).', ['planning', 'planned', 'plan', 'planner'], 'B',
            'As planned nghĩa là theo kế hoạch. Câu trước đã thay đổi địa điểm nhưng giờ bắt đầu vẫn giữ nguyên.', ['Grammar', 'Email']),
          question(6, 'Which sentence best fits blank (3)?', ['We will use the file for the first exercise.', 'The projector was purchased in May.', 'Most workshops are held in Room 215.', 'Please cancel your registration online.'], 'A',
            'The file chỉ bảng tính vừa nhắc đến. Câu giải thích vì sao cần tải bảng tính trước buổi học.', ['Sentence Insertion', 'Email'], 'HARD'),
          question(6, 'Choose the best answer for blank (4).', ['off', 'up to', 'back from', 'aside'], 'D',
            'Set one aside for you nghĩa là dành riêng một chiếc cho bạn.', ['Vocabulary', 'Email']),
        ],
      },
      {
        part: 6, title: 'Thử nghiệm dịch vụ nhận hàng',
        passage: 'To: Branch managers\nSubject: Parcel pickup trial\n\nStarting next Monday, customers at our North Branch will be able to collect prepaid orders from a separate counter. We are testing this service to see whether it can (5) ___ waiting times. (6) ___ Your staff should record the time each customer arrives and the time each order is handed over. Please send the completed log to Operations (7) ___ Friday afternoon. If the trial is successful, we may (8) ___ the service to the other branches.',
        questions: [
          question(6, 'Choose the best answer for blank (5).', ['reduce', 'replace', 'request', 'remove from'], 'A',
            'Reduce waiting times nghĩa là giảm thời gian chờ.', ['Vocabulary', 'Operations'], 'EASY'),
          question(6, 'Which sentence best fits blank (6)?', ['The North Branch opened in 2019.', 'Customers may pay for orders by credit card.', 'To measure the effect, we need accurate records.', 'The current counter will be painted green.'], 'C',
            'Câu nối mục tiêu giảm thời gian chờ với yêu cầu ghi lại thời điểm khách đến và nhận đơn.', ['Sentence Insertion', 'Operations'], 'HARD'),
          question(6, 'Choose the best answer for blank (7).', ['during of', 'since', 'across', 'by'], 'D',
            'By Friday afternoon đặt hạn gửi bảng theo dõi chậm nhất vào chiều thứ Sáu.', ['Grammar', 'Giới từ'], 'EASY'),
          question(6, 'Choose the best answer for blank (8).', ['compare', 'extend', 'remind', 'invest'], 'B',
            'Extend the service to the other branches nghĩa là mở rộng dịch vụ sang các chi nhánh khác.', ['Vocabulary', 'Operations']),
        ],
      },
    ],
  },
  {
    id: 'toeic-workplace-part7',
    data: { title: 'Part 7 | Đọc đối chiếu tài liệu', description: '9 câu đọc hiểu từ email, xác nhận đơn hàng, lịch xe và thông báo sự kiện.', duration: 15 },
    solo: [],
    groups: [
      {
        part: 7, title: 'Đơn in thẻ chương trình',
        passage: 'NORTHLINE PRINTING — ORDER CONFIRMATION\nOrder 1826: 200 program cards on matte paper.\nAn online proof will be available on March 12. Standard delivery is March 18 for orders approved by noon on March 13. Same-day pickup on March 17 is available for an additional $20.\n\nEMAIL · March 12\nFrom: Isla Chen, Westbridge Gallery\nTo: Northline Printing\n\nI approved the proof this morning. We will use the cards at a sponsor preview at 9 a.m. on March 18, so I’d like to collect the order the day before. Please keep the original quantity and paper type. If possible, hold the cards at the front desk under my name.',
        questions: [
          question(7, 'What did Isla do on March 12?', ['Paid an extra fee', 'Approved the proof', 'Collected the cards', 'Changed the paper'], 'B',
            'Email nói rõ Isla đã duyệt bản xem trước vào sáng 12/3.', ['Detail'], 'EASY'),
          question(7, 'What extra fee should Isla expect for her requested pickup?', ['$0', '$10', '$20', '$40'], 'C',
            'Email yêu cầu nhận ngày 17/3. Xác nhận đơn hàng ghi phí nhận vào ngày đó là 20 đô la.', ['Detail', 'Cross Reference']),
          question(7, 'Why does Isla request pickup?', ['She needs the cards before a morning event.', 'She wants to check a different paper type.', 'The gallery cannot receive deliveries.', 'The printer has revised the invoice.'], 'A',
            'Chương trình xem trước bắt đầu lúc 9 giờ sáng ngày giao hàng dự kiến, nên cô ấy muốn nhận thẻ từ hôm trước.', ['Inference', 'Purpose']),
        ],
      },
      {
        part: 7, title: 'Lịch xe đến trung tâm đào tạo',
        passage: 'WEEKDAY TRAINING CENTER SHUTTLE\nDeparture from Central Station | Arrival at Training Center\n7:40 a.m. | 8:05 a.m.\n8:10 a.m. | 8:35 a.m.\n8:45 a.m. | 9:10 a.m.\nReturn trips leave the Training Center at 4:10 p.m. and 4:50 p.m. Riders must show a staff badge or an event registration email.\n\nMESSAGE TO WORKSHOP ATTENDEES\nCheck-in closes at 8:50 a.m. The workshop ends at 4:30 p.m. External participants should have their registration email ready when boarding. Coffee will be available in the lobby from 8 a.m.',
        questions: [
          question(7, 'What is the latest shuttle an attendee can take and still check in on time?', ['7:40 a.m.', '8:10 a.m.', '8:45 a.m.', '9:10 a.m.'], 'B',
            'Xe 8:10 đến lúc 8:35, trước hạn 8:50. Chuyến kế tiếp đến lúc 9:10.', ['Detail', 'Cross Reference']),
          question(7, 'What should external participants show when boarding?', ['A printed workshop schedule', 'A travel receipt', 'A staff badge issued at check-in', 'An event registration email'], 'D',
            'Thông báo yêu cầu người tham dự bên ngoài chuẩn bị email xác nhận đăng ký.', ['Detail'], 'EASY'),
          question(7, 'Which return trip can an attendee use after the workshop ends?', ['4:50 p.m.', '4:10 p.m.', '4:30 p.m.', '8:45 p.m.'], 'A',
            'Hội thảo kết thúc lúc 4:30 chiều. Chuyến 4:10 đã đi, còn chuyến 4:50.', ['Detail', 'Cross Reference']),
        ],
      },
      {
        part: 7, title: 'Đổi địa điểm hội chợ sửa chữa',
        passage: 'HARBOR REPAIR FAIR — SATURDAY, MAY 9\nBring one small household item for a free assessment. Assessment appointments run from 10 a.m. to 1 p.m. A 20-minute demonstration on replacing damaged plugs starts at 11:30 a.m. Walk-ins may watch the demonstration, but assessments require an online reservation.\n\nUPDATE · MAY 7\nThe fair will take place in the library’s community room because the original hall has a water leak. Existing reservations are still valid. Enter through the library’s side door on Oak Street. Volunteers can accept spare tools and unopened repair supplies at the entrance.',
        questions: [
          question(7, 'What has changed since the original announcement?', ['The date', 'The appointment hours', 'The repair topic', 'The location'], 'D',
            'Cập nhật ngày 7/5 chuyển sự kiện sang phòng sinh hoạt của thư viện.', ['Detail'], 'EASY'),
          question(7, 'What can someone attend without making a reservation?', ['A personal repair assessment', 'A demonstration about damaged plugs', 'A class about plumbing', 'A tool-distribution session'], 'B',
            'Walk-ins may watch the demonstration. Chỉ phần kiểm tra đồ dùng cần đăng ký trước.', ['Detail']),
          question(7, 'What may visitors leave with the volunteers?', ['Used batteries', 'Broken plugs', 'Unopened repair supplies', 'Library keys'], 'C',
            'Thông báo cập nhật nói tình nguyện viên nhận dụng cụ dư và vật tư sửa chữa còn nguyên bao bì.', ['Detail'], 'EASY'),
        ],
      },
    ],
  },
];
