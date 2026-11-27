import { context, numeric, question, sentenceCase, type Context, type Scenario } from './series-core';

const photoDetails = [
  ['A man is seated behind a desk.', 'There is a framed picture on the wall.', 'Papers are spread on the desk.', 'A man is holding a writing instrument.', 'Flags are positioned behind the desk.'],
  ['Cookies are arranged on baking trays.', 'Several trays are lined with baked goods.', 'Some cookies are on a metal tray.', 'The treats have dark spots on their surfaces.', 'A tray of cookies is in the foreground.'],
  ['A worker is using a welding tool.', 'Sparks are visible beside the worker.', 'A protective shield is covering a worker’s face.', 'A worker is leaning over a metal surface.', 'A worker is wearing protective gloves.'],
  ['A person is climbing a ladder.', 'There is a boat next to a larger vessel.', 'Several people are wearing helmets.', 'A ladder hangs down the side of the vessel.', 'A person is gripping the ladder with both hands.'],
  ['A forklift is carrying a stack of crates.', 'A person is sitting at the controls of a vehicle.', 'The crates are stacked on a pallet.', 'The vehicle has large tires.', 'The crates are stacked higher than the driver’s seat.'],
  ['A man is demonstrating a food preparation technique.', 'Several people are wearing chef hats.', 'There is a metal pot in front of the group.', 'The people are standing in a kitchen.', 'The person on the right is wearing a white coat.'],
];
const falsePhotos = [
  'A player is holding a guitar.', 'Guests are climbing the steps of a bus.', 'A woman is lining up books on a shelf.',
  'A bicycle is leaning against a tree.', 'People are standing on a railway platform.', 'Coats are hanging from a wall rack.',
  'A dog is sleeping on a bench.', 'A waiter is carrying a jug to an outdoor table.', 'A customer is holding an umbrella.',
  'Flowerpots have been set on a windowsill.', 'The people are carrying shopping baskets.', 'A man is pushing a lawn mower.',
  'A worker is cleaning a large window.', 'A couple is walking through a park.', 'There is a suitcase beside a ticket machine.',
  'A person is playing a piano.', 'Someone is balancing a ladder on a roof.', 'Several boats have been hauled onto a beach.',
  'A woman is sorting clothes into boxes.', 'Someone is filling a car with fuel.', 'A man is setting a clock on a shelf.',
];

export function photoQuestion(exam: number, index: number) {
  const pool = photoDetails[index];
  const correct = pool[(exam - 2) % pool.length];
  const offset = ((exam - 2) * 2 + index * 3) % falsePhotos.length;
  return question(1, 'Which statement best describes the photograph?',
    [correct, falsePhotos[offset], falsePhotos[(offset + 7) % falsePhotos.length], falsePhotos[(offset + 14) % falsePhotos.length]],
    `Chi tiết nhìn thấy trong ảnh tương ứng với câu “${correct}”.`, 'Photographs');
}

