# Hành vi nhân vật trong văn phòng AI

Ghi chú thiết kế cho phần đời sống văn phòng (`app/js/stage/life.js`, `places.js`, `screens.js`, `face.js`): làm sao để các nhân viên AI trông như đang làm việc thật, họp, bàn bạc, và nghỉ khi căng thẳng.

## Vì sao không dùng thẳng Unreal Engine

- **Không chạy được trong artifact.** App là một trang web chạy trong khung artifact của Claude. Unreal Engine build ra ứng dụng máy tính hoặc máy console. Muốn đưa lên web phải dùng Pixel Streaming, tức là một máy chủ có GPU chạy game rồi truyền hình về trình duyệt, và artifact không chạy được kiểu đó.
- **Cách làm thì mang sang được.** Thứ làm nhân vật Unreal trông sống động là cách tổ chức hành vi, và cách đó mang sang JavaScript được. App áp dụng đúng các cách mà Unreal và các game mô phỏng người dùng.

## Các cách đã áp dụng

| Cách trong game | Ý chính | Trong app |
|---|---|---|
| **Smart Objects** (Unreal 5) | Đồ vật tự khai nó dùng để làm gì và còn mấy chỗ. Nhân vật giữ chỗ trước rồi mới đi tới. | `places.js`: máy cà phê, sofa, ghế pantry, kệ sách là "chỗ nghỉ" có loại. Mỗi chỗ một người giữ, nên không ai đi tới ghế đã có người. |
| **StateTree** (Unreal 5) | Hành vi chia thành trạng thái, có điều kiện chuyển và điều kiện bị ngắt. | Mỗi việc lúc rảnh đi qua: đi tới → ở đó → về bàn. Có việc thật (bước của task, họp, mang báo cáo) thì ngắt ngay. |
| **Utility AI / nhu cầu** (The Sims) | Mỗi người có các nhu cầu giảm dần theo thời gian. Mỗi lựa chọn được chấm điểm theo mức nó giúp nhu cầu lúc đó. Điểm tăng nhanh hơn nhu cầu, nên nhu cầu gấp nhất thắng. | `team/life.js`: năng lượng, căng thẳng, giao tiếp. Điểm từng việc ở `SCORE`. Chọn một trong hai việc điểm cao nhất, nghiêng mạnh về việc tốt hơn. Việc vừa làm bị trừ điểm. |
| **Generative Agents** (Park và cộng sự, 2023, arXiv:2304.03442) | Nhân vật có trí nhớ, kế hoạch và phản tư do mô hình ngôn ngữ sinh ra. | Phần "làm việc" của team đã là AI thật: Claude lập kế hoạch, viết, rà soát. Đời sống lúc rảnh dùng luật đơn giản để không tốn lượt gọi Claude và không bịa dữ liệu. |
| **Mặt nhân vật theo lớp** (game AAA) | Hoạt ảnh thân chạy trước, rồi cộng thêm các lớp mặt: khẩu hình theo âm, chớp mắt, ánh nhìn có giật mắt (saccade), cảm xúc. | `face.js`: miệng theo chữ đang nói, ngậm khi im; chớp theo tâm trạng; nhìn người đang nói, màn hình (đọc từng dòng) hoặc bạn. Cảm xúc gồm vui, tập trung, căng thẳng, mệt, ngạc nhiên. |

## Một ngày trong văn phòng

1. **Không có task.** Mỗi người đọc tài liệu ở bàn, đi pha cà phê, sang hỏi đồng nghiệp hoặc ra sofa nghỉ, tuỳ nhu cầu của từng người. Màn hình đổi theo: trang đang đọc, màn hình khoá khi vắng. Thỉnh thoảng Michael gọi họp nhanh.
2. **Bạn giao việc.** Ai đang nghỉ thì về bàn. Cả team họp, rồi mỗi người làm phần của mình. Màn hình hiện đúng chữ người đó đang viết. Làm lâu thì mệt và căng thẳng tăng dần, gặp lỗi thì căng thẳng tăng vọt.
3. **Ai xong phần mình** (trong lúc người khác còn làm) có thể đi nghỉ: ra sofa nếu căng thẳng, pha cà phê nếu mệt. Tối đa 2 người ra khỏi bàn cùng lúc.
4. **Có việc mới cho họ** thì họ bỏ dở chỗ nghỉ, về bàn làm ngay.

## Những gì cố ý không làm

- **Không bịa dữ liệu.** Màn hình và câu nói chỉ dùng tên mảng việc (ví dụ "Bảng giá theo MOQ"), không có số liệu, giá hay tên khách. Chữ cụ thể trên màn hình chỉ có thể là chữ team đang viết cho task thật.
- **Không tự gửi gì ra ngoài.** Đời sống văn phòng chỉ là hình ảnh. Nó không gọi Claude và không đổi trạng thái việc.

## Kiểm tra

- `app/test/engine-test.cjs` kiểm tra đi lại và va chạm. Lúc bắt đầu, mọi người ngồi ở bàn và tạm dừng đời sống văn phòng để kết quả lặp lại được.
- `app/test/ui-test.cjs` chạy một task đầy đủ khi đời sống văn phòng đang bật. Tôi cũng đã cho văn phòng chạy tự do vài phút và theo dõi các việc sau:
  - không hai người nào giữ cùng một chỗ;
  - không hai người nào đứng lẫn vào nhau;
  - người căng thẳng thì đi nghỉ;
  - có việc thì người đang nghỉ về bàn;
  - từng loại màn hình hiện đúng.
