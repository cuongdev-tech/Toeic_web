import { question } from './series-core';
import type { QDef } from '../add-tests';

export const practiceMediaRoot = '/exam-media/practice-extra';
type Voice = 'david' | 'zira' | 'mark';
type Bundle = { file: string; title: string; lines: string[]; voice: Voice; imageUrl?: string; questions: QDef[] };

const photos: { index: number; details: string[]; other: string[] }[] = [
  { index: 1, details: ['A worker is moving supplies with a pallet jack.', 'Some goods are stacked on a pallet.', 'A worker is standing beside stacked supplies.'],
    other: ['A customer is trying on a coat.', 'People are climbing into a boat.', 'Someone is washing a window.', 'An empty cart is parked at a bus stop.', 'A lamp is hanging over a dining table.'] },
  { index: 4, details: ['A group is posing for a photograph on a lawn.', 'Several people are wearing yellow shirts.', 'Some people are kneeling in the front row.'],
    other: ['Everyone is sitting on a train.', 'A shelf is being stocked with dishes.', 'A driver is parking a truck.', 'People are holding umbrellas at a station.', 'A customer is paying at a counter.'] },
  { index: 9, details: ['A woman is setting a cardboard box on a table.', 'A cardboard box is being handled by a worker.', 'Some shelves are visible near the worker.'],
    other: ['A man is mopping the floor.', 'A box is being loaded onto a boat.', 'A woman is pulling a suitcase across a street.', 'Someone is hanging a picture on a wall.', 'A ladder is leaning against a window.'] },
  { index: 10, details: ['A worker is using a roller to paint a wall.', 'A worker is kneeling beside a wall.', 'A paint tray has been set on the floor.'],
    other: ['A person is sorting files into drawers.', 'A worker is changing a tire.', 'Two workers are moving a desk.', 'A person is washing a window.', 'A gardener is trimming a hedge.'] },
];