type Response = [string, string, string, string, string];
const responses: ((c: Context) => Response)[] = [
  c => [`When will ${c.organization} confirm the reservation?`, `By ${c.time}.`, 'In the main office.', 'For two visitors.', 'When hỏi thời điểm xác nhận.'],
  c => [`Who is presenting the ${c.organization} results?`, `${c.name} is.`, 'Around the middle of the month.', 'A shorter presentation.', 'Who hỏi người thực hiện.'],
  c => [`Where can I collect the ${c.organization} visitor packet?`, `At ${c.place}.`, 'It has several pages.', 'Ask again next month.', 'Đáp án nêu nơi nhận tài liệu.'],
  c => [`Why did ${c.organization} close its entrance this morning?`, `Because of ${c.reason}.`, 'Across from the lift.', 'Twice a day.', 'Because of giới thiệu nguyên nhân.'],
  c => [`How many people signed up for the ${c.organization} demonstration?`, `${c.quantity}, including the staff.`, 'On the top floor.', 'For about an hour.', 'Câu hỏi về số lượng người.'],
  c => [`Could you send ${c.name} a copy of the updated floor plan?`, 'I’ll forward it this afternoon.', 'It’s two floors higher.', 'The original was on paper.', 'Đáp án đồng ý gửi bản cập nhật.'],
  c => [`Is the ${c.organization} appointment on ${c.day} or ${c.days[1]}?`, `We moved it to ${c.days[1]}.`, 'There are two signatures.', 'At the north entrance.', 'Đáp án chọn ngày hẹn trong hai lựa chọn.'],
  c => [`The meeting microphone at ${c.organization} isn’t picking up sound.`, 'Try connecting the spare cable.', 'The meeting ended early yesterday.', 'We used a smaller room last month.', 'Kết nối cáp dự phòng phù hợp với vấn đề âm thanh.'],
  c => [`How often does ${c.organization} inspect the rental equipment?`, `Every ${c.day} morning.`, 'It’s in the back room.', 'No longer than ten minutes.', 'Every cho biết tần suất.'],
  c => [`Did ${c.name} reply to the service request yet?`, 'Yes, there’s a new message in your inbox.', 'The service desk is downstairs.', 'There’s a fee for extra copies.', 'Đáp án xác nhận đã có phản hồi.'],
  c => [`Can I bring a guest to the ${c.organization} preview?`, 'Yes, just add their name to your registration.', 'The preview was filmed last year.', 'I came through the side door.', 'Đáp án cho phép và nêu thủ tục.'],
  c => [`Which invoice is missing from the ${c.organization} file?`, `The one marked ${c.code}.`, 'Please file it on Thursday.', 'We paid the full amount.', 'Đáp án nhận diện hóa đơn bằng mã.'],
  c => [`How long will the ${c.organization} tour last?`, `About ${c.quantity + 10} minutes.`, 'At the visitors’ entrance.', 'On the second floor.', 'About kèm số phút cho biết thời lượng.'],
  c => [`Have you seen the labels for ${c.name}’s parcel?`, 'They’re beside the tape dispenser.', 'The parcel went to the wrong branch.', 'We ordered new labels in July.', 'Đáp án cho biết vị trí hiện tại của nhãn.'],
  c => [`Would you rather take the ${c.organization} shuttle or walk?`, 'Let’s take the shuttle this time.', 'I carried an extra bag.', 'It’s larger than the old vehicle.', 'Đáp án chọn phương tiện được đề nghị.'],
  c => [`What does ${c.name} need to show at reception?`, `${sentenceCase(c.item)} will be enough.`, 'Reception closes at noon.', 'The room was repaired yesterday.', 'Đáp án nêu giấy tờ hoặc mã cần trình.'],
  c => [`We’ve run out of folders at the ${c.organization} desk.`, 'There’s an unopened box in the storeroom.', 'I sent the report yesterday.', 'The desk has three drawers.', 'Đáp án chỉ nơi có bìa hồ sơ dự phòng.'],
  c => [`How much is the late pickup fee at ${c.organization}?`, `It’s ${c.fee} dollars.`, 'It ends at five o’clock.', 'We’ve already ordered it.', 'Câu hỏi về mức phí.'],
  c => [`Isn’t ${c.name} leading this afternoon’s orientation?`, 'No, a substitute is taking over.', 'Yes, there are chairs in the corridor.', 'It was printed this morning.', 'Đáp án phủ định và cho biết có người thay.'],
  c => [`Why don’t we move the ${c.organization} meeting online?`, 'Good idea. I’ll set up a video link.', 'The screen is next to the entrance.', 'I watched the recording yesterday.', 'Đáp án đồng ý họp online và chuẩn bị đường dẫn.'],
  c => [`Who should I call about the key for the ${c.organization} storage room?`, `Try ${c.contact}.`, 'Leave it on the shelf afterward.', 'The room is larger than I expected.', 'Đáp án chỉ đầu mối liên hệ.'],
  c => [`What time does the ${c.organization} service desk reopen?`, `At ${c.time}, according to the sign.`, 'Across from the lift.', 'At the rear of the store.', 'Đáp án cho một giờ cụ thể.'],
  c => [`Do we have to reserve a seat for the ${c.organization} briefing?`, 'No, everyone can walk in.', 'We can ask about a lower fare.', 'It’s the chair by the window.', 'Đáp án nói người tham dự có thể đến thẳng.'],
  c => [`Could I get a replacement receipt from ${c.organization}?`, 'Certainly. What’s your order number?', 'It’s a lot heavier than my old one.', 'We close early on Sundays.', 'Đáp án nhận lời và xin mã đơn để tìm hóa đơn.'],
  c => [`Should we wait for ${c.name} or begin without them?`, 'Let’s start; they’ll join us shortly.', 'I made three copies of it.', 'There are several empty lockers.', 'Đáp án chọn bắt đầu trước.'],
];

