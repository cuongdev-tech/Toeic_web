import { context, numeric, question, sentenceCase, type Context, type Scenario } from './series-core';

type Prompt = [string, string[], string];
const grammar: ((c: Context) => Prompt)[] = [
  c => [`${c.name} ___ the ${c.organization} delivery list yesterday.`, ['revised', 'revises', 'will revise', 'revising'], 'Yesterday xác định sự việc trong quá khứ, nên dùng revised.'],
  c => [`Please show ${c.item} before ___ the ${c.organization} building.`, ['entering', 'entered', 'enters', 'entry'], 'Before + V-ing khi hai hành động có cùng chủ ngữ. Entering có tân ngữ trực tiếp.'],
  c => [`The front desk at ${c.organization} must receive the form ___ ${c.time} at the latest.`, ['by', 'during', 'among', 'along'], 'By nêu hạn chót, phù hợp với at the latest.'],
  c => [`Each member of the ${c.organization} team ___ an individual login.`, ['has', 'have', 'having', 'to have'], 'Each member là chủ ngữ số ít.'],
  c => [`${c.organization} asked for a more ___ estimate of the repair cost.`, ['accurate', 'accuracy', 'accurately', 'inaccuracy'], 'Cần một tính từ bổ nghĩa cho estimate.'],
  c => [`${c.name} explained the changes ___ enough for everyone at ${c.organization} to follow.`, ['clearly', 'clear', 'clarity', 'clearness'], 'Clearly là trạng từ bổ nghĩa cho explained.'],
  c => [`The ${c.organization} work order must ___ before a technician is dispatched.`, ['be approved', 'approve', 'be approving', 'have approved'], 'Work order cần được duyệt, dùng thể bị động sau must.'],
  c => [`The ${c.organization} clerk cannot release the parcel ___ the driver shows ${c.item}.`, ['unless', 'despite', 'during', 'therefore'], 'Unless giới thiệu điều kiện ngoại lệ.'],
  c => [`The ${c.organization} team chose a room ___ than the main hall.`, ['less expensive', 'least expensive', 'as expensive', 'the most expensive'], 'Than đi với dạng so sánh hơn.'],
  c => [`${c.organization} has been unable to verify the ___ of the new supplier.`, ['identity', 'identify', 'identified', 'identically'], 'Cụm the identity of cần danh từ identity.'],
  c => [`The visitor ___ reported the error to ${c.organization} will receive a written reply.`, ['who', 'whose', 'whom', 'where'], 'Who làm chủ ngữ của reported.'],
  c => [`${c.organization} will send a notification as soon as the package ___.`, ['ships', 'ship', 'shipping', 'to ship'], 'Mệnh đề thời gian sau as soon as dùng hiện tại đơn khi nói về tương lai.'],
  c => [`${c.name} checked that the two addresses on the ${c.organization} forms were ___.`, ['identical', 'identity', 'identify', 'identically'], 'Were đứng trước tính từ identical.'],
  c => [`The ${c.organization} staff put the samples ___ labeled boxes.`, ['into', 'until', 'despite', 'since'], 'Put something into boxes nghĩa là cho vào trong hộp.'],
  c => [`${c.organization} has ___ updated the safety instructions on its website.`, ['recently', 'recent', 'recency', 'recenter'], 'Cần trạng từ recently bổ nghĩa cho updated.'],
  c => [`If the printer at ${c.organization} runs out of paper, ___ the spare pack in the cupboard.`, ['use', 'uses', 'using', 'used'], 'Mệnh lệnh bắt đầu bằng động từ nguyên mẫu use.'],
  c => [`If a customer contacts ${c.organization}, they will receive a ___ within two working days.`, ['response', 'respond', 'responsive', 'responsively'], 'Mạo từ a cần một danh từ đếm được.'],
  c => [`${c.name} needs to ___ the room number for the ${c.organization} briefing.`, ['confirm', 'confirmation', 'confirmed', 'confirming'], 'Needs to theo sau bởi động từ nguyên mẫu.'],
  c => [`The ${c.organization} lobby is temporarily closed ___ renovations.`, ['because of', 'although', 'even if', 'so that'], 'Because of đi trước cụm danh từ renovations.'],
  c => [`Visitors should remain seated ___ ${c.name} has finished the orientation at ${c.organization}.`, ['until', 'throughout', 'during', 'by means of'], 'Until nối mệnh đề chỉ thời điểm kết thúc yêu cầu ngồi.'],
  c => [`Since opening its branch in April, ${c.organization} ___ more than 500 visitors.`, ['has received', 'receive', 'is receive', 'had receive'], 'Since nêu mốc bắt đầu còn liên quan đến hiện tại. Dùng hiện tại hoàn thành.'],
  c => [`Replacement badges are ___ from ${c.contact} at ${c.organization}.`, ['available', 'availability', 'availably', 'avail'], 'Cần tính từ available sau are.'],
  c => [`The ${c.organization} team will compare the samples ___ deciding which supplier to use.`, ['before', 'despite of', 'because', 'unless of'], 'Before + V-ing chỉ hành động xảy ra trước.'],
  c => [`The ${c.organization} notice, ___ appeared yesterday, contains the new prices.`, ['which', 'who', 'whose', 'where'], 'Which thay cho notice trong mệnh đề quan hệ không xác định.'],
  c => [`All unused labels must be ___ from the ${c.organization} shelves by ${c.day}.`, ['removed', 'removing', 'remove', 'removal'], 'Dùng quá khứ phân từ removed trong thể bị động.'],
  c => [`The ${c.organization} office will ___ the samples on display for another week.`, ['keep', 'stay', 'remain', 'exist'], 'Keep là ngoại động từ nhận tân ngữ the samples.'],
  c => [`Neither the supervisor nor the clerk at ${c.organization} ___ available right now.`, ['is', 'are', 'be', 'being'], 'Chủ ngữ gần nhất the clerk là số ít.'],
  c => [`${c.name} signed the ${c.organization} contract ___ reading every page.`, ['after', 'if', 'because', 'unless'], 'After + V-ing diễn đạt đọc xong rồi ký.'],
  c => [`Visitors at ${c.organization} can use the side entrance ___ the front doors are locked.`, ['whenever', 'however', 'whatever', 'whichever'], 'Whenever nghĩa là bất cứ khi nào.'],
  c => [`The ${c.organization} instructions can be followed without external ___.`, ['assistance', 'assist', 'assisting', 'assistant'], 'External assistance là cụm danh từ chỉ sự hỗ trợ từ bên ngoài.'],
];