type Talk = [title: string, script: string, questions: [prompt: string, options: string[], explanation: string][]];
const talks: Talk[] = [
  ['Museum entrance', 'Good morning, museum visitors. The main entrance is temporarily closed while a new display case is being installed. Please use the door on Pine Street. Once inside, show your ticket at the information desk. If you have a timed reservation before eleven, staff will allow you to enter up to fifteen minutes late today.', [
    ['Why is the main entrance closed?', ['A display case is being installed.', 'An elevator is out of service.', 'The ticket office has moved.', 'A room is being painted.'], 'Lối chính đóng để lắp tủ trưng bày.'],
    ['Where should visitors enter?', ['On Pine Street.', 'By the loading bay.', 'Through the gift shop.', 'Across from the cafeteria.'], 'Khách được hướng dẫn dùng cửa ở Pine Street.'],
    ['What should visitors show at the information desk?', ['A ticket.', 'A membership application.', 'A parking slip.', 'A museum map.'], 'Khách trình vé tại quầy thông tin.'],
  ]],
  ['Collection voicemail', 'Hello, this is Noura from Bethel Printing. Your brochure order is ready a day earlier than planned. We are holding the boxes at the loading counter. Please tell staff the order code C seventy-two, and bring a vehicle that can fit three large boxes. If collection before six is difficult, call me and I can arrange a morning pickup tomorrow.', [
    ['Why is the speaker calling?', ['To say an order is ready.', 'To ask for new artwork.', 'To cancel a delivery.', 'To request a deposit.'], 'Nhà in báo tài liệu đã sẵn sàng nhận sớm.'],
    ['Where are the boxes being held?', ['At the loading counter.', 'At the payment office.', 'Beside the main gate.', 'In a parked vehicle.'], 'Các thùng đang để ở quầy bốc hàng.'],
    ['How many boxes must the customer transport?', ['Three.', 'One.', 'Two.', 'Four.'], 'Người nghe cần xe chở được ba thùng lớn.'],
  ]],
  ['Library workshop', 'This is a reminder for Friday’s map-making workshop. The library will supply drawing paper, pencils, and rulers. Please bring a small photograph of your street if you have one. The workshop begins at ten in Room Seven. We expect to finish by noon. Participants who need a quiet workspace afterwards may use the reading room without a reservation.', [
    ['What are participants encouraged to bring?', ['A photograph.', 'Drawing paper.', 'A ruler.', 'A pencil.'], 'Thư viện chuẩn bị dụng cụ. Khách có thể mang ảnh đường phố của mình.'],
    ['What will start at ten?', ['A map-making workshop.', 'A reading group.', 'A photo exhibition.', 'A guided tour.'], 'Buổi làm bản đồ bắt đầu lúc mười giờ.'],
    ['What can participants use afterwards?', ['A reading room.', 'An outdoor stage.', 'A computer lab.', 'A copy service.'], 'Phòng đọc có thể dùng sau buổi học mà không cần đặt trước.'],
  ]],
  ['Sales orientation', 'Welcome to the first morning of orientation at Green Court Supplies. We will start by looking at the order system. At eleven, we will walk to the warehouse to see how packages are prepared. Please leave any large bags in the lockers beside the stairs. After the tour, meet at the café, where the afternoon schedule will be handed out.', [
    ['What will the group do first?', ['Look at the order system.', 'Tour the warehouse.', 'Complete a driving test.', 'Meet at the café.'], 'Hoạt động đầu tiên là xem hệ thống đơn hàng.'],
    ['Where should large bags be left?', ['In lockers beside the stairs.', 'In the café.', 'At the warehouse door.', 'In the parking area.'], 'Tủ cạnh cầu thang là nơi để túi lớn.'],
    ['What will be given out after the tour?', ['An afternoon schedule.', 'A set of receipts.', 'A discount voucher.', 'A locker key.'], 'Lịch buổi chiều sẽ phát tại quán cà phê.'],
  ]],
  ['Ferry announcement', 'Passengers traveling to Birch Island, the sixteen twenty crossing will leave from Pier Three today. The usual pier is occupied by a maintenance boat. Please allow extra time to walk to the new boarding area. Bicycles must be checked in at the small booth beside Pier Three. All tickets remain valid. Refreshments are available on board.', [
    ['Where will passengers board?', ['At Pier Three.', 'At Pier One.', 'At the bus stop.', 'At the maintenance yard.'], 'Chuyến phà sẽ rời bến số ba.'],
    ['Why is the usual pier unavailable?', ['A maintenance boat is there.', 'A fence was damaged.', 'The ticket booth has shut.', 'The water level is too low.'], 'Một tàu bảo trì đang ở bến thường dùng.'],
    ['What must passengers do with bicycles?', ['Check them in beside the pier.', 'Leave them on the island.', 'Buy a new passenger ticket.', 'Remove their wheels.'], 'Xe đạp cần được đăng ký tại quầy nhỏ trước khi lên phà.'],
  ]],
  ['Repair update', 'This is Martin from Linden Heating. Our technician inspected your heater yesterday and found the fan needs replacing. We have the right part in stock, so the technician can return on Wednesday afternoon. The visit is covered by your service plan. Please give us a call by Tuesday evening if someone will not be at home to open the side gate.', [
    ['What needs to be replaced?', ['A fan.', 'A power cable.', 'A heater control panel.', 'A gate lock.'], 'Kỹ thuật viên phát hiện cần thay quạt.'],
    ['When can the technician return?', ['Wednesday afternoon.', 'Tuesday evening.', 'Thursday morning.', 'Friday afternoon.'], 'Lịch dự kiến là chiều thứ Tư.'],
    ['What is said about the charge?', ['The service plan covers it.', 'It must be paid in cash.', 'It will be doubled after Tuesday.', 'It includes a gate replacement.'], 'Gói dịch vụ đã bao gồm chuyến sửa này.'],
  ]],
  ['Market announcement', 'A quick update for vendors at this Sunday’s craft market. The weather looks dry, so the outdoor stalls will be open as planned. Your stall numbers are unchanged, but the loading entrance has moved to Willow Lane. Please finish unloading by eight thirty. Drivers should then move their vehicles to the gravel parking lot behind the hall.', [
    ['Who is the announcement for?', ['Market vendors.', 'Bus passengers.', 'Restaurant customers.', 'Library visitors.'], 'Thông báo mở đầu bằng lời gọi người bán tại chợ thủ công.'],
    ['What has changed?', ['The loading entrance.', 'The stall numbers.', 'The market date.', 'The weather forecast.'], 'Lối vào dỡ hàng chuyển sang Willow Lane.'],
    ['What is the deadline to finish unloading?', ['Eight thirty.', 'Seven thirty.', 'Nine o’clock.', 'Ten o’clock.'], 'Người bán dỡ xong trước 8:30.'],
  ]],
  ['Team briefing', 'Before we open the shop, I have an update about returns. Beginning today, receipts can be read directly from a customer’s phone. If the screen is damaged and the code cannot be scanned, ask for the order number and enter it at the till. Any return over fifty dollars still needs the supervisor’s approval.', [
    ['What change is taking effect today?', ['Staff can scan receipts from phones.', 'Customers must print receipts at home.', 'The shop is raising all prices.', 'The shop has changed its opening hours.'], 'Hóa đơn có thể quét từ màn hình điện thoại.'],
    ['What should staff ask for if a code cannot be scanned?', ['The order number.', 'The customer’s address.', 'A printed catalogue.', 'The supervisor’s phone number.'], 'Nhân viên có thể nhập mã đơn tại quầy.'],
    ['Who approves returns over fifty dollars?', ['The supervisor.', 'A delivery driver.', 'The customer.', 'A bank employee.'], 'Hoàn tiền trên 50 đô cần quản lý duyệt.'],
  ]],
  ['Training message', 'Good afternoon, this is a message for employees attending Tuesday’s safety training. The practical exercise takes place outside, so wear shoes with closed toes. The office will provide gloves and safety glasses. Anyone arriving more than ten minutes late should wait by the reception desk, where a member of staff will bring you to the group during the first break.', [
    ['What are employees asked to wear?', ['Shoes with closed toes.', 'Gloves from home.', 'A blue uniform.', 'An identification lanyard.'], 'Người học cần mang giày kín mũi.'],
    ['Where will the practical exercise take place?', ['Outside.', 'In a laboratory.', 'Beside a reception desk.', 'In a staff kitchen.'], 'Bài thực hành diễn ra ngoài trời.'],
    ['What should late employees do?', ['Wait by reception.', 'Go directly to the group.', 'Phone the next morning.', 'Complete the course from home.'], 'Nhân viên đến muộn cần đợi gần quầy tiếp tân.'],
  ]],
  ['Hotel notice', 'Guests using the business center, please save your work before three this afternoon. Our technician will be installing a software update and the computers will restart. The printer beside the front desk will remain available. If you need to use a computer between three and four, ask reception about the spare laptop, which can be borrowed for up to thirty minutes.', [
    ['Why will the computers restart?', ['They are receiving a software update.', 'The hotel is closing its lobby.', 'An electrical inspection is required.', 'The printer is being replaced.'], 'Kỹ thuật viên cài bản cập nhật.'],
    ['What equipment will remain available?', ['A printer near the front desk.', 'All business center computers.', 'A large display in the lobby.', 'A scanner in every guest room.'], 'Máy in gần lễ tân vẫn dùng được.'],
    ['How long may a guest borrow the spare laptop?', ['Up to thirty minutes.', 'Up to ten minutes.', 'One hour.', 'The rest of the afternoon.'], 'Giới hạn mượn máy là 30 phút.'],
  ]],
];