export function listeningResponse(exam: number, index: number) {
  const c = context(exam, 2, index);
  const [prompt, correct, wrong1, wrong2, reason] = responses[index](c);
  return question(2, prompt, [correct, wrong1, wrong2], `${reason} Câu phù hợp là “${correct}”.`, 'Question-Response');
}

const dialogueSettings = [
  ['equipment rental', 'camera', 'deposit', 'camera cases'],
  ['printing request', 'poster order', 'proof', 'paper samples'],
  ['hotel booking', 'conference reservation', 'confirmation', 'room diagrams'],
  ['building repair', 'maintenance visit', 'service form', 'spare key'],
  ['branch pickup', 'parcel collection', 'tracking notice', 'collection forms'],
  ['venue booking', 'workshop reservation', 'booking confirmation', 'floor plans'],
  ['museum tour', 'guided visit', 'tour ticket', 'visitor leaflets'],
  ['insurance inquiry', 'claim appointment', 'claim number', 'inspection forms'],
  ['registration desk', 'training registration', 'registration email', 'session outlines'],
  ['shuttle service', 'group transfer', 'shuttle pass', 'route maps'],
  ['market stall', 'vendor inspection', 'stall permit', 'stall layout'],
  ['library service', 'equipment demonstration', 'library card', 'instruction cards'],
  ['photography service', 'portrait appointment', 'appointment code', 'sample prints'],
];

