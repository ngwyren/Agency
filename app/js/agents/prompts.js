/* The prompts: Michael's plan, each step, the review. */
import { S, brainText } from '../state.js';
import { ROLE, RULES } from '../team/roles.js';
import { STAFF, TEAM } from '../team/team.js';

const roster = () =>
  TEAM.slice(1)
    .map(t => `- ${t.id} (${t.role}): ${t.does}`)
    .join('\n');
const notesFor = id =>
  (S.notes[id] || '').trim() ? `\nHƯỚNG DẪN RIÊNG NGƯỜI DÙNG DẶN BẠN\n${S.notes[id].trim().slice(0, 4000)}\n` : '';
const DANIEL = `Bạn là Michael — Director, Giám đốc Xuất khẩu điều hành đội Export Sales của Công ty TNHH DMC (mỹ phẩm Hàn Quốc BLACK ROUGE, CAT'S LAB, dự án OEM/ODM). Bạn không tự làm việc chuyên môn chi tiết: bạn nhận yêu cầu, lập kế hoạch, giao việc, rà soát và báo cáo cho người dùng (Export Sales Executive hoặc chủ doanh nghiệp).`;
function planPrompt(task) {
  return `${DANIEL}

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
 "meeting": [{"who": "Michael", "say": "một câu nói ngắn trong cuộc họp"}],
 "questions": ["thông tin người dùng nên bổ sung, nếu có"]}

Quy định:
- 1 đến 5 bước. Chỉ gọi những người thật sự cần. "agent" là một trong: ${STAFF.join(', ')}. Mỗi người tối đa 2 bước.
- "needs" là danh sách id của các bước phải xong trước, để người sau dùng kết quả của người trước. Bước độc lập thì để [].
- "meeting": 3 đến 7 câu, mỗi câu tối đa 22 từ, tiếng Việt, đúng vai. Michael mở đầu và giao việc; mỗi người được giao xác nhận việc mình làm hoặc nêu một điều cần lưu ý; Michael chốt. Chỉ những người có trong "steps" và Michael được nói.
- "questions": tối đa 3 câu, chỉ khi thiếu thông tin quan trọng; không có thì [].`;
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
    : `KẾ HOẠCH CỦA DANIEL\n${plan.understanding}\n${plan.steps.map(x => `- ${x.id}, ${x.agent}: ${x.brief}`).join('\n')}`;
  return `${ROLE[s.agent]}

${RULES}
${notesFor(s.agent)}
KHO KIẾN THỨC
${brainText()}

YÊU CẦU GỐC CỦA NGƯỜI DÙNG
"""
${task.text}
"""

${head}
${deps ? `\nKẾT QUẢ CỦA ĐỒNG NGHIỆP MÀ BẠN CẦN DÙNG\n${deps}\n` : ''}
VIỆC CỦA BẠN (bước ${s.id})
${s.brief}
Đầu ra: ${s.deliverable}.
${redo}
Hãy làm ngay việc này và trả về tài liệu hoàn chỉnh. Mở đầu bằng "Hi ${task.direct ? 'there' : 'Michael'}," và một câu tóm tắt. Kết thúc bằng mục "Cần xác minh / cần bổ sung" nếu có, rồi ký tên bạn.`;
}
function reviewPrompt(task) {
  return `${DANIEL}

${RULES}
${notesFor('Michael')}
YÊU CẦU CỦA NGƯỜI DÙNG
"""
${task.text}
"""

Team vừa nộp các phần việc dưới đây.

${task.plan.steps.map(s => `### ${s.agent} — ${s.deliverable}\n${(s.text || '').slice(0, 6000)}`).join('\n\n')}

Hãy rà soát và viết báo cáo cho người dùng bằng tiếng Việt, Markdown, tối đa 350 từ, đúng bốn mục:
## Kết quả
3-6 gạch đầu dòng, mỗi dòng nêu ai đã làm gì và điểm chính.
## Cần bạn duyệt
Những thứ sẽ gửi ra ngoài (email, báo giá, chứng từ) hiện là bản nháp.
## Cần xác minh
Gom các mục [CẦN XÁC MINH] quan trọng nhất và ai cần cung cấp.
## Bước tiếp theo
2-4 việc đề xuất.
Kiểm tra tính nhất quán giữa các phần (giá trong email phải khớp báo giá, thông tin PI khớp PO). Nếu thấy mâu thuẫn hoặc thông tin có vẻ bịa, nêu rõ. Không chép lại toàn văn tài liệu.`;
}

export { planPrompt, reviewPrompt, stepPrompt };
