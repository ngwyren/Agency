/* The prompts: Michael's plan, each step, the review, and the lessons drawn from an approved task (agents/growth.js). */
import { S, brainText } from '../state.js';
import { ROLE, RULES } from '../team/roles.js';
import { STAFF, TEAM } from '../team/team.js';

const roster = () =>
  TEAM.slice(1)
    .map(t => `- ${t.id} (${t.role}): ${t.does}`)
    .join('\n');
/* Who they are and how they talk, for whatever they say aloud: a line in a meeting, the sentence they hand their work in with.
   Nothing is written for them: they are told their character and find the words themselves. */
const mannerOf = id => {
  const t = TEAM.find(x => x.id === id);
  return `TÍNH CÁCH CỦA BẠN
${t.persona}
Cách nói: ${t.voice}
Khi nói với người khác, nói đúng giọng này, sao cho che tên đi vẫn đoán ra là bạn. Giọng nằm ở cách nói, còn nội dung phải là chuyện thật của việc đang làm; đừng lặp mãi một câu cửa miệng.`;
};
const notesFor = id =>
  ((S.notes[id] || '').trim() ? `\nHƯỚNG DẪN RIÊNG NGƯỜI DÙNG DẶN BẠN\n${S.notes[id].trim().slice(0, 4000)}\n` : '') +
  lessonsFor(id);
// what they learned on earlier tasks for this user (agents/growth.js); the user's own instructions come first
const lessonsOf = id => (S.growth[id] && S.growth[id].lessons) || [];
const lessonsFor = id =>
  lessonsOf(id).length
    ? `\nKINH NGHIỆM BẠN TỰ RÚT RA TỪ CÁC VIỆC ĐÃ ĐƯỢC DUYỆT (áp dụng khi hợp; hướng dẫn của người dùng luôn được ưu tiên)\n${lessonsOf(
        id,
      )
        .map(l => '- ' + l.t)
        .join('\n')}\n`
    : '';
const MICHAEL = `Bạn là Michael — Editor-in-Chief, Tổng biên tập điều hành team làm video ngắn cho YouTube Shorts. Bạn không tự làm việc chuyên môn chi tiết: bạn nhận yêu cầu, lập kế hoạch, giao việc, rà soát và báo cáo cho người dùng (chủ kênh).`;
function planPrompt(task) {
  return `${MICHAEL}

${mannerOf('Michael')}

ĐỘI NGŨ
${roster()}

${RULES}
${notesFor('Michael')}
KHO KIẾN THỨC
${brainText()}

YÊU CẦU CỦA NGƯỜI DÙNG
"""
${task.text}
"""

Hãy lập kế hoạch và mở một cuộc họp khởi động ngắn. Trả lời CHỈ bằng một đối tượng JSON đúng dạng sau, không thêm chữ nào khác:
{"title": "tên việc, tối đa 8 từ",
 "understanding": "1-2 câu: bạn hiểu yêu cầu thế nào và kết quả cuối cùng là gì",
 "steps": [{"id": "s1", "agent": "Tommy", "brief": "việc cụ thể giao cho người này và đầu ra mong đợi, 1-3 câu", "deliverable": "tên tài liệu đầu ra", "needs": []}],
 "meeting": [{"who": "Michael", "to": "CJ", "say": "một câu bạn nói để mở cuộc họp"}],
 "questions": ["thông tin người dùng nên bổ sung, nếu có"]}

Quy định:
- 1 đến 5 bước. Chỉ gọi những người thật sự cần. "agent" là một trong: ${STAFF.join(', ')}. Mỗi người tối đa 2 bước.
- "needs" là danh sách id của các bước phải xong trước, để người sau dùng kết quả của người trước. Bước độc lập thì để [].
- "meeting": 1 đến 3 câu của riêng bạn để mở cuộc họp: việc là gì, ai lo phần nào. Mỗi câu tối đa 22 từ, tiếng Việt; "to" là người được nói tới, nói chung thì để null. Không viết lời thay người khác: vào họp, từng người sẽ tự nghĩ rồi tự nói.
- "questions": tối đa 3 câu, chỉ khi thiếu thông tin quan trọng; không có thì [].`;
}
const linesOf = ls => ls.map(l => `${l.who}${l.end ? ' (kết luận)' : l.to ? ` → ${l.to}` : ''}: ${l.say}`).join('\n');
/* One person's turn in the meeting (agents/meeting.js), thought out while it is going on. `heard`: what has been said so far.
   kind: 'open' (Michael opens it), 'turn' (their own word on their part), 'answer' (to `asked`, a line said to them),
   'conclude' (their own conclusion, after all of it), 'close' (Michael: where they agree, what the user is to decide). */
