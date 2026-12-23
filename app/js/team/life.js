/* Office life, as data: the needs every person has, what the places in the office do for them, and what each person's
   screen shows. Read by stage/life.js (who does what next), stage/places.js (the smart objects) and stage/screens.js.

   The model is the one games use for lifelike people (The Sims' needs; Unreal's Smart Objects and StateTree):
   - needs run from 0 to 1 and drift with what the person is doing (work tires and stresses, a coffee restores energy);
   - places advertise what they give (a sofa: less stress; the coffee machine: energy), with a number of slots;
   - when free, a person scores every option by how much it would help their needs now and picks among the best two.
   Nothing here is about the business: no product, price or customer appears on a screen unless the team is writing it. */

// name, label in the info card, the value a fresh person starts near
const NEEDS = [
  ['energy', 'Năng lượng', 0.85],
  ['stress', 'Căng thẳng', 0.15],
  ['social', 'Giao tiếp', 0.7],
];

// how needs drift, per second, by what the person is doing (the office runs on a compressed day: a few minutes of work
// tire someone the way an afternoon would)
const DRIFT = {
  work: { energy: -0.0045, stress: 0.0055, social: -0.0015 }, // writing a step, planning, reviewing
  meet: { energy: -0.0015, stress: 0.001, social: 0.02 },
  desk: { energy: -0.0012, stress: -0.0008, social: -0.0012 }, // at the desk with nothing assigned
  walk: { energy: -0.001, stress: -0.001, social: 0 },
};
// one-off changes when the work itself changes
const JOLT = {
  error: { stress: 0.15 }, // a step failed
  done: { stress: -0.06 }, // handed in: a small relief
  wait: { stress: 0.02 }, // waiting on someone else
};

/* What a person can do when free. where: the kind of place (see PLACE_KINDS) or 'desk' / 'colleague'.
   gives: the change to each need over the whole activity. secs: how long it lasts (a range). barks: said on the way. */
const ACTIVITIES = {
  coffee: {
    label: 'Pha cà phê',
    where: 'coffee',
    secs: [9, 15],
    gives: { energy: 0.45, stress: -0.08, social: 0.05 },
    barks: ['Đi pha ly cà phê đã', 'Nạp chút năng lượng', 'Ai uống cà phê không?'],
  },
  rest: {
    label: 'Nghỉ ngơi cho bớt căng',
    where: 'rest',
    secs: [16, 26],
    gives: { stress: -0.5, energy: 0.12 },
    barks: ['Phù, căng quá, nghỉ chút đã', 'Ngồi thở một lát cho đầu óc thoáng', 'Nghỉ năm phút rồi làm tiếp'],
  },
  pantry: {
    label: 'Ăn nhẹ ở pantry',
    where: 'pantry',
    secs: [12, 20],
    gives: { energy: 0.3, stress: -0.15, social: 0.15 },
    barks: ['Xuống pantry ăn chút gì', 'Đói rồi, đi kiếm đồ ăn nhẹ'],
  },
  browse: {
    label: 'Đọc sách, nhìn ra cửa sổ',
    where: 'browse',
    secs: [10, 18],
    gives: { stress: -0.2, energy: 0.05 },
    barks: ['Đổi gió chút', 'Đọc vài trang cho thư giãn'],
  },
  chat: {
    label: 'Bàn bạc với đồng nghiệp',
    where: 'colleague',
    secs: [10, 16],
    gives: { social: 0.45, stress: -0.1 },
    barks: [],
  },
  research: {
    label: 'Đọc tài liệu, nghiên cứu',
    where: 'desk',
    secs: [14, 28],
    gives: { energy: -0.04, social: -0.02 },
    barks: [],
  },
  stay: {
    label: 'Ở bàn làm việc',
    where: 'desk',
    secs: [8, 16],
    gives: {},
    barks: [],
  },
};

/* How much an option is worth now, from the person's needs (0..1 each). The Sims' trick: what a need is worth grows
   faster than the need, so the most pressing need wins clearly. */
const SCORE = {
  coffee: n => 1.1 * (1 - n.energy) ** 2 + 0.03,
  rest: n => 1.4 * n.stress ** 2 + 0.02,
  pantry: n => 0.6 * (1 - n.energy) ** 2 + 0.3 * (1 - n.social) ** 2 + 0.02,
  browse: n => 0.4 * n.stress ** 2 + 0.05,
  chat: n => 0.9 * (1 - n.social) ** 2 + 0.04,
  research: n => 0.2 + 0.12 * n.energy,
  stay: () => 0.18,
};