export function listeningDialogue(exam: number, index: number): Scenario {
  const c = context(exam, 3, index);
  const [title, event, item, material] = dialogueSettings[index];
  if (index === 9) {
    const [main, other, last] = c.places;
    return {
      title: `${c.organization} · Shuttle stops`,
      passage: `SHUTTLE SERVICE\nExpress · ${main}\nLocal · ${other}\nStaff only · ${last}`,
      lines: [
        `This is ${c.name} calling about the ${c.organization} shuttle. We have a group of ${c.quantity} guests.`,
        `In that case, take the express rather than the local shuttle. The express leaves at ${c.time}.`,
        `All right. Should everyone show a ticket before getting on?`,
        `No. The driver only needs to see one registration email for the group.`,
      ],
      questions: [
        question(3, 'Look at the schedule. Where should the group catch the shuttle?', c.places, `Nhân viên dặn đi Express. Bảng ghi điểm đón là ${main}.`),
        question(3, 'When does the recommended shuttle leave?', c.times, `Chuyến Express khởi hành lúc ${c.time}.`),
        question(3, 'What should the group show the driver?', ['One registration email.', 'A photo of every guest.', 'A separate ticket for each person.', 'A payment receipt.'], 'Tài xế chỉ cần xem một email đăng ký cho cả nhóm.'),
      ],
    };
  }
  const questions = [];
  let lines;
  const variant = (index + exam) % 4;
  if (variant === 0) {
    lines = [
      `Good morning, this is ${c.name} from ${c.organization}. I'm calling about the ${event}.`,
      `I have it here. We've had to change the location because of ${c.reason}. Can your group meet at ${c.place} instead?`,
      `Yes, that works. Should I bring the ${item}, or will your colleague already have a copy?`,
      `Please bring it. I’ll send the updated location as soon as this call ends, and we'll have ${material} ready when you arrive.`,
    ];
    questions.push(
      question(3, 'Why has the location changed?', c.reasons, `Nhân viên nói việc đổi địa điểm là do “${c.reason}”.`),
      question(3, 'Where should the group meet now?', c.places, `Địa điểm thay thế được nêu là ${c.place}.`),
      question(3, 'What does the employee ask the caller to bring?', [`The ${item}.`, 'A payment card.', 'A visitor map.', 'An extra pen.'], `Nhân viên yêu cầu đem theo ${item}.`));
  } else if (variant === 1) {
    lines = [
      `${c.name} here. The ${event} at ${c.organization} is on my calendar, but the appointment time is missing.`,
      `It’s at ${c.time} on ${c.day}. We've already sent the confirmation to your office. Do you want a second copy?`,
      `A copy would help. Could you also include information about parking? We'll be arriving in two cars.`,
      `Certainly. I’ll add the parking map to the message. When you arrive, follow the signs toward ${c.place}.`,
    ];
    questions.push(
      question(3, 'What information was missing from the caller’s calendar?', ['The appointment time.', 'The event title.', 'The organization name.', 'The name of a colleague.'], 'Người gọi nói thiếu giờ hẹn trên lịch.'),
      question(3, 'When is the appointment?', c.times, `Giờ được xác nhận là ${c.time}.`),
      question(3, 'What will be included with the new copy?', ['A parking map.', 'A list of attendees.', 'A price estimate.', 'A feedback form.'], 'Nhân viên sẽ đính kèm sơ đồ chỗ đỗ xe.'));
  } else if (variant === 2) {
    lines = [
      `I'm checking on the ${event} for ${c.organization}. The reference in my notes is ${c.code}.`,
      `I found it. The main request is confirmed. One additional service costs ${c.fee} dollars, and it isn't part of your current booking.`,
      `That's fine. Please leave that service off. Could I still get ${material} before we begin?`,
      `Yes. Ask for ${c.name} at ${c.place}. They’ll have those ready before the group arrives.`,
    ];
    questions.push(
      question(3, 'What reference does the caller give?', [c.code, 'Z12', 'J15', 'M19'], `Mã người gọi nêu là ${c.code}.`),
      question(3, 'How much does the additional service cost?', numeric(c.fee, ' dollars'), `Dịch vụ thêm có giá ${c.fee} đô la.`),
      question(3, 'What does the caller decide about the additional service?', ['To leave it off the booking.', 'To pay for two places.', 'To move it to a different date.', 'To ask for a refund first.'], 'Please leave that service off nghĩa là không thêm dịch vụ đó.'));
  } else {
    lines = [
      `I'm at ${c.organization} getting ready for the ${event}. The sheet here lists ${c.quantity} people.`,
      `That’s right. Two people canceled an hour ago, but they were already removed from the list. Please mark each visitor’s name when they arrive.`,
      `Understood. Where can I get ${material}? I’d like to have them on the table before the first visitor arrives.`,
      `They’re at ${c.place}. Ask ${c.name} for the latest set; the old ones still have the previous address.`,
    ];
    questions.push(
      question(3, 'How many people are currently listed?', numeric(c.quantity), `Danh sách đã cập nhật và có ${c.quantity} người.`),
      question(3, 'What should the first speaker do as visitors arrive?', ['Mark their names.', 'Ask them to pay.', 'Take their photographs.', 'Hand back their receipts.'], 'Người thứ hai dặn đánh dấu tên khách khi họ đến.'),
      question(3, 'Where can the first speaker get the materials?', c.places, `Tài liệu nằm ở ${c.place}.`));
  }
  return { title: `${c.organization} · ${title}`, lines, questions };
}

const talkTopics = ['collection desk', 'community workshop', 'supplier open day', 'shuttle demonstration', 'building orientation',
  'repair clinic', 'sample sale', 'training session', 'recycling drive', 'branch preview'];

