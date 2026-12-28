/* The knowledge store's starting text and fields, and the suggested first tasks. */

const BRAIN0 = {
  company: `Team làm video ngắn cho YouTube Shorts, khung dọc 9:16, mặc định 15–60 giây.
Quy trình: Xu hướng → Ý tưởng và hook → Kịch bản → Storyboard → Quay → Dựng và đóng gói → Người dùng duyệt và đăng → Số liệu → Ý tưởng tiếp.
Chủ kênh tự quay, tự đăng và gửi số liệu từ YouTube Studio.
Chủ đề kênh, khán giả và kiểu video: chưa có, cần chủ kênh cho biết.`,
  products: '',
  policy: '',
  notes: '',
};
const BRAIN_FIELDS = [
  ['company', 'Kênh và cách làm việc', ''],
  ['products', 'Chủ đề và sản phẩm', 'Chủ đề chính, series đang làm, thông tin sản phẩm thật nếu video nói về sản phẩm.'],
  ['policy', 'Giọng kênh và điều không làm', 'Giọng nói, cách xưng hô, từ hay dùng, chủ đề tránh, nhạc và hình được phép dùng.'],
  ['notes', 'Ghi chú khác', 'Khán giả, số video mỗi tuần, mục tiêu, số liệu các video đã đăng.'],
];
const SUGGEST = [
  'Tìm 10 ý tưởng Shorts kèm hook 3 giây đầu cho kênh',
  'Viết kịch bản 30 giây cho ý tưởng tốt nhất, có storyboard',
  'Viết 3 tiêu đề, mô tả và hashtag cho video sắp đăng',
  'Lập lịch đăng 2 tuần, mỗi tuần 4 video',
];

export { BRAIN0, BRAIN_FIELDS, SUGGEST };