export function grammarQuestion(exam: number, index: number) {
  const [prompt, options, answer] = grammar[index](context(exam, 5, index));
  return question(5, prompt, options, answer, 'Grammar');
}

const clozeTopics = [
  ['visitor passes', 'reception staff', 'paper sleeves'],
  ['shipping labels', 'packing team', 'spare boxes'],
  ['workshop folders', 'course assistants', 'notebooks'],
  ['replacement keys', 'maintenance staff', 'name tags'],
  ['order slips', 'warehouse staff', 'clipboards'],
  ['product brochures', 'sales team', 'sample kits'],
];

export function readingCloze(exam: number, index: number): Scenario {
  const c = context(exam, 6, index);
  const [topic, team, material] = clozeTopics[(exam + index) % clozeTopics.length];
  const title = `${c.organization} · ${topic}`;
  const make = (n: number, options: string[], reason: string) => question(6,
    `Choose the best ${n === 3 ? 'sentence' : 'answer'} for [${n}].`, options, reason, 'Text Completion');
  if ((exam + index) % 2 === 0) {
    return {
      title,
      passage: `To: ${sentenceCase(team)}\nSubject: Handling the new ${topic}\n\nThe new ${topic} will be [1] to ${c.place} on ${c.day}. Each package includes several sets of ${material}, [2] should be kept near the counter for easy access. [3] If the package contains incorrect items, please inform ${c.contact} [4] the end of the shift.\n\n${c.name} · ${c.organization}`,
      questions: [
        make(1, ['delivered', 'deliver', 'delivering', 'delivery'], 'Vật được giao tới nơi nên dùng will be delivered.'),
        make(2, ['which', 'who', 'whose', 'where'], `Which thay cho ${material} và làm chủ ngữ của should be kept.`),
        make(3, ['Compare the contents with the list before using them.', 'The building will be painted next month.', 'The cafeteria serves coffee until noon.', 'Registration for the sports event is closed.'], 'Kiểm tra nội dung trước khi dùng dẫn tự nhiên tới hướng dẫn báo sai lệch ở câu sau.'),
        make(4, ['by', 'with', 'among', 'beside'], 'By the end of the shift nêu hạn chót.'),
      ],
    };
  }
  return {
    title,
    passage: `To: ${sentenceCase(team)}\nSubject: Revised distribution process\n\nWe are changing the way ${topic} are issued at ${c.organization}. From ${c.day}, everyone collecting an item should present ${c.item} so staff can [1] the order. The counter will be open at ${c.place}, [2] regular supplies will remain in the storeroom. [3] Please keep unused ${material} on hand in case we need them during the [4] week.\n\n${c.name}`,
    questions: [
      make(1, ['verify', 'verified', 'verification', 'verifies'], 'Sau can dùng động từ nguyên mẫu verify.'),
      make(2, ['but', 'because of', 'unless of', 'during'], 'But nối hai mệnh đề với thông tin đối lập về quầy và nơi cất đồ.'),
      make(3, [`Direct anyone with questions about pickup to ${c.contact}.`, 'The cafeteria changed its opening hours last year.', 'A bicycle rack was removed in April.', 'The city bus runs until midnight.'], 'Hướng dẫn khách hỏi thêm về việc nhận đồ tiếp nối chủ đề phân phát.'),
      make(4, ['following', 'followed', 'follows', 'formerly'], 'The following week có nghĩa là tuần kế tiếp.'),
    ],
  };
}