export const practiceListening: Bundle[] = [
  ...photos.flatMap(({ index, details, other }) => details.map((correct, number) => {
    const q = question(1, 'Which statement best describes the photograph?',
      [correct, other[number], other[(number + 1) % other.length], other[(number + 3) % other.length]],
      `Chi tiết có trong ảnh tương ứng với “${correct}”.`, 'Photographs');
    return { file: `photo-${index}-${number + 1}`, title: `Ảnh luyện Part 1 · ${index}`,
      lines: q.options, voice: (['david', 'zira', 'mark'] as const)[number],
      imageUrl: `${practiceMediaRoot}/photo-${index}.${index >= 9 ? 'png' : 'jpg'}`, questions: [q] };
  })),
  ...talks.map(([title, script, prompts], index) => ({
    file: `talk-${index + 1}`, title, lines: [script, ...prompts.map(([prompt]) => prompt)],
    voice: (['mark', 'zira', 'david'] as const)[index % 3],
    questions: prompts.map(([prompt, options, explanation]) => question(4, prompt, options, explanation, 'Short Talks')),
  })),
];

export const examPhotoReplacements = Array.from({ length: 10 }, (_, index) => [0, 1].map(slot => {
  const exam = index + 2;
  const scene = photos[(index + slot * 2) % photos.length];
  const detail = (index + slot + 1) % scene.details.length;
  const extra = ['An airplane is parked beside a terminal.', 'A stack of plates is on a restaurant counter.',
    'A cyclist is crossing a street.', 'Someone is opening a large umbrella.', 'A cart is being loaded onto a train.'];
  const correct = scene.details[detail];
  const q = question(1, 'Which statement accurately describes the photograph?',
    [correct, scene.other[index % scene.other.length], extra[(index + slot) % extra.length], extra[(index + slot + 2) % extra.length]],
    `Chi tiết có trong ảnh tương ứng với “${correct}”.`, 'Photographs');
  const bundle: Bundle = {
    file: `mock-${String(exam).padStart(2, '0')}-extra-photo-${slot + 1}`, title: `Ảnh đề ${exam} · ${slot + 1}`,
    lines: q.options, voice: slot === 0 ? 'mark' : (index % 2 === 0 ? 'zira' : 'david'),
    imageUrl: `${practiceMediaRoot}/photo-${scene.index}.${scene.index >= 9 ? 'png' : 'jpg'}`, questions: [q],
  };
  return { exam, order: 1 + index % 3 + slot * 3, bundle };
})).flat();

export const practiceCues = [...practiceListening, ...examPhotoReplacements.map(item => item.bundle)]
  .map(({ file, lines, voice }) => ({ file, lines, voice, pause: 0.8 }));
