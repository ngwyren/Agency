/* The office's rules (MECH): how people walk, idle and celebrate, and which effects play, each with its range and default. */

/* the office's rules (sheet "Quy luật"): how people walk, idle and celebrate, and which effects play. Applied live and kept in
   this browser. key, group, label, min, max, step, default, unit ('' = an on/off switch) */
const MECH_DEFS = [
  ['walk', 'Đi lại', 'Tốc độ đi bộ', 0.4, 3.5, 0.1, 0.9, 'm/s'],
  ['hurry', 'Đi lại', 'Tốc độ khi đi xa hơn 9 m', 0.4, 4, 0.1, 1.2, 'm/s'],
  ['space', 'Đi lại', 'Khoảng cách giữ với người khác', 0.45, 1.2, 0.05, 0.6, 'm'],
  ['avoid', 'Đi lại', 'Né nhau, không chen nhau ở cửa', 0, 1, 1, 1, ''],
  ['wander', 'Lúc rảnh', 'Ra pantry, sofa khi rảnh', 0, 1, 1, 1, ''],
  ['every', 'Lúc rảnh', 'Nghỉ ở bàn bao lâu trước khi tính việc tiếp theo (trung bình bằng 30% số này)', 8, 120, 1, 27, 'giây'],
  ['linger', 'Lúc rảnh', 'Thời gian mỗi việc lúc rảnh (cà phê, nghỉ, đọc tài liệu)', 0.3, 3, 0.1, 1, '×'],
  ['stagger', 'Họp', 'Giãn cách tối thiểu khi lần lượt vào họp', 0, 1, 0.02, 0.16, 'giây'],
  ['bounce', 'Chuyển động', 'Nhún người khi đi', 0, 2, 0.1, 1, '×'],
  ['swing', 'Chuyển động', 'Vung tay chân', 0, 2, 0.1, 1, '×'],
  ['squash', 'Chuyển động', 'Co giãn khi đổi dáng (squash & stretch)', 0, 2, 0.1, 1, '×'],
  ['jump', 'Chuyển động', 'Nhảy khi ăn mừng', 0, 2, 0.1, 1, '×'],
  ['dust', 'Hiệu ứng', 'Bụi nhẹ dưới chân khi đi', 0, 1, 1, 1, ''],
  ['confetti', 'Hiệu ứng', 'Pháo giấy khi xong việc', 0, 1, 1, 1, ''],
  ['emote', 'Hiệu ứng', 'Thẻ tên nảy lên khi đổi trạng thái', 0, 1, 1, 1, ''],
  [
    'feel',
    'Cảm xúc',
    'Bao lâu mới ngáp, ngủ gật, cáu, xoay ghế một lần (0: không bao giờ; càng lớn càng hay xảy ra)',
    0,
    2,
    0.1,
    1,
    '×',
  ],
];
const MECH0 = Object.fromEntries(MECH_DEFS.map(d => [d[0], d[6]]));

export { MECH0, MECH_DEFS };
