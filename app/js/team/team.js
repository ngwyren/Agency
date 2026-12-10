/* Who is in the team: Michael and the six staff, you, and the words for each state. */

const TEAM = [
  {
    id: 'Michael',
    role: 'Director',
    vi: 'Giám đốc Xuất khẩu',
    hue: '#24314f',
    hair: '#2a2420',
    long: false,
    ab: 'Mi',
    does: 'Nhận yêu cầu, lập kế hoạch, giao việc, rà soát kết quả và báo cáo cho bạn.',
  },
  {
    id: 'Tommy',
    role: 'Market Research',
    vi: 'Nghiên cứu thị trường',
    hue: '#257de0',
    hair: '#3b2a20',
    long: false,
    ab: 'To',
    does: 'Đánh giá thị trường, đối thủ, kênh phân phối, quy định và thuế nhập khẩu mỹ phẩm.',
  },
  {
    id: 'CJ',
    role: 'Lead Generation',
    vi: 'Tìm khách hàng B2B',
    hue: '#f47230',
    hair: '#1f1a17',
    long: false,
    ab: 'CJ',
    does: 'Chân dung khách hàng, tiêu chí chấm điểm lead, nguồn tìm buyer, hội chợ nên đi.',
  },
  {
    id: 'Niko',
    role: 'Outreach',
    vi: 'Chào hàng và giao tiếp khách',
    hue: '#00b894',
    hair: '#6b4a2f',
    long: false,
    ab: 'Ni',
    does: 'Email chào hàng, follow-up, trả lời inquiry, tài liệu meeting, brief nội bộ.',
  },
  {
    id: 'Franklin',
    role: 'Pricing',
    vi: 'Báo giá và đàm phán',
    hue: '#f2a600',
    hair: '#2a2420',
    long: false,
    ab: 'Fr',
    does: 'Bảng giá theo MOQ và Incoterms, Proforma Invoice, phương án đàm phán.',
  },
  {
    id: 'Jason',
    role: 'Logistics',
    vi: 'Logistics và chứng từ',
    hue: '#ee7fac',
    hair: '#4a3426',
    long: false,
    ab: 'Ja',
    does: 'Kế hoạch gửi mẫu và shipment, checklist chứng từ, hồ sơ đăng ký mỹ phẩm.',
  },
  {
    id: 'Trevor',
    role: 'Account Mgmt',
    vi: 'Chăm sóc khách và CRM',
    hue: '#008a17',
    hair: '#b88345',
    long: false,
    ab: 'Tr',
    does: 'Pipeline, lịch follow-up, chăm sóc nhà phân phối, báo cáo định kỳ, khiếu nại.',
  },
];
const YOU = { id: 'You', role: 'Bạn', vi: 'Bàn duyệt của bạn', hue: '#5b6478', hair: '#2a2420', long: false, ab: '' };
const WHO = Object.fromEntries([...TEAM, YOU].map(t => [t.id, t]));
const STAFF = TEAM.slice(1).map(t => t.id);
const ST = {
  idle: 'Sẵn sàng',
  plan: 'Lập kế hoạch',
  review: 'Rà soát',
  meet: 'Đang họp',
  walk: 'Đang đi',
  work: 'Đang làm',
  done: 'Xong',
  error: 'Lỗi',
  wait: 'Chờ duyệt',
  deliver: 'Đưa báo cáo',
};

export { ST, STAFF, TEAM, WHO, YOU };