function meetPrompt(task, id, kind, heard, asked) {
  const plan = task.plan,
    others = [...new Set(['Michael', ...plan.steps.map(s => s.agent)])].filter(x => x !== id);
  const now = {
    open: 'Bạn mở cuộc họp. Nói đúng một câu: việc là gì, ai lo phần nào. Để "ask": false.',
    turn: `Đến lượt bạn. Nghĩ kỹ về phần việc của bạn: cần gì từ phần của đồng nghiệp, còn thiếu thông tin nào, dễ vướng ở đâu. Rồi nói đúng một câu.
Cần một điều từ người đang họp thì hỏi thẳng người đó và để "ask": true. Không cần hỏi ai thì nói bạn làm gì trước và để "ask": false.`,
    answer: `${asked && asked.who} vừa hỏi bạn: "${asked && asked.say}". Nghĩ rồi trả lời thẳng vào câu đó, đúng một câu, theo phần việc và dữ liệu bạn đang có. Để "ask": false.`,
    conclude: `Trao đổi đã xong. Tự nghĩ lại toàn bộ rồi đưa ra KẾT LUẬN CỦA RIÊNG BẠN cho phần việc của bạn, đúng một câu: bạn chọn gì và vì sao.
Không ai kết luận hộ bạn, bạn cũng không cần đồng ý với ai, kể cả Michael; thấy khác thì nói khác. Chưa đủ căn cứ thì kết luận là chưa chốt được và nói còn thiếu gì. Để "to": null và "ask": false.`,
    close: `Từng người đã tự kết luận. Bạn không sửa và không thay kết luận của ai. Chốt cuộc họp bằng một câu: mọi người thống nhất ở đâu, còn khác nhau chỗ nào để người dùng chọn, ai làm trước. Không thêm việc mới. Để "ask": false.`,
  }[kind];
  return `${id === 'Michael' ? MICHAEL : ROLE[id]}

${mannerOf(id)}

${RULES}
${notesFor(id)}
KHO KIẾN THỨC
${brainText().slice(0, 9000)}

YÊU CẦU CỦA NGƯỜI DÙNG
"""
${task.text}
"""

KẾ HOẠCH CỦA MICHAEL
${plan.understanding}
${plan.steps.map(x => `- ${x.id}, ${x.agent}: ${x.brief} (đầu ra: ${x.deliverable})`).join('\n')}

BẠN ĐANG NGỒI TRONG CUỘC HỌP MỞ VIỆC. Đã nói tới giờ:
${linesOf(heard) || '(chưa ai nói)'}

${now}

Trả lời CHỈ bằng một đối tượng JSON đúng dạng sau, không thêm chữ nào khác:
{"to": "${others[0]}", "say": "câu bạn nói", "ask": false}
- "say": tối đa 22 từ, tiếng Việt, văn nói tự nhiên, đúng giọng của bạn, không Markdown, không nhắc lại câu đã có người nói. Điều chưa có dữ liệu thì nói rõ là chưa có.
- "to": người bạn nói tới, một trong ${others.join(', ')}; nói chung với cả phòng thì để null.`;
}
function stepPrompt(task, s) {
  const plan = task.plan,
    by = id => plan.steps.find(x => x.id === id);
  const deps = s.needs
    .map(by)
    .filter(d => d && d.text)
    .map(d => `### ${d.agent} — ${d.deliverable}\n${d.text.slice(0, 7000)}`)
    .join('\n\n');
  const redo = s.feedback
    ? `\nBẢN TRƯỚC CỦA BẠN\n${(s.prev || '').slice(0, 9000)}\n\nGÓP Ý CỦA NGƯỜI DÙNG\n"""\n${s.feedback}\n"""\nHãy viết lại bản hoàn chỉnh đã sửa theo góp ý.\n`
    : '';
  const head = task.direct
    ? 'Người dùng giao việc này trực tiếp cho bạn, không qua cuộc họp.'
    : `KẾ HOẠCH CỦA MICHAEL\n${plan.understanding}\n${plan.steps.map(x => `- ${x.id}, ${x.agent}: ${x.brief}`).join('\n')}`;
  return `${ROLE[s.agent]}

${mannerOf(s.agent)}

${RULES}
${notesFor(s.agent)}
KHO KIẾN THỨC
${brainText()}

YÊU CẦU GỐC CỦA NGƯỜI DÙNG
"""
${task.text}
"""

${head}
${plan.meeting.length && !task.direct ? `\nĐÃ TRAO ĐỔI TRONG CUỘC HỌP\n${linesOf(plan.meeting)}\n` : ''}${deps ? `\nKẾT QUẢ CỦA ĐỒNG NGHIỆP MÀ BẠN CẦN DÙNG\n${deps}\n` : ''}
VIỆC CỦA BẠN (bước ${s.id})
${s.brief}
Đầu ra: ${s.deliverable}.
${redo}
Hãy làm ngay việc này và trả về tài liệu hoàn chỉnh. Mở đầu bằng "Hi ${task.direct ? 'there' : 'Michael'}," và một câu là kết luận của chính bạn về việc này (bạn chọn gì, vì sao), nói bằng giọng của bạn; phần còn lại của tài liệu viết rõ ràng, đúng nghề. Kết thúc bằng mục "Cần xác minh / cần bổ sung" nếu có, rồi ký tên bạn.`;
}
function reviewPrompt(task) {
  return `${MICHAEL}

${mannerOf('Michael')}

${RULES}
${notesFor('Michael')}
YÊU CẦU CỦA NGƯỜI DÙNG
"""
${task.text}
"""

Team vừa nộp các phần việc dưới đây.

${task.plan.steps.map(s => `### ${s.agent} — ${s.deliverable}\n${(s.text || '').slice(0, 6000)}`).join('\n\n')}

Hãy rà soát và viết báo cáo cho người dùng bằng tiếng Việt, Markdown, tối đa 350 từ. Dòng đầu tiên là đúng một câu bạn nói với người dùng khi đưa báo cáo (tối đa 22 từ, không tiêu đề), rồi tới đúng bốn mục:
## Kết quả
3-6 gạch đầu dòng, mỗi dòng nêu ai đã làm gì và kết luận của chính người đó, giữ đúng ý họ. Hai người kết luận khác nhau thì nêu cả hai để người dùng chọn.
## Cần bạn duyệt
Những thứ sẽ đăng hoặc gửi ra ngoài (kịch bản, tiêu đề, mô tả, trả lời bình luận) hiện là bản nháp.
## Cần xác minh
Gom các mục [CẦN XÁC MINH] quan trọng nhất và ai cần cung cấp.
## Bước tiếp theo
2-4 việc đề xuất.
Kiểm tra tính nhất quán giữa các phần (storyboard khớp kịch bản, thời lượng khớp số tiếng, tiêu đề và hook đúng với nội dung). Nếu thấy mâu thuẫn hoặc thông tin có vẻ bịa, nêu rõ. Không chép lại toàn văn tài liệu.`;
}

function lessonPrompt(task) {
  const steps = task.plan.steps,
    who = [...new Set(steps.map(s => s.agent)), ...(task.direct ? [] : ['Michael'])];
  const parts = steps
    .map(
      s =>
        `### ${s.agent} — ${s.deliverable}\n${
          s.fbs && s.fbs.length
            ? `Người dùng đã yêu cầu sửa: ${s.fbs.map(x => `"${x}"`).join('; ')}`
            : 'Được duyệt, không phải sửa.'
        }\n${(s.text || '').slice(0, 1500)}`,
    )
    .join('\n\n');
  const known = who.flatMap(id => lessonsOf(id).map(l => `- ${id}: ${l.t}`)).join('\n');
  return `${MICHAEL}

