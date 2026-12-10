/* The knowledge store's starting text and fields, and the suggested first tasks. */

const BRAIN0 = {
  company: `Công ty TNHH DMC. Xuất khẩu B2B mỹ phẩm Hàn Quốc.
Thương hiệu: BLACK ROUGE (trang điểm, son) và CAT'S LAB. Nhận dự án OEM/ODM: sản xuất theo nhãn riêng hoặc công thức riêng.
Khách hàng mục tiêu: nhà phân phối, nhà nhập khẩu, chuỗi bán lẻ, beauty store, nhà bán hàng trên sàn TMĐT, brand owner (cho OEM/ODM).
Quy trình sales: Inquiry → Tư vấn sản phẩm → Sample → Quotation → Negotiation → PO → Sản xuất hoặc chuẩn bị hàng → Shipment → After-sales / Reorder.`,
  products: '',
  policy: '',
  notes: '',
};
const BRAIN_FIELDS = [
  ['company', 'Công ty và phạm vi kinh doanh', ''],
  ['products', 'Sản phẩm, giá, MOQ', 'Dán catalogue, danh sách SKU, bảng giá FOB/EXW, MOQ, giá sàn, năng lực OEM/ODM.'],
  [
    'policy',
    'Chứng nhận và chính sách phân phối',
    'Chứng nhận đang có (CGMP, ISO 22716, CFS, Halal...), thị trường đã có nhà phân phối độc quyền, MAP, kênh online.',
  ],
  ['notes', 'Ghi chú khác', 'Mục tiêu doanh số, thị trường ưu tiên, điều khoản thanh toán chuẩn, cảng xuất hàng.'],
];
const SUGGEST = [
  'Soạn chuỗi 4 email chào hàng BLACK ROUGE cho nhà phân phối mỹ phẩm ở UAE',
  "Lập kế hoạch vào thị trường Saudi Arabia cho CAT'S LAB",
  'Chuẩn bị form brief và khung báo giá cho khách OEM son tint',
  'Checklist chứng từ và đăng ký mỹ phẩm cho lô đầu tiên sang UAE',
];

export { BRAIN0, BRAIN_FIELDS, SUGGEST };