/* Places that are break spots (smart objects): a POI or a spare seat is matched by its name and by the zone it is in.
   slots: how many people it takes at once (each POI or seat is one spot already; a coffee corner has two). */
const PLACE_KINDS = [
  { kind: 'coffee', poi: /coffee|espresso|water|cooler|tea/i },
  { kind: 'browse', poi: /shelf|book|window|plant|art/i },
  { kind: 'pantry', poi: /table|snack|fridge|kitchen/i, seat: /dchair|dining|stool|bar/i, zones: ['pantry'] },
  { kind: 'rest', poi: /lounge|sofa|relax/i, seat: /sofa|couch|lounge|accent|armchair|esra|cavett|bench/i, zones: ['lounge'] },
];
// spare seats in these zones are someone's place of work, not a break spot
const NOT_FOR_BREAKS = ['meet', 'staff', 'dir', 'you'];

/* A few words two colleagues trade when one walks over to the other's desk ({t}: a kind of work the host does, from
   SCREENS: never a figure or a name of a customer), small talk at the coffee machine or the pantry, and what each says in a
   quick team huddle. */
const CHAT = {
  open: ['Rảnh chút không, cho mình hỏi cái này', 'Đang làm gì đấy?', 'Xem giúp mình cái này với'],
  topic: ['Mình hỏi chút về {t} nhé', 'Bên bạn có gì mới về {t} không?', 'Cùng xem lại phần {t} chút nhé'],
  reply: ['Ừ, để mình gửi qua cho', 'Gần xong rồi, chiều nhé', 'Được, mình xem ngay', 'Ok, cùng chốt luôn'],
  close: ['Cảm ơn nha!', 'Vậy nhé, làm tiếp thôi', 'Ok, mình về bàn đây'],
  small: ['Hôm nay nhiều việc ghê', 'Uống gì không, mình pha luôn', 'Làm xong phần này là nhẹ người', 'Nghỉ chút cho tỉnh'],
  smallReply: ['Chuẩn luôn', 'Ừ, nghỉ chút rồi làm tiếp', 'Cho mình một ly với', 'Haha, cố lên'],
  huddleOpen: ['Cả team họp nhanh 2 phút nhé', 'Cập nhật nhanh tiến độ nào'],
  huddleSay: ['Mình đang làm phần {t}', 'Bên mình vẫn đang xem {t}', 'Phần {t} đang đi đúng hướng'],
  huddleAsk: ['Bên bạn phần {t} vướng gì không?', 'Cho mình hỏi về {t} một chút', 'Phần {t} khi nào mình dùng được?'],
  huddleReply: ['Ổn rồi, để mình gửi qua cho', 'Còn một chỗ, họp xong mình xem với bạn', 'Được, mình làm phần đó trước cho bạn'],
  huddleClose: ['Ok, cảm ơn cả team', 'Vậy nhé, về làm tiếp thôi'],
};
/* How each person types (stage/reach.js), so no two look alike at the keys. spread: each hand's distance from the keys'
   middle, as a share of their width; rate: keys a second for each hand; lift: how high a finger rises (m); hunch: how much
   further they lean in than their reach needs (radians); head: how far the head bows to the keys (radians); way:
   alt     both hands in turn, steady (a touch typist)
   burst   quick runs, with pauses to think between them
   peck    hunting for each key with one finger, then striking it; hands: 1 keeps the other hand resting beside the keys
   heavy   every key struck hard: the hands rise high and drop fast
   mouse   the right hand goes to the mouse a good part of the time, the left types on */
const TYPING = {
  Michael: { spread: 0.3, rate: 1.3, lift: 0.024, hunch: 0, head: 0.14, way: 'peck', hands: 2 },
  Tommy: { spread: 0.42, rate: 2.1, lift: 0.012, hunch: 0, head: 0.05, way: 'alt' },
  CJ: { spread: 0.36, rate: 3, lift: 0.016, hunch: 0, head: 0.06, way: 'burst' },
  Niko: { spread: 0.46, rate: 2.7, lift: 0.009, hunch: 0, head: 0, way: 'alt' },
  Franklin: { spread: 0.34, rate: 1.1, lift: 0.026, hunch: 0, head: 0.18, way: 'peck', hands: 1 },
  Jason: { spread: 0.4, rate: 1.6, lift: 0.032, hunch: 0, head: 0.05, way: 'heavy' },
  Trevor: { spread: 0.42, rate: 2.2, lift: 0.013, hunch: 0, head: 0.03, way: 'mouse' },
  You: { spread: 0.42, rate: 2, lift: 0.014, hunch: 0, head: 0.05, way: 'alt' },
};
/* How each person walks (stage/gltf-characters.js), laid over the one walk clip they share, so you can tell them apart
   across the office. As cartoon Minions move: the round body rocks onto the foot it stands on (the waddle) and bobs
   with each step, some with a spring in it. pace: a share of the usual speed (the feet keep up); bounce: how high the
   body bobs each step (m); double: a share of a second bob in each step (springy); sway: how far it rocks onto the
   standing foot (radians); lean: forward (+) or back (−) (radians); twist: how far the body turns with each step
   (radians). A mood changes it for a while: tired drags, happy bounces, angry stomps (stage/gltf-characters.js). */