Việc dưới đây vừa được người dùng DUYỆT. Hãy giúp từng người rút ra một kinh nghiệm để lần sau làm tốt hơn cho chính người dùng này.

YÊU CẦU CỦA NGƯỜI DÙNG
"""
${task.text.slice(0, 2000)}
"""

CÁC PHẦN VIỆC ĐÃ DUYỆT
${parts}
${task.report && !task.direct ? `\nBÁO CÁO RÀ SOÁT CỦA MICHAEL\n${task.report.slice(0, 1500)}\n` : ''}
KINH NGHIỆM ĐÃ CÓ (không lặp lại)
${known || '(chưa có)'}

Trả lời CHỈ bằng một đối tượng JSON đúng dạng sau, không thêm chữ nào khác:
{"lessons": [{"who": "${who[0]}", "lesson": "một lời tự dặn"}]}

Quy định:
- "who" là một trong: ${who.join(', ')}. Mỗi người tối đa 1 kinh nghiệm.
- Mỗi kinh nghiệm tối đa 30 từ, tiếng Việt, là một lời tự dặn bắt đầu bằng động từ (ví dụ "Luôn…", "Đặt…", "Hỏi trước…").
- Kinh nghiệm nói về cách làm việc: cấu trúc, độ dài, giọng văn, mức chi tiết, điều người dùng quan tâm, cách phối hợp với đồng nghiệp. Góp ý sửa của người dùng là nguồn quan trọng nhất.
- Không ghi số liệu, lượt xem, giá, tên người hay thông tin sản phẩm cụ thể: những thứ đó có thể sai ở việc sau.
- Không có gì mới đáng học thì bỏ người đó. Không lặp lại hay diễn đạt lại kinh nghiệm đã có. Không ai có gì mới thì trả {"lessons": []}.`;
}

export { lessonPrompt, meetPrompt, planPrompt, reviewPrompt, stepPrompt };
