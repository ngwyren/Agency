// Fake window.claude for local tests: streamed sampling, in-memory db, user, desktop.
(() => {
  const store = new Map(JSON.parse(sessionStorage.getItem('__mockdb') || '[]'));
  const persist = () => sessionStorage.setItem('__mockdb', JSON.stringify([...store.entries()]));
  const wait = (ms, signal) => new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej({ code: 'cancelled' }); }, { once: true });
  });
  const watching = new Set(); // { path, next }: told what the document holds at once, then again after each write to it
  const docRef = path => ({
    path,
    async get() { const d = store.get(path); return { exists: !!d, id: path.split('/').pop(), data: () => d && JSON.parse(JSON.stringify(d)), metadata: { fromCache: false } }; },
    async set(data) { if (new Blob([JSON.stringify(data)]).size > 256000) throw { code: 'too_large' }; store.set(path, JSON.parse(JSON.stringify(data))); persist(); window.__writes = (window.__writes || 0) + 1; for (const w of watching) if (w.path === path) this.get().then(d => watching.has(w) && w.next(d)); },
    onSnapshot(next) { const w = { path, next }; watching.add(w); this.get().then(d => watching.has(w) && next(d)); return () => watching.delete(w); },
    collection: name => colRef(path + '/' + name),
  });
  const colRef = path => {
    const q = { field: null, dir: 'asc', n: 1e9 };
    const api = {
      doc: id => docRef(path + '/' + id),
      orderBy(f, d) { q.field = f; q.dir = d || 'asc'; return api; },
      limit(n) { q.n = n; return api; },
      async get() {
        const docs = [...store.entries()].filter(([k]) => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')).map(([k, v]) => ({ id: k.split('/').pop(), data: () => JSON.parse(JSON.stringify(v)) }));
        if (q.field) docs.sort((a, b) => (a.data()[q.field] - b.data()[q.field]) * (q.dir === 'desc' ? -1 : 1));
        return { docs: docs.slice(0, q.n), empty: !docs.length, size: Math.min(docs.length, q.n) };
      },
    };
    return api;
  };
  const db = { collection: colRef, doc: docRef };
  const STEP = who => `Hi Daniel,\nĐây là phần việc của ${who}, tóm tắt trong một câu.\n\n## Số liệu chính\n| Mục | Giá trị | Nguồn |\n|---|---|---|\n| Quy mô thị trường | [CẦN XÁC MINH] | KOTRA |\n| Thuế nhập khẩu HS 3304 | 5% [CẦN XÁC MINH] | Hải quan |\n\n## Khuyến nghị\n- Ưu tiên **nhà phân phối** K-beauty có sẵn kênh drugstore\n- Gửi sample sau email thứ hai\n- Chuẩn bị bảng giá FOB Busan [CẦN XÁC MINH]\n\n### Cần xác minh / cần bổ sung\n- Giá FOB theo SKU\n- MOQ từng dòng son\n\n${who}`;
  const REPORT = `## Kết quả\n- Mia đánh giá thị trường UAE: nên đi qua nhà phân phối\n- Olivia soạn chuỗi 4 email chào hàng\n- Peter dựng khung báo giá FOB\n## Cần bạn duyệt\n- 4 email nháp và khung báo giá\n## Cần xác minh\n- Giá FOB, MOQ [CẦN XÁC MINH]\n## Bước tiếp theo\n- Bổ sung bảng giá vào Kho kiến thức`;
  let calls = [];
  async function sample(input, opts = {}) {
    const { signal, onText } = opts;
    calls.push({ kind: 'text', len: input.length, head: input.slice(0, 60) });
    window.__prompts = (window.__prompts || []).concat([input]);
    const review = input.includes('Team vừa nộp các phần việc');
    const who = (/^Bạn là (\w+)/.exec(input) || [])[1] || 'Nhân viên';
    const full = review ? REPORT : STEP(who);
    if (window.__hold && !review) await window.__hold;   // a test may hold the team's steps (not Michael's review) until it lets them go
    const n = 14, speed = window.__speed || 90;
    let text = '';
    for (let i = 1; i <= n; i++) {
      await wait(speed, signal);
      text = full.slice(0, Math.round(full.length * i / n));
      if (onText) onText({ text, delta: '' });
    }
    if (window.__failNext) { window.__failNext = false; throw { code: 'rate_limited', text }; }
    return { text: full, truncated: false };
  }
  sample.json = async (input, opts = {}) => {
    calls.push({ kind: 'json', len: input.length });
    window.__prompts = (window.__prompts || []).concat([input]);
    await wait(window.__planDelay || 700, opts.signal);
    // what the team learnt from an approved task: one good lesson, one with a price (dropped) and one for nobody (dropped)
    if (input.includes('{"lessons": []}'))
      return { lessons: [
        { who: 'Niko', lesson: 'Viết email ngắn gọn, đi thẳng vào ý chính ngay từ câu đầu.' },
        { who: 'Franklin', lesson: 'Báo giá luôn để 5 USD một thỏi khi khách hỏi lần đầu.' },
        { who: 'Zed', lesson: 'Người không có trong team thì bài học bị bỏ.' },
      ] };
    // a turn in the meeting: everyone thinks and speaks for themselves
    if (input.includes('BẠN ĐANG NGỒI TRONG CUỘC HỌP')) {
      const who = (/^Bạn là (\w+)/.exec(input) || [])[1];
      return { to: null, say: `${who} nói phần việc của mình trong cuộc họp.`, ask: false };
    }
    return {
      title: 'Chào hàng BLACK ROUGE cho UAE',
      understanding: 'Bạn cần bộ tài liệu chào hàng BLACK ROUGE cho nhà phân phối ở UAE.',
      steps: [
        { id: 's1', agent: 'Mia', brief: 'Tóm tắt thị trường son K-beauty ở UAE và kênh phân phối.', deliverable: 'Tóm tắt thị trường UAE', needs: [] },
        { id: 's2', agent: 'Olivia', brief: 'Soạn chuỗi 4 email chào hàng dựa trên ghi chú của Mia.', deliverable: 'Chuỗi 4 email chào hàng', needs: ['s1'] },
        { id: 's3', agent: 'Peter', brief: 'Dựng khung báo giá FOB Busan, chưa điền giá.', deliverable: 'Khung báo giá FOB', needs: [] },
        { id: 's4', agent: 'Nobody', brief: 'bad agent', deliverable: 'x', needs: [] },
      ],
      meeting: [
        { who: 'Daniel', say: 'Chào cả team, hôm nay mình chuẩn bị chào hàng BLACK ROUGE cho UAE.' },
        { who: 'Mia', say: 'Em sẽ tóm tắt thị trường và kênh phân phối trước.' },
        { who: 'Olivia', say: 'Em chờ ghi chú của Mia rồi viết bốn email.' },
        { who: 'Peter', say: 'Anh dựng khung báo giá FOB, chưa điền giá.' },
        { who: 'Lucas', say: 'Lucas không có trong kế hoạch nên câu này phải bị bỏ.' },
        { who: 'Daniel', say: 'Chốt vậy nhé, bắt đầu thôi.' },
      ],
      questions: ['Bảng giá FOB theo SKU?'],
    };
  };
  window.__calls = () => calls;
  window.__store = store;
  window.claude = {
    use: async name => {
      if (name === 'sample') return sample;
      if (name === 'db') return db;
      if (name === 'user') return { id: async () => 'user-test-1' };
      if (name === 'desktop') return { install: { state: async () => 'available', request() { window.__installReq = true; } } };
      throw { code: 'not_declared' };
    },
  };
})();