export function listeningTalk(exam: number, index: number): Scenario {
  const c = context(exam, 4, index);
  const topic = talkTopics[index];
  if (index === 9) {
    return {
      title: `${c.organization} · Course schedule`,
      passage: `COURSE SCHEDULE\nField notes · ${c.places[1]}\nSample handling · ${c.place}\nData entry · ${c.places[2]}\nReport writing · ${c.places[3]}`,
      lines: [`Good morning, this is ${c.name} from ${c.organization}. If you are booked for the sample handling session, please arrive by ${c.time}. The instructor will demonstrate how to label samples and then let you try the equipment. Bring a pen to fill in the practice labels. The remaining sessions will follow the posted schedule.`],
      questions: [
        question(4, 'Look at the schedule. Where should these listeners go?', c.places, `Bảng xếp Sample handling tại ${c.place}.`),
        question(4, 'By what time should participants arrive?', c.times, `Người nói yêu cầu đến chậm nhất lúc ${c.time}.`),
        question(4, 'What should participants bring?', ['A pen.', 'A set of samples.', 'A laptop.', 'A camera.'], 'Người nghe cần mang bút để viết nhãn thực hành.'),
      ],
    };
  }
  let lines: string[];
  let questions;
  switch ((exam + index) % 4) {
    case 0:
      lines = [`Hello. This is an update for everyone attending the ${topic} at ${c.organization}. Our regular room is unavailable because of ${c.reason}. The event will take place at ${c.place}. It will still start at ${c.time}. Before you leave home, please make sure you have ${c.item}; staff will check it at the entrance. Thank you for your patience.`];
      questions = [
        question(4, 'Why is the regular room unavailable?', c.reasons, `Lý do được nêu là ${c.reason}.`),
        question(4, 'Where will the event take place?', c.places, `Sự kiện chuyển đến ${c.place}.`),
        question(4, 'What should listeners have ready?', c.items, `Nhân viên kiểm tra ${c.item} ở lối vào.`),
      ];
      break;
    case 1:
      lines = [`This is ${c.name} from ${c.organization} with a reminder about the ${topic}. We can take up to ${c.quantity} people. Advance reservations close on ${c.day}; any openings after that will be available in person. There is a small fee of ${c.fee} dollars, payable when you arrive. If your plans change, please contact ${c.contact} so another person can take your place.`];
      questions = [
        question(4, 'What is the maximum number of people?', numeric(c.quantity), `Số người tối đa là ${c.quantity}.`),
        question(4, 'When do advance reservations close?', c.days, `Hạn đặt trước là ${c.day}.`),
        question(4, 'What should people do if they can no longer come?', c.contacts.map(team => `Contact ${team}.`), `Người nghe cần liên hệ ${c.contact} để nhường chỗ.`),
      ];
      break;
    case 2:
      lines = [`A quick reminder from ${c.organization} about today's ${topic}. The first demonstration begins at ${c.time}. Please gather at ${c.place} ten minutes before we start, even if you have already registered. We will supply everything needed for the demonstration. If you decide to stay for the optional practice session, ask ${c.name} for a worksheet at the end.`];
      questions = [
        question(4, 'When does the demonstration start?', c.times, `Thời gian bắt đầu là ${c.time}.`),
        question(4, 'Where should participants gather?', c.places, `Người tham dự tập trung tại ${c.place}.`),
        question(4, 'What is available for the optional session?', ['A worksheet.', 'A free meal.', 'A parking voucher.', 'A membership card.'], 'Người ở lại thực hành có thể xin một phiếu bài tập.'),
      ];
      break;
    default:
      lines = [`Attention to visitors planning to attend the ${topic} at ${c.organization}. The entrance shown on older notices is closed today. Please enter through the open doors by ${c.place}. At the entrance, give staff the reference ${c.code}. Anyone needing help finding the room should ask ${c.contact}, who will be available from ${c.time}.`];
      questions = [
        question(4, 'What has changed?', ['The entrance to use.', 'The name of the organization.', 'The price of the event.', 'The date of the event.'], 'Lối vào trên thông báo cũ đã đóng.'),
        question(4, 'Which reference should visitors give?', [c.code, 'C01', 'D02', 'E03'], `Mã được đọc trong thông báo là ${c.code}.`),
        question(4, 'Who can help visitors find the room?', c.contacts, `Người nói hướng dẫn hỏi ${c.contact}.`),
      ];
  }
  return { title: `${c.organization} · ${topic}`, lines, questions };
}