export function readingSingle(exam: number, index: number): Scenario {
  const c = context(exam, 7, index);
  const topic = ['workshop', 'open house', 'guided tour', 'repair clinic', 'training course', 'supplier visit', 'registration session', 'equipment demo', 'product preview', 'collection event'][index % 10];
  const label = ['NOTICE', 'EMAIL TO PARTICIPANTS', 'STAFF UPDATE', 'CUSTOMER BULLETIN'][index % 4];
  const title = `${c.organization} · ${topic}`;
  if ((exam + index) % 2 === 0) return {
    title,
    passage: `${label} · ${c.organization.toUpperCase()}\n\nThe ${topic} will begin at ${c.time} on ${c.day}. On your arrival, report to ${c.place} before going to the session room. Staff there will check your name and ask to see ${c.item}. We can admit up to ${c.quantity} visitors. Late arrivals must wait until the first break to enter. To cancel a place, send the reference ${c.code} to ${c.contact}.\n\n${c.name}, event office`,
    questions: [
      question(7, `At ${c.organization}, when does the ${topic} begin?`, c.times, `Thông báo nêu giờ bắt đầu là ${c.time}.`),
      question(7, 'Where should visitors report first?', c.places, `Khách đến ${c.place} trước khi vào phòng.`),
      question(7, 'What are visitors asked to show at check-in?', c.items, `Nhân viên yêu cầu trình ${c.item}.`),
      question(7, 'What happens if a visitor arrives late?', ['They wait until the first break.', 'They pay a separate fee.', 'They receive a new reference.', 'They enter through a different door.'], 'Người đến muộn phải đợi đến giờ nghỉ đầu tiên.'),
    ],
  };
  return {
    title,
    passage: `${label} · ${c.organization.toUpperCase()}\n\nWe are moving the upcoming ${topic} to ${c.place} because of ${c.reason}. The new location is accessible from the street and staff will put up signs by the entrance. Your current booking remains valid. The regular admission fee is ${c.fee} dollars, and we will waive it for anyone who has a previously issued complimentary pass. If the location change affects your plans, contact ${c.contact} by ${c.day}.\n\n${c.name}, visitor services`,
    questions: [
      question(7, `Why will the ${c.organization} ${topic} move?`, c.reasons, `Lý do chuyển địa điểm là ${c.reason}.`),
      question(7, 'What does the notice say about existing bookings?', ['They remain valid.', 'They must be printed again.', 'They will be refunded automatically.', 'They can be used only at the previous location.'], 'Your current booking remains valid nghĩa là đặt chỗ vẫn có hiệu lực.'),
      question(7, 'How much is regular admission?', numeric(c.fee, ' dollars'), `Giá vé thông thường là ${c.fee} đô la.`),
      question(7, 'Who should people contact if the move causes a problem?', c.contacts, `Liên hệ ${c.contact} nếu việc chuyển địa điểm ảnh hưởng kế hoạch.`),
    ],
  };
}