const WALKS = {
  Michael: { pace: 0.94, bounce: 0.008, double: 0, sway: 0.05, lean: -0.04, twist: 0.06 }, // unhurried, chest out
  Tommy: { pace: 1, bounce: 0.012, double: 0, sway: 0.07, lean: 0.03, twist: 0.04 }, // steady, eyes ahead
  CJ: { pace: 1.08, bounce: 0.02, double: 0.6, sway: 0.1, lean: 0.06, twist: 0.08 }, // eager, bouncing along
  Niko: { pace: 1.04, bounce: 0.016, double: 0.35, sway: 0.06, lean: 0.02, twist: 0.03 }, // light on the feet
  Franklin: { pace: 0.9, bounce: 0.006, double: 0, sway: 0.13, lean: -0.02, twist: 0.02 }, // a slow, heavy waddle
  Jason: { pace: 0.97, bounce: 0.01, double: 0, sway: 0.04, lean: 0.09, twist: 0.02 }, // leaning into it, on a job
  Trevor: { pace: 0.98, bounce: 0.013, double: 0.15, sway: 0.08, lean: 0, twist: 0.06 }, // easy-going, a little swagger
  You: { pace: 1, bounce: 0.012, double: 0, sway: 0.07, lean: 0.02, twist: 0.04 },
};
// said with a feeling that shows (stage/feelings.js): a temper lost, a sigh
const FEEL_LINES = {
  angry: ['Grrr!', 'Sao lại thế này!', 'Hừm!', 'Lại lỗi nữa à!'],
  sigh: ['Haizz…', 'Phù…', 'Mệt ghê…'],
};

/* Each person's computer: the app their work lives in, the tabs or documents it shows when they research or browse, and
   the column heads of their sheets. Only names of kinds of work, never data. */
const SCREENS = {
  Michael: { app: 'doc', title: 'Kế hoạch & rà soát', topics: ['Kế hoạch tuần của team', 'Báo cáo cho bạn', 'Lịch họp'] },
  Tommy: {
    app: 'browser',
    title: 'Nghiên cứu thị trường',
    topics: ['Xu hướng K-beauty theo thị trường', 'Quy định nhập khẩu mỹ phẩm', 'Đối thủ cùng phân khúc', 'Kênh phân phối'],
  },
  CJ: {
    app: 'sheet',
    title: 'Danh sách khách tiềm năng',
    topics: ['Nhà phân phối theo thị trường', 'Hội chợ làm đẹp', 'Chấm điểm lead'],
    cols: ['Công ty', 'Thị trường', 'Kênh', 'Điểm'],
  },
  Niko: { app: 'mail', title: 'Hộp thư', topics: ['Hộp thư đến', 'Bản nháp chào hàng', 'Follow-up'] },
  Franklin: {
    app: 'sheet',
    title: 'Báo giá',
    topics: ['Bảng giá theo MOQ', 'Incoterms', 'Phương án đàm phán'],
    cols: ['SKU', 'MOQ', 'Incoterm', 'Ghi chú'],
  },
  Jason: { app: 'doc', title: 'Chứng từ & logistics', topics: ['Checklist chứng từ xuất khẩu', 'Lịch gửi mẫu', 'Hồ sơ công bố'] },
  Trevor: {
    app: 'crm',
    title: 'CRM khách hàng',
    topics: ['Pipeline', 'Lịch follow-up', 'Báo cáo định kỳ'],
    stages: ['Lead', 'Mẫu', 'Báo giá', 'Đàm phán', 'PO'],
  },
  You: { app: 'inbox', title: 'Bàn duyệt', topics: ['Việc chờ duyệt'] },
};

export { ACTIVITIES, CHAT, DRIFT, FEEL_LINES, JOLT, NEEDS, TYPING, NOT_FOR_BREAKS, PLACE_KINDS, SCORE, SCREENS, WALKS };
