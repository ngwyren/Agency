/* Dialogs: the 3D scene sheet (office and character files) and help; dropping .glb files onto the app. */
import { $, h, icon, put, toast } from '../lib/dom.js';
import { Stage } from '../state.js';
import { STAFF, TEAM, YOU } from '../team/team.js';

const wrap = $('#sheet-wrap'),
  sheet = $('#sheet');
let lastFocus = null;
function openSheet(title, ...body) {
  if (wrap.hidden) lastFocus = document.activeElement;
  sheet.setAttribute('aria-modal', 'true');
  const x = h('button', { class: 'ib flat', type: 'button', 'aria-label': 'Đóng', onclick: closeSheet }, icon('x'));
  put(sheet, h('div', { class: 'sheet-head' }, h('h2', { id: 'sheet-title', text: title }), x), ...body);
  wrap.hidden = false;
  x.focus();
}
function closeSheet() {
  wrap.hidden = true;
  sheet.replaceChildren();
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
wrap.addEventListener('pointerdown', e => {
  if (e.target === wrap) closeSheet();
});
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !wrap.hidden) closeSheet();
});
function openScene() {
  const info = Stage.info(),
    ok = Stage.ok && info;
  const officeIn = h('input', { type: 'file', id: 'f-office', accept: '.glb,model/gltf-binary', hidden: true });
  const charIn = h('input', { type: 'file', id: 'f-char', accept: '.glb,model/gltf-binary', hidden: true });
  const who = h(
    'select',
    { id: 'char-who', style: 'height:40px;border:1px solid var(--line-2);border-radius:10px;padding:0 8px;background:#fff' },
    h('option', { value: '*', text: 'Cả team' }),
    ...[...TEAM, YOU].map(t => h('option', { value: t.id, text: t.id === 'You' ? 'Bạn' : t.id })),
  );
  officeIn.addEventListener('change', () => {
    if (officeIn.files[0])
      takeFile(officeIn.files[0], 'office').then(() => {
        if (!wrap.hidden) openScene();
      });
  });
  charIn.addEventListener('change', () => {
    if (charIn.files[0])
      takeFile(charIn.files[0], who.value).then(() => {
        if (!wrap.hidden) openScene();
      });
  });
  const TIER = { 2: 'High', 1: 'Medium', 0: 'Low', '-1': 'Cơ bản (máy chưa chạy được hiệu ứng)' },
    g = ok && info.gfx;
  const LVL = { high: 2, medium: 1, low: 0 };
  const gsel = h(
    'select',
    { id: 'gfx' },
    [
      ['auto', 'Tự động (giữ cho mượt)'],
      ['high', 'High'],
      ['medium', 'Medium'],
      ['low', 'Low'],
    ].map(([v, t]) =>
      h('option', {
        value: v,
        text: t,
        selected: g && (g.mode === v || (g.mode === 'fixed' && LVL[v] === Math.max(0, g.tier))),
      }),
    ),
  );
  gsel.addEventListener('change', () => {
    Stage.setGfx(gsel.value);
    setTimeout(() => {
      if (!wrap.hidden) openScene();
    }, 2500);
  });
  openSheet(
    'Cảnh 3D',
    g
      ? h(
          'div',
          { class: 'row2' },
          h('label', { class: 'pick', for: 'gfx' }, 'Đồ hoạ', gsel),
          h('small', {
            text:
              g.tier == null
                ? 'Đang khởi động…'
                : `Đang chạy: ${TIER[g.tier]}, ${g.res}% độ phân giải, khoảng ${g.fps} khung hình/giây` +
                  (g.hz ? ` (màn hình ${g.hz} Hz)` : '') +
                  `. Bộ xử lý mất khoảng ${g.cpu} ms cho mỗi khung hình` +
                  (g.backend ? `, vẽ bằng ${g.backend}.` : '.') +
                  (g.held
                    ? ` Có thứ khác đang giữ ở ${g.held} khung hình/giây (trình duyệt tiết kiệm pin, hoặc bộ xử lý): hạ đồ hoạ không nhanh hơn, nên mình giữ nguyên chất lượng.`
                    : ''),
          }),
        )
      : null,
    h('p', {
      text: ok
        ? `Đang dùng: ${info.name}${info.custom ? '' : ' (bản dựng tạm, sẽ thay bằng file 3D của bạn)'}. ${info.meshes} khối, khoảng ${info.tris.toLocaleString('vi-VN')} tam giác.`
        : Stage.reason || 'Máy này chưa hiển thị được 3D.',
    }),
    ok && info.stream
      ? h('p', {
          text: `Nội thất tải theo mức chi tiết: ${info.stream.models} model, ${info.stream.copies} món, mỗi model giữ nguyên lưới gốc. Mức đang vẽ luôn lệch bản gốc dưới nửa điểm ảnh; phóng to thì bản gốc đầy đủ tự tải về (${info.stream.fullLoaded} model đã có). Đang vẽ khoảng ${info.stream.drawnTris.toLocaleString('vi-VN')} tam giác, ${info.stream.gpuMB} MB bộ nhớ đồ hoạ${info.stream.loading ? ', còn ' + info.stream.loading + ' file đang tải' : ''}.`,
        })
      : null,
    ok && info.custom
      ? h(
          'div',
          { class: 'stack' },
          h('h3', { text: 'Điểm neo tìm thấy' }),
          info.found.length
            ? h(
                'div',
                { class: 'tags' },
                info.found.map(n => h('span', { text: n })),
              )
            : h('p', { text: 'Không có. Nhân vật được xếp tạm giữa phòng.' }),
          info.missing.length ? h('h3', { text: 'Còn thiếu' }) : null,
          info.missing.length
            ? h(
                'div',
                { class: 'tags miss' },
                info.missing.map(n => h('span', { text: n })),
              )
            : null,
        )
      : null,
    ok
      ? h(
          'div',
          { class: 'dz' },
          h('b', { text: 'Thả file .glb vào bất kỳ đâu trong app, hoặc chọn file' }),
          h(
            'div',
            { class: 'row2' },
            h('button', { class: 'btn pri sm', type: 'button', text: 'Chọn file văn phòng', onclick: () => officeIn.click() }),
            info.custom
              ? h('button', {
                  class: 'btn sm',
                  type: 'button',
                  text: 'Dùng lại văn phòng mặc định',
                  onclick: () => {
                    Stage.useDefault();
                    toast('Đã dùng lại văn phòng mặc định.');
                    openScene();
                  },
                })
              : null,
          ),
          h(
            'div',
            { class: 'row2' },
            h('label', { class: 'pick', for: 'char-who' }, 'Nhân vật cho', who),
            h('button', { class: 'btn sm', type: 'button', text: 'Chọn file nhân vật', onclick: () => charIn.click() }),
            info.chars.length
              ? h('button', {
                  class: 'btn sm',
                  type: 'button',
                  text: 'Bỏ nhân vật đã thả',
                  onclick: () => {
                    Stage.resetCharacters();
                    openScene();
                  },
                })
              : null,
          ),
          h('small', {
            text: 'File chỉ mở trên máy này và mất khi đóng app. Muốn giữ lâu dài, hãy gửi file cho Claude để đưa vào app.',
          }),
          officeIn,
          charIn,
        )
      : null,
    h('h3', { text: 'Đặt tên trong file 3D để app hiểu' }),
    h(
      'div',
      { class: 'tbl' },
      h(
        'table',
        null,
        h(
          'tbody',
          null,
          [
            [
              'SEAT_Michael, SEAT_Tommy, SEAT_CJ, SEAT_Niko, SEAT_Franklin, SEAT_Jason, SEAT_Trevor, SEAT_You',
              'Chỗ ngồi làm việc. Empty đặt trên ghế; trục +Y của empty trong Blender là hướng người ngồi nhìn.',
            ],
            ['MEET_Michael, MEET_Tommy… (hoặc MEET_1, MEET_2…)', 'Ghế phòng họp. Thiếu thì team đứng quanh phòng họp.'],
            ['STAND_Report', 'Chỗ Michael đứng khi mang báo cáo tới bàn duyệt.'],
            ['DESK_<tên>, SCREEN_<tên>', 'Bàn bấm vào để chọn người; màn hình sáng màu khi người đó làm việc.'],
            [
              'POI_<tên>, ZONE_<tên>',
              'Chỗ nhân viên đi dạo lúc rảnh (pantry, sofa); nhãn khu vực (ZONE_Meeting, ZONE_Director, ZONE_Approval…).',
            ],
            [
              'Nhân vật',
              'File .glb có xương và hoạt ảnh tên Idle, Walk, Sit, Typing, Talk, Wave. Đặt tên file Tommy.glb… để tự gán, staff.glb cho cả team.',
            ],
            [
              'Cách xuất',
              'Blender: File › Export › glTF 2.0, định dạng glTF Binary (.glb), +Y Up, không nén Draco (nén meshopt bằng glTF-Transform thì được). Đơn vị mét, sàn ở cao độ 0.',
            ],
          ].map(([a, b]) => h('tr', null, h('td', null, h('code', { text: a })), h('td', { text: b }))),
        ),
      ),
    ),
    ok
      ? h(
          'div',
          { class: 'row2' },
          h('button', {
            class: 'btn sm',
            type: 'button',
            text: info.shadows ? 'Tắt bóng đổ (nhẹ máy hơn)' : 'Bật bóng đổ',
            onclick: () => {
              Stage.setShadows(!info.shadows);
              openScene();
            },
          }),
        )
      : null,
  );
}
function openHelp() {
  const rows = [
    ['Kéo chuột phải (hoặc Shift + kéo chuột trái)', 'Di chuyển văn phòng'],
    ['Kéo chuột trái (hoặc nhấn giữ chuột giữa + kéo)', 'Xoay góc nhìn'],
    ['Lăn chuột giữa', 'Phóng to, thu nhỏ'],
    ['Bấm đúp chuột phải', 'Về góc nhìn ban đầu'],
    ['Touchpad: chụm hai ngón ra, vào', 'Phóng to, thu nhỏ'],
    ['Touchpad: vuốt hai ngón', 'Xoay góc nhìn'],
    ['Touchpad: Shift + vuốt hai ngón, hoặc bấm hai ngón rồi kéo', 'Di chuyển văn phòng'],
    ['Touchpad: nhấn giữ rồi kéo, hoặc kéo ba ngón', 'Xoay góc nhìn'],
    ['W A S D hoặc phím mũi tên', 'Di chuyển'],
    ['Q và E', 'Xoay 45 độ'],
    ['Bấm vào một người', 'Xem họ đang làm gì, giao việc riêng'],
    ['Bấm đúp vào một người hoặc F', 'Bay tới và đi theo người đó'],
    ['Home hoặc R', 'Về góc nhìn ban đầu'],
    ['H', 'Ẩn hoặc hiện các thẻ'],
    ['Esc', 'Bỏ chọn'],
  ];
  openSheet(
    'Cách điều khiển',
    h(
      'div',
      { class: 'kbd' },
      rows.flatMap(([a, b]) => [h('b', { text: a }), h('span', { text: b })]),
    ),
    h('p', {
      text: 'Kéo ba ngón trên MacBook cần bật một lần trong macOS: Cài đặt hệ thống → Trợ năng → Điều khiển con trỏ → Tùy chọn bàn di chuột → Kiểu kéo: Kéo bằng ba ngón. Chưa bật thì nhấn giữ bàn di chuột rồi kéo, hoặc giữ Shift và vuốt hai ngón.',
    }),
    h('p', { text: 'Trên điện thoại: một ngón để kéo, hai ngón để phóng to và xoay.' }),
  );
}
async function takeFile(file, target) {
  if (!Stage.ok) {
    toast(Stage.reason || 'Máy này chưa hiển thị được 3D.');
    return;
  }
  if (/\.gltf$/i.test(file.name)) {
    toast('File .gltf cần kèm file .bin và ảnh. Hãy xuất dạng .glb (một file).', 5000);
    return;
  }
  if (!/\.glb$/i.test(file.name)) {
    toast('Chỉ nhận file .glb (glTF Binary).');
    return;
  }
  if (file.size > 300 * 1024 * 1024) {
    toast('File lớn hơn 300 MB, hãy giảm bớt texture rồi xuất lại.', 5000);
    return;
  }
  const base = file.name
    .replace(/\.glb$/i, '')
    .toLowerCase()
    .trim();
  let who = target;
  if (!who)
    who =
      ['Michael', ...STAFF].find(id => id.toLowerCase() === base) ||
      (/^(you|ban|user)$/.test(base)
        ? 'You'
        : /^(staff|team|character|characters|nhan.?vat|nhan.?vien|people)$/.test(base)
          ? '*'
          : 'office');
  toast(`Đang mở ${file.name}…`, 20000);
  try {
    const buf = await file.arrayBuffer();
    if (who === 'office') {
      const info = await Stage.loadOffice(buf, file.name);
      toast(
        info.missing.length
          ? `Đã mở ${file.name}. Còn thiếu ${info.missing.length} điểm neo, xem trong Cảnh 3D.`
          : `Đã mở ${file.name}. Team đã vào chỗ.`,
        5000,
      );
    } else {
      const r = await Stage.loadCharacter(buf, file.name, who);
      toast(
        `Đã dùng ${file.name} cho ${who === '*' ? 'cả team' : who === 'You' ? 'bạn' : who}${r.clips.length ? `, ${r.clips.length} hoạt ảnh` : ', file chưa có hoạt ảnh'}.`,
        5000,
      );
    }
  } catch (e) {
    toast(String((e && e.message) || e), 7000);
  }
}
let dragDepth = 0;
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', e => {
  if (!hasFiles(e)) return;
  dragDepth++;
  $('#drop').hidden = false;
  e.preventDefault();
});
window.addEventListener('dragover', e => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('dragleave', e => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('#drop').hidden = true;
});
window.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('#drop').hidden = true;
  const f = e.dataTransfer.files[0];
  if (f) takeFile(f, null);
});

export { openHelp, openScene };