const packageOptions = [
  { theme: 'workshop space', basic: 'Studio', plus: 'Hall', facility: 'a portable screen', item: 'paper and pencils', detail: 'near the main staircase' },
  { theme: 'delivery services', basic: 'Standard', plus: 'Priority', facility: 'a signature receipt', item: 'labels and tape', detail: 'inside the service entrance' },
  { theme: 'meeting packages', basic: 'Compact', plus: 'Team', facility: 'a conference microphone', item: 'printed agendas', detail: 'on the ground floor' },
  { theme: 'guided visits', basic: 'Short', plus: 'Extended', facility: 'an audio guide', item: 'water bottles', detail: 'beside the entrance kiosk' },
  { theme: 'equipment collection', basic: 'Counter', plus: 'Depot', facility: 'a wheeled cart', item: 'protective sleeves', detail: 'in a covered area' },
];

export function readingMultiple(exam: number, index: number): Scenario {
  const c = context(exam, 8, index);
  const { theme, basic, plus, facility, item, detail } = packageOptions[(exam + index) % packageOptions.length];
  const title = `${c.organization} · ${theme}`;
  const high = c.quantity + 7;
  const low = c.quantity - 1;
  const first = `DOCUMENT 1 — ${c.organization.toUpperCase()} SERVICE OPTIONS\n${basic}: up to ${low} people, available at ${c.times[1]}, basic fee ${c.fee} dollars.\n${plus}: up to ${high} people, available at ${c.time}, basic fee ${c.fee + 8} dollars.\nEither option can include ${facility} for an additional ${c.fee + 2} dollars when requested in advance.`;
  const second = `DOCUMENT 2 — REQUEST FROM ${c.name.toUpperCase()}\nOur office is arranging ${theme} for ${c.quantity} people on ${c.day}. Please use the option that can take the entire group at once. We also need ${facility}; we will supply our own ${item}. Could you send the final confirmation using reference ${c.code}?`;
  const third = `DOCUMENT 3 — FOLLOW-UP FROM THE SERVICE TEAM\nOrders with a confirmed reference should check in at ${c.place}, ${detail}. Please arrive fifteen minutes early. Contact ${c.contact} if any attendee requires additional assistance.`;
  const longer = (exam + index) % 2 === 0;
  return {
    title,
    passage: [first, second, ...(longer ? [third] : [])].join('\n\n'),
    questions: [
      question(7, `Which ${c.organization} option accommodates the request?`, [plus, basic, 'Either option.', 'Neither option.'], `Nhóm có ${c.quantity} người. ${basic} chỉ nhận ${low}, còn ${plus} có thể nhận ${high}.`, 'Cross Reference'),
      question(7, 'What time is available for the suitable option?', c.times, `Phương án ${plus} được cung cấp vào ${c.time}.`, 'Cross Reference'),
      question(7, 'What is the total fee for the requested option with the extra service?', numeric(2 * c.fee + 10, ' dollars'), `${plus} giá ${c.fee + 8} đô la cộng phí thêm ${c.fee + 2} đô la.`, 'Cross Reference'),
      question(7, 'What will the group provide?', [sentenceCase(item), sentenceCase(facility), 'Payment cards.', 'A check-in desk.'], `${c.name} nói nhóm sẽ tự mang ${item}.`),
      longer
        ? question(7, 'Where should the group check in?', c.places, `Thông báo tiếp theo chỉ điểm nhận khách tại ${c.place}.`)
        : question(7, 'Which reference should be used on the confirmation?', [c.code, 'A06', 'T10', 'K17'], `Yêu cầu xác nhận ghi mã ${c.code}.`),
    ],
  };
}
