# Team AI làm YouTube Shorts

## Cấu trúc
```
export-agency/
├── CLAUDE.md                  ← Tổng biên tập (phiên Claude chính) + hồ sơ kênh
├── .claude/agents/            ← 6 nhân viên
│   ├── trend-researcher.md    1. Nghiên cứu xu hướng
│   ├── idea-hunter.md         2. Ý tưởng và hook
│   ├── script-writer.md       3. Kịch bản
│   ├── visual-director.md     4. Storyboard, cảnh quay, ảnh bìa
│   ├── post-producer.md       5. Hậu kỳ, tiêu đề, bản quyền
│   └── channel-manager.md     6. Lịch đăng, bình luận, số liệu
├── .claude/hooks/             ← Phiên cloud nạp thêm skill của repo Skills (khai báo trong .claude/settings.json)
├── workspace/                 ← Nơi lưu sản phẩm của team
│   ├── channel/ trends/ ideas/ scripts/ storyboards/ publish/ products/
│   └── (dữ liệu sales cũ: markets/ leads/ emails/ crm/…, giữ nguyên)
├── app/                       ← App văn phòng AI 3D, chạy trong Claude
└── blender/                   ← Dựng và render văn phòng 3D (Blender 5.3)
```

## Bắt đầu
1. Mở `CLAUDE.md`, điền phần **Hồ sơ kênh** ở cuối file.
2. Mở Claude Code trong thư mục `export-agency/`:
   ```bash
   cd export-agency && claude
   ```
3. Gõ `/agents` để kiểm tra 6 nhân viên đã được nhận.
4. Giao việc cho Michael, ví dụ:
   - "Tìm 10 ý tưởng Shorts về chăm sóc da cho người bận rộn, kèm hook."
   - "Niko viết kịch bản 30 giây cho ý số 3, Franklin làm storyboard."
   - "Đây là số liệu tuần này, Trevor xem nên làm tiếp video nào."

Michael sẽ tự chia việc, giao cho nhân viên phù hợp (chạy song song khi được), kiểm duyệt và báo cáo lại.

## An toàn
- Team chỉ **soạn nháp**: không tự đăng video, trả lời bình luận, gửi email hay thanh toán.
- Dữ liệu chưa xác minh được đánh dấu `[CẦN XÁC MINH]`.

## App văn phòng AI (`app/`)
**Hiện app đang ở bản sạch:** chỉ hiện văn phòng 3D và các nhân viên. Các phần khác của giao diện đang ẩn và sẽ được thêm lại dần, gồm thanh trên cùng, khung giao việc, nút góc nhìn, bảng tổng quan, hàng avatar, nhãn tên và thẻ thông tin. Danh sách phần đang ẩn nằm trong `app/css/base.css`, ở dòng `.clean … {display:none}`. Bỏ một mục khỏi danh sách để hiện lại phần đó, hoặc bỏ `class="clean"` ở `#app` để hiện lại tất cả.

Văn phòng 3D chạy ngay trong Claude, dạng artifact. Bạn gõ việc vào ô dưới cùng. Cả team vào phòng họp bàn việc, ai về bàn nấy làm, rồi Michael mang báo cáo tới bàn duyệt. Bạn duyệt, hoặc ghi góp ý để team làm lại. Muốn giao thẳng một người, không họp, thì chọn tên ở mục **Giao cho**.

**Cài thành app trên máy:** mở artifact trong app Claude cho máy tính, vào menu của artifact rồi chọn **Install as app**. App đã cài mở bản trực tuyến, nên bản cập nhật tự về, không phải cài lại.

- `index.html`: khung giao diện. Nó nạp `css/` (giao diện, chia theo vùng màn hình), three.js, rồi `js/main.js`.
- `js/`: code của app, 50 module, mỗi file một việc. Code chia làm 4 tầng:
  - `lib/`, `team/`, `state.js`: phần dùng chung;
  - `stage/`: văn phòng 3D;
  - `ui/`, `agents/`, `data/`: giao diện, chạy việc, lưu trữ;
  - `main.js`: khởi động.

  Giao diện chỉ nói chuyện với văn phòng 3D qua một danh sách hàm cố định (`Stage`). Bản đồ module, luật viết code và bảng "muốn sửa gì thì sửa file nào" nằm trong **[`app/ARCHITECTURE.md`](app/ARCHITECTURE.md)**.
- `vendor/three-r188dev-webgpu.min.js`: three.js bản WebGPU build từ nhánh dev mới nhất (188dev, commit 92d35b8, giấy phép MIT).
  - Gói sẵn TSL, GLTFLoader + Meshopt, MapControls và các hiệu ứng GTAO, SSR, TRAA, SMAA, Bloom.
  - TRAA bản mới có chặn NaN/Inf, variance clipping và kiểm tra disocclusion.
  - Có thêm một bản vá riêng (`vendor/patches/`), xem bên dưới.
  - Build lại bằng `vendor/build/build.sh`.
- `scene/scene.json`: chọn file 3D cho văn phòng (`model`) và cho nhân vật (`characters`).

**Engine hình ảnh (DMC Render).** App vẽ bằng WebGPU; máy hoặc trình duyệt không có WebGPU thì tự chạy WebGL 2 với cùng các hiệu ứng. Mỗi khung hình:
- Pre-pass ghi pháp tuyến, chuyển động và độ sâu.
- GTAO tính bóng góc khuất ở nửa độ phân giải; bóng này chỉ đè lên phần ánh sáng môi trường.
- Pass chính vẽ cảnh đã chiếu sáng.
- SSR tạo phản chiếu trên sàn bóng, kính và kim loại. Văn phòng xanh cobalt không dùng SSR: ở đó chỉ có khung kính mảnh nhận phản chiếu và hình ra loang lổ, nên khung nhận ánh sáng đều hắt từ sàn, mỗi khung hình bớt 7 lượt vẽ.
- TRAA khử răng cưa và làm sạch nhiễu. Độ trong suốt quanh văn phòng cũng lấy từ TRAA, nên viền văn phòng không còn nhấp nháy.
  - Bản vá `vendor/patches/traa-stillness.patch` cho TRAA biết camera đang đứng yên. Sau khi bạn thả chuột khoảng 0,15–0,6 giây, điểm ảnh nào không chuyển động sẽ giữ lại nhiều lịch sử hơn, nên chi tiết nhỏ (bàn phím, nan gỗ, chân ghế) bớt nhấp nháy. Camera vừa nhúc nhích là TRAA trở lại như cũ ngay, nên không bị bóng ma. Màn hình nào vừa đổi hình thì chỗ đổi bỏ hình cũ ngay trong khung hình đó (`stage/fresh.js`), nên chữ không chồng lên nhau.
  - Đo ở góc nhìn bàn làm việc, camera đứng yên: số điểm ảnh nhấp nháy mạnh (lệch hơn 12 mức sáng) giảm 27% ở Medium và 39% ở High. Ở góc toàn cảnh, mức thay đổi nằm trong sai số giữa các lần đo.
- Bloom nhẹ cho màn hình và mảng đèn.
- Chỉnh màu trong ánh sáng tuyến tính (ấm hơn một chút, màu đậm hơn một chút), rồi đường cong AgX hoặc Neutral. Cuối cùng cộng một chút dither (nửa bậc màu 8-bit, mắt không thấy) để các mảng chuyển màu rộng trên sàn và kính không bị sọc.

Ánh sáng cố định được Blender nướng sẵn: sàn và tường (các mesh `BAKED_*`) vẽ nguyên ảnh nướng, đã có cả ánh sáng dội, còn đồ nội thất mang bóng góc khuất trong màu đỉnh.

Trong văn phòng cobalt, nắng đi qua vách kính nhuộm xanh sàn và tường phía sau: đậm nhẹ ở chân kính rồi tan dần vào nền trắng. Màu này được tính một lần lúc tải từ kích thước vách kính và hướng nắng (`glassLight` trong `studio-art.js`), nên mỗi điểm ảnh sàn chỉ đọc thêm một ảnh nhỏ. Kênh thứ tư của ảnh giữ độ cao mà nắng xuyên qua kính: mảng tường nào nắng chưa đi qua kính, hoặc quay lưng với nắng, thì không nhuộm. Cửa sổ ở phía nắng cũng nằm trong ảnh này, nên dưới sàn có vệt nắng xanh nhạt nằm gọn trong bóng khung cửa. Lớp bắt bóng (`shadowCatcher` trong `materials.js`) chỉ nhận bóng ở mặt quay về phía nắng: tường không đổ bóng, nên trước đó bóng khung cửa xuyên qua tường và hiện ở mặt trong.

Gân của vách kính là lưới thật, rộng đều khoảng 42 mm, do `node blender/even_flutes.cjs <studio-shell.glb> <file-mới.glb>` dựng lại trong file vỏ phòng (chạy với `GT_MODULES` như `quad_levels.cjs`). Shader tô theo vị trí ngang của từng gân, nên vệt sáng gãy khúc ở mỗi gân; nhìn xa, gân tự mờ về màu trung bình để không nhiễu. Sàn phản chiếu nhẹ vách kính và cửa sổ (`mirrored` trong `studio.js`): góc nhìn không có phối cảnh nên chỉ cần tính tia phản chiếu tại điểm ảnh, không vẽ phòng thêm lần nào.

Bóng nướng sẵn trên sàn và tường ngả xanh trời, sáng hơn một chút ở chỗ tối (`skyShade`), phần được nắng giữ nguyên trắng. Thảm có viền may, một đường kẻ nhạt và sợi dệt đổi chiều theo ô, tính ngay tại điểm ảnh (`woven`); sợi tự mờ đi khi nhỏ hơn điểm ảnh nên nhìn xa không nhấp nháy.

Bàn họp, bàn giám đốc và lưng các màn hình dùng chung lớp hoàn thiện với dãy bàn làm việc (`casework` trong `app/js/stage/studio.js`).

Đồ nhỏ trên bàn (xấp giấy, máy tính bảng, khay hồ sơ, điện thoại, máy tính tay, sổ, đế sạc) và mép quầy lễ tân cũng tô màu ngay tại điểm ảnh, theo toạ độ của chính mẫu đó, nên không thêm lưới hay ảnh nào (`deskThing` trong cùng file).

**Bóng mặt trời:**
- Mặt trời cao khoảng 52°. Bóng rơi ra khỏi chân đồ vật nên nhìn rõ khối; trên sàn, bóng có màu xanh navy nhạt như bóng dưới trời.
- Khung bóng chỉ phủ vùng đang thấy trên màn hình. Nhìn toàn cảnh thì phủ cả văn phòng; phóng to vào bàn thì cùng số texel phủ vài mét nên bóng nét hơn nhiều lần.
- Kích thước khung đổi theo bậc 12% và trượt theo từng texel nguyên, nên viền bóng đứng yên khi kéo camera. Khi đang zoom, khung chỉ nở ra ngay; thu lại để làm nét thì chờ camera dừng.
- Bộ lọc bóng là 28 mẫu đặt cố định trên đĩa hướng dương, mỗi mẫu là một phép so sánh 2×2 phần cứng. Chỗ sáng hẳn hoặc tối hẳn chỉ đọc 12 mẫu; đủ 28 mẫu chỉ dùng ở viền bóng. Viền bóng mềm và không có hạt. three.js đã bỏ `PCFSoftShadowMap`; bộ lọc PCF mặc định thì dùng 5 mẫu xoay ngẫu nhiên từng điểm ảnh nên viền bóng bị lấm tấm.

**Nhân vật:** áo có lớp phủ bóng như đồ chơi vinyl và một dải rim light mềm dọc viền để nổi trên sàn trắng. Mỗi người có một vệt bóng mềm dưới chân, hiện ở mọi mức, kể cả khi tắt bóng.

Có 3 mức đồ hoạ, chọn trong Cảnh 3D:
- **High:** mọi hiệu ứng trên, AO đủ độ phân giải, SSR nửa độ phân giải, bóng 4K.
- **Medium:** AO và SSR nửa độ phân giải, bóng 2K, không bloom.
- **Low:** chỉ khử răng cưa ngay lúc vẽ (MSAA 4 mẫu) và làm nét nhẹ.

Trên màn hình retina, Medium và High vẽ cảnh ở độ phân giải thấp hơn rồi ghép các khung hình liên tiếp thành hình đủ nét của màn hình (TAAU).

Menu còn có **Tự động**, là lựa chọn mặc định: app bắt đầu ở Medium, leo lên High khi máy giữ được 60 khung hình/giây, và khi máy chậm thì hạ độ phân giải trước, rồi mới hạ mức. Chọn một mức cố định thì app giữ mức đó; chọn lại Tự động để app tự cân. Dòng dưới menu cho biết mức đang chạy, độ phân giải, số khung hình/giây, tần số màn hình, số mili giây bộ xử lý dùng cho mỗi khung hình, và đang vẽ bằng WebGPU hay WebGL 2. Nếu WebGPU mất thiết bị, app ghi nhớ và mở lại bằng WebGL 2 trong 24 giờ.

Nhân viên là nhân vật `.glb` (crewmate trắng, mỗi người một màu kính) nạp từ `scene/scene.json`. App không còn linh vật dựng bằng code: lúc tải, người và thẻ tên chỉ hiện khi model đã vào chỗ.

**Đời sống văn phòng:** lúc không có việc, mỗi người tự sống theo nhu cầu riêng, gồm năng lượng, căng thẳng và giao tiếp.
- Họ xem lại việc vừa làm, đi pha cà phê, ra sofa nghỉ khi căng thẳng. Lúc rảnh không ai nói gì: chữ trong bong bóng luôn là nguyên văn câu agent đã nói trong cuộc họp hoặc đã viết trong bài nộp, không có câu soạn sẵn. Phòng họp chỉ dùng khi có việc thật: từng người tự nghĩ rồi mới nói, nên cuộc họp dài đúng bằng lúc họ nghĩ. Màn hình phòng họp hiện đúng cuộc họp đang diễn ra: việc đang bàn, câu vừa nói, ai đang nghĩ.
- Màn hình mỗi bàn hiện đúng thứ người đó đang mở: Photoshop, Premiere, Canva, Pinterest, YouTube, trang web đang đọc hay chữ đang viết, với tên file, địa chỉ và hình thật. Vắng hoặc chưa làm gì thì chỉ có đồng hồ.
- Có việc thì ai đang nghỉ cũng về bàn ngay.

Cách làm lấy từ game (Smart Objects và StateTree của Unreal, utility AI kiểu The Sims), viết lại cho trình duyệt: xem `docs/hanh-vi-van-phong.md`.

Nhân viên AI chỉ làm việc được khi app mở trong Claude; mở `index.html` ở nơi khác thì chỉ xem được cảnh 3D. Công việc và ghi chú huấn luyện được lưu riêng cho từng người dùng.

### Quy luật và vật lý
Bảng **Quy luật** đã được gỡ khỏi giao diện. Văn phòng chạy theo giá trị mặc định ở `MECH_DEFS` trong `app/js/team/mechanics.js`, và các giá trị từng lưu trong trình duyệt bị bỏ qua. Các nhóm quy luật:
- **Đi lại:** tốc độ đi, khoảng cách giữ với người khác, có né nhau hay không.
- **Lúc rảnh:** có ra pantry, sofa không; ngồi ở bàn bao lâu trước khi tính việc tiếp theo; mỗi việc lúc rảnh dài bao nhiêu.
- **Họp:** giãn cách khi lần lượt vào họp.
- **Chuyển động:** độ nhún, độ vung tay chân, co giãn khi đổi dáng, độ nhảy khi ăn mừng.
- **Hiệu ứng:** bụi dưới chân, pháo giấy khi xong việc, thẻ tên nảy lên khi đổi trạng thái.

Cách nhân vật di chuyển:
- **Tìm đường:** A* trên lưới 0,2 m dựng từ đồ đạc. Chỗ hẹp vẫn đi được nhưng bị tính chi phí gấp 4.
- **Né nhau:** mỗi khung hình, ai sắp chạm người khác thì nghiêng sang một bên, đi ngược chiều thì cả hai giữ bên phải. Sau đó những ai còn đứng quá gần bị đẩy tách ra. Ai kẹt quá 2 giây thì tìm đường lại và được lách qua, nhưng không bao giờ lọt vào người khác.
- **Đi cả nhóm** (vào họp, về bàn): mỗi người đứng dậy vào lúc không ai đang đi, đứng dậy hay ngồi xuống ở gần mình, nên không ai chen nhau ở cửa.
- **Ngồi:** độ ngồi sâu được đo bằng tia quét vào lưng ghế và mép bàn. Chỗ dừng nào rơi vào ghế, ghế đẩu hay sofa thì người đó ngồi xuống, quay lưng về phía tựa ghế. Chỗ rơi vào bàn hay tủ thì dời ra sàn trống gần nhất. Lúc rảnh, mọi người còn ra ngồi ở bất kỳ ghế trống nào không thuộc bàn làm việc hay phòng họp.
- **Bếp:** cạnh sàn trống cạnh bếp được che bằng một bức tường cao bằng tường văn phòng.

Điều khiển: kéo chuột phải để di chuyển, kéo chuột trái để xoay, lăn chuột để phóng to. Trên touchpad (kiểu MacBook): chụm hai ngón để phóng to tại con trỏ, vuốt hai ngón để xoay và nghiêng góc nhìn, giữ Shift và vuốt hai ngón để di chuyển. App vẽ mọi khung hình trình duyệt cho phép, theo tần số màn hình (60, 120, 144 Hz…), không giới hạn thêm. Chế độ Tự động giảm chất lượng nếu máy không theo kịp. Khi đã hạ một mức, nó không tự nâng lại mức đó trong lần mở này, để không phải biên dịch lại shader liên tục.

Kiểm tra code (chạy trong 1 giây, không cần cài gì):

```bash
node app/test/structure-test.cjs
```

Bài này kiểm tra:
- luật tầng giữa các module;
- mọi import trỏ đúng tên có thật, không có export thừa;
- mỗi file có chú thích đầu file;
- không dựng HTML bằng chuỗi;
- bản thay thế `stage/stub.js` có đủ hàm của văn phòng 3D.

Lint và định dạng thì dùng `cd app && npx eslint@9 js` và `npx prettier@3 --check "js/**/*.js" "css/*.css"`.

Kiểm tra giao diện: `node app/test/ui-test.cjs` (3–6 phút).
- Test dùng Claude giả (`mock-runtime.js`) và chạy cả quy trình: giao việc cho team, họp, làm, rà soát, chờ duyệt, yêu cầu Niko sửa có góp ý, duyệt, giao thẳng cho CJ.
- Sau đó thử thẻ thông tin, các tab, phím tắt, hộp thoại Cảnh 3D, rồi tải lại trang và kiểm tra hai việc vẫn còn.

Kiểm tra bóng: `node app/test/shadow-test.cjs` (3–5 phút).
- Khung bóng phải phủ hết phần văn phòng trên màn hình ở 40 góc camera ngẫu nhiên, ngay khung hình camera vừa di chuyển và cả khi đã dừng, kể cả lúc đang zoom.
- Khi kéo camera đúng một số điểm ảnh nguyên, bóng phải dời đúng chừng đó điểm ảnh, không trườn, không rung.

Kiểm tra chế độ đồ hoạ Tự động: `node app/test/auto-test.cjs` (dưới 1 phút).
- Mỗi trường hợp là một máy giả định: thời gian khung hình của nó ở từng bậc đồ hoạ. Test đưa các khung hình đó cho app rồi xem Tự động dừng ở bậc nào.
- Máy giữ được 60 FPS thì leo lên bậc cao nhất. Bậc vừa leo lên mà chỉ còn 30 FPS (màn hình 60 Hz) hay 40 FPS (màn hình 120 Hz) thì quay xuống và không thử lại.
- Trình duyệt giới hạn 30 FPS từ đầu, hoặc màn hình 40 Hz: giữ nguyên hình. Giới hạn bật giữa chừng: thử hạ ba bậc, thấy không nhanh hơn thì trả hình về như cũ.
- Khung hình khựng vì đồ đạc đang tải (lúc mở app, lúc zoom vào chỗ mới) không làm hạ bậc. Nếu đồ đạc tải lâu hơn 15 giây mà máy vẫn chậm thì Tự động hạ bậc như thường.
- Test này chỉ kiểm tra cách quyết định, không đo tốc độ của máy thật.

Kiểm tra tia dò: `node app/test/rays-test.cjs` (khoảng 1 phút).
- App tìm lưng ghế, mặt ghế và vật dưới một điểm bằng tia dò. Tia của three.js thử mọi tam giác nên rất chậm; app dùng bộ dò riêng (`app/js/stage/rays.js`) chỉ thử tam giác gần tia.
- Test bắn hơn 12.000 tia vào văn phòng thật bằng cả hai cách và đòi kết quả giống hệt: cùng vật, cùng khoảng cách.
- Test cũng kiểm tra danh sách ghế trống không bị tính lại trong lúc đồ đạc chi tiết hơn đang tải (lỗi từng làm app khựng từng giây khi zoom).

Kiểm tra ngồi ghế: `node app/test/sit-test.cjs` (khoảng 4 phút).
- App đo "lòng ghế" của từng chỗ ngồi (mặt đệm, lưng tựa, tay vịn, mép bàn) rồi nâng, dời người ngồi vừa đủ để da không cắt qua đồ (`app/js/stage/seatfit.js`). Thân không bao giờ bị ép hẹp hay bóp méo.
- Thân crewmate rộng hơn lòng ghế có tay vịn, nên ghế phải vừa người: ghế ở bàn làm việc và bàn họp được dựng không tay vịn (`cut` trong `stream.json`), và mỗi người chỉ được giao chiếc ghế nghỉ mà thân mình ngồi lọt (`fits` trong `stream.json`). Ghế Esra, ghế accent và ghế ăn có tay vịn vì vậy không ai ngồi; ở khu ăn uống mọi người ngồi ghế gỗ hoặc đứng ở quầy.
- Test đo đúng thứ được vẽ: độ dài đường cắt giữa da người ngồi và đồ đạc quanh họ, ở bàn làm việc, bàn họp, ghế gỗ và sofa (bàn ăn nữa, nếu có thân hình ngồi lọt ghế ăn). Test cũng kiểm tra thân được vẽ đúng tỉ lệ, người ngồi trên mặt đệm chứ không vắt trên tay vịn, người ngồi yên không bị giật, không ai được giao ghế không vừa, và ghế ăn về chỗ sau khi người rời đi.
- Lên ghế và xuống ghế cũng được đo, từng khung hình. Hông crewmate thấp hơn mặt đệm nên ngồi xuống là nhảy lên ghế: người đứng trước ghế, quay lưng lại, nhảy lên rồi mới lùi vào; đứng dậy thì ngược lại. Với ghế bành và sofa, người đi tới chỗ đứng trước ghế chứ không đi thẳng vào trong ghế (`app/js/stage/perch.js`).

Kiểm tra tải đồ đạc khi zoom: `node app/test/stream-test.cjs` (khoảng 2 phút).
- Zoom vào thì đồ đạc cần mức chi tiết hơn, và dựng một mức tốn thời gian của luồng chính. App chỉ tải file trong lúc góc nhìn di chuyển, đợi góc nhìn đứng yên rồi mới dựng, từng việc một (ở 60 khung hình/giây là mỗi khung hình một việc).
- Test dùng đồng hồ riêng (16 ms mỗi khung hình) nên không phụ thuộc tốc độ máy chạy test. Nó chụm một lần, chụm quá một mức, và di chuyển lâu, rồi đếm: trong lúc di chuyển không ảnh nào được giải nén, không texture nào lên GPU; đứng yên thì mọi thứ tới nơi.
- Test cũng kiểm tra ảnh đã giải nén được đóng lại sau khi GPU nhận, để không giữ hai bản trong bộ nhớ.
- Test không đo được độ mượt trên máy thật.

Kiểm tra WebGPU: `node app/test/webgpu-test.cjs` (3–4 phút).
- Các test khác chạy trên WebGL 2 (đường dự phòng); bài này chạy app trên backend WebGPU thật, là thứ Chrome, Edge và Safari hiện nay dùng.
- Trình duyệt headless mất thiết bị WebGPU ngay khi hiện khung hình lên canvas, nên test cho three.js vẽ vào một texture thường và chép khung hình ra từ đó.
- Ở cả 3 mức đồ hoạ, rồi từ Low quay lại Medium: backend đúng là WebGPU, console không có lỗi hay cảnh báo (WebGPU báo pipeline sai ở đó), khung hình không trống và không đen.

Kiểm tra engine: `node app/test/engine-test.cjs`. Test cần Playwright và bộ văn phòng tải theo luồng (xem phần Blender bên dưới).
- **Đồ hoạ:** chạy 3 mức đồ hoạ ở 2 độ phân giải. Kiểm tra vùng đen và lỗi script; đếm các điểm ảnh lỗi (NaN, hoặc sáng quá dải half-float) trong lượt vẽ chính và chỉ ra chúng nằm trên đồ vật nào. Ở Medium và High còn bơm NaN vào lịch sử TRAA và kiểm tra nó tự sạch.
- **Vật lý:** người chạm nhau (kể cả khi có người từ chỗ nghỉ vào họp muộn), đi xuyên đồ, ghế không có bàn, đồ lơ lửng.
- **Quy luật:** giá trị giữ trong giới hạn và có hiệu ứng.
- **Chỗ nghỉ:** đi tới từng chỗ nghỉ và từng ghế, sofa trống; tới nơi phải ngồi xuống, hoặc đứng trên sàn trống.

Ảnh chụp và báo cáo được ghi vào `app/test/out/`.

Kiểm định shading: `node app/test/shading-audit.cjs` (khoảng 40 phút trong trình duyệt headless).
- Ở mỗi mức đồ hoạ và mỗi góc nhìn (toàn cảnh, bàn làm việc, bếp cận cảnh), test ẩn nhân vật, giữ camera đứng yên rồi chụp 4 ảnh cách nhau 1,5 giây. Khi không có gì chuyển động, mọi khác biệt giữa các ảnh đều do renderer: khử răng cưa không ổn định, nhiễu chạy, bóng rung.
- Báo cáo tỷ lệ điểm ảnh nhấp nháy, độ hạt và vùng đen, kèm bản đồ nhấp nháy (đỏ: lệch hơn 12 mức sáng, vàng: hơn 4).
- Test fail khi có lỗi script, cảnh báo shader/NaN, vùng đen quá 3%, hoặc quá 1% điểm ảnh nhấp nháy mạnh. Mức thường gặp là 0,1–0,15%, chủ yếu ở cạnh mảnh khi nhìn toàn cảnh. Ghi chú nghiên cứu các engine WebGPU khác: `docs/nghien-cuu-engine-webgpu.md`.

### Thay văn phòng 3D
1. Trong Blender: File › Export › glTF 2.0, chọn glTF Binary (`.glb`), +Y Up, không nén (Draco, Meshopt, KTX2). Đơn vị mét, sàn ở cao độ 0.
2. Chép file vào `app/scene/` rồi ghi tên file vào `model` trong `scene.json`.

Muốn xem thử ngay thì thả file `.glb` vào app hoặc bấm nút **Cảnh 3D**. File thả vào chỉ dùng trên máy đó và mất khi đóng app.

Đặt tên các empty trong file 3D để app biết chỗ:

| Tên | Dùng cho |
|---|---|
| `SEAT_<tên>` | Chỗ ngồi làm việc. Trục +Y của empty là hướng người ngồi nhìn. |
| `DESK_<tên>`, `SCREEN_<tên>` | Bấm vào bàn để chọn người; màn hình sáng khi người đó làm việc. |
| `MEET_<tên>` hoặc `MEET_1`, `MEET_2`… | Ghế phòng họp. |
| `STAND_Report` | Chỗ Michael đứng khi mang báo cáo tới bàn duyệt. |
| `ZONE_…`, `POI_…` | Nhãn khu vực (`ZONE_Meeting`, `ZONE_Director`, `ZONE_Approval`…) và chỗ đi dạo lúc rảnh (pantry, sofa). |

`<tên>` là Michael, Tommy, CJ, Niko, Franklin, Jason, Trevor, hoặc `You` cho bàn của bạn. Thiếu điểm nào thì app tự xếp chỗ tạm.

Nhân vật là file `.glb` có xương và các hoạt ảnh tên Idle, Walk, Sit, Typing, Talk, Wave (thêm SitTalk, Cheer, SitCheer nếu có). Ghi vào `characters` theo tên người, ví dụ `{"Tommy": "Tommy.glb"}`, hoặc `{"*": "crew.glb"}` cho cả team. `scene.json` trong repo đã ghi `crew-office.glb`: thiếu file thì app vẫn chạy nhưng chỉ còn thẻ tên.

**Crewmate (`crew.glb`):** nhân vật kiểu Among Us lấy từ BlenderKit (dự án thử nghiệm cá nhân, không thương mại; Among Us là thương hiệu của Innersloth). Mỗi người một màu team. File được xuất bằng `blender/export_crewmate.py`, các clip viết bằng code trong `blender/crew_clips.py`:
- đi lắc lư hai chân gần như thẳng (gối gập tối đa 20°, chân trụ trượt 2 mm);
- ngồi, gõ phím, nói chuyện, vẫy tay, mừng (đứng và ngồi), ngồi sofa;
- không có tay, đúng như crewmate gốc: model BlenderKit có hai găng tay nổi (hai mảnh rời, 61 % lưới), script xoá đi. Xương tay vẫn còn nhưng không mang lưới, nên code gõ phím, kéo ghế, cảm xúc của app vẫn chạy, chỉ không thấy tay.

Lưới 2.080 mặt tứ giác (4.160 tam giác, file khoảng 1,45 MB, phần lớn là texture), da texture vải da 1k tô màu team, hai shape key buồn và giận (kính mũ và phần thân quanh kính đổi dáng). Mỗi lần xuất, script kiểm tra lưới: toàn mặt tứ giác, một khối kín (không cạnh hở, không cạnh dùng chung cho hơn hai mặt, không đỉnh lẻ), dừng ngay nếu sai. Script cũng kiểm tra từng khung hình của mọi clip, kể cả khi app cúi và xoay thân thêm: không mặt lưới nào gập ngược (gãy lưới). Trọng số vùng háng được làm mềm để nếp đùi khi ngồi dàn đều, không gấp.

Lưới gọn ("retopo") giữ đúng dòng chảy lưới tứ giác người làm model dựng (khung gốc 520 mặt) và chỉ chia Subdivision 1 lần thay vì 2. Đã so với retopo tự động QuadriFlow (1.941 mặt): QuadriFlow không chạy theo viền kính mũ nên viền bị răng cưa, rách; bản chia 1 lần giữ viền và dáng tròn, trong app nhìn như bản 8.320 mặt. Weight được chỉnh thêm ở mép dưới ba lô: nửa dưới ba lô chuyển dần trọng số sang hông, nên khi người ngả ra sau (vươn vai) đáy ba lô đi theo hông, không ép gập vào mông. Thử làm mượt weight toàn thân bằng Smooth của Blender (3 lượt) thì tệ hơn (78 chỗ gập khi gõ phím, vì weight cứng của kính mũ và ba lô bị loang), nên chỉ làm mượt có chọn vùng. Mỗi clip được kiểm tra mọi khung hình, và cứ 4 khung lại chồng thêm mọi kiểu cúi, ngả, xoay của app (đi bộ cũng thử cả kiểu của lúc đứng): 0 chỗ gập.

Mặt crewmate là kính mũ nên không có miệng hay mắt:
- nhìn người đang nói, màn hình hoặc bạn bằng cách xoay cả thân (tối đa 0,22 rad);
- buồn khi mệt, căng thẳng hay buồn ngủ; giận khi bực (hai shape key đó);
- cúi, gật, vươn vai bằng nửa góc của người thường (`bend`), vì thân là một khối.

Cách chạy và các thông số trong file (`height`, `walkSpeed`, `sitLift`, `seat`, `face`): xem `app/ARCHITECTURE.md`, mục Nhân vật `.glb`.

File `.glb` không đưa lên repo (đã có trong `.gitignore`), vì repo công khai mà mô hình thường chứa asset có bản quyền.

## Văn phòng 3D (Blender 5.3)

### Bản studio làm việc đứng

Để chạy bản đã dựng, giải nén `Agency-Claude-3D.zip` vào thư mục gốc sau khi lấy mã nguồn. Xem [hướng dẫn mở cảnh](HANDOFF.md) để cập nhật artifact trên Claude.

Bản này dùng `standing` trong `app/scene/scene.json` và `look` bằng `cobalt` trong `app/scene/stream.json`. Sơ đồ hiện tại có 22 mẫu nội thất với 42 vị trí, đã bỏ ghế, cây, máy nước cạnh cửa sổ, chai nước trên bàn, máy in, hai tủ kính trưng bày, tủ thấp ngoài phòng họp và năm tủ sách. Phím **0** đưa camera về toàn phòng. Thẻ tên bằng HTML đi theo nhân vật trong bản web. Tám nhân vật dùng chung màu trắng sứ cho thân và ba lô. Mỗi người có một màu kính riêng trong `studioHues` ở `app/js/stage/studio.js` và `palette` ở `blender/finish_quads.py`. Bản web vẽ sơ đồ bảng ngay tại điểm ảnh, từ một bản đồ khoảng cách nhỏ (`boardField` trong `studio-art.js`), nên nét luôn sắc khi phóng to. Blender đóng gói bản tương ứng từ `blender/agenda.png`.

Sàn trắng, khe gạch và tuyến đi lại dùng chung lưới vuông 0,90 m (24 cột và 17 hàng) trong `app/js/stage/studio-routes.js`. Khi đổi điểm đứng, cập nhật cả `marks` trong `stream.json` và đầu tuyến tương ứng. Bản web tính khe gạch, tuyến và các chấm ngay trong shader của sàn (`floorLines` trong `studio.js`), theo số đo `ink` và bảng khoảng cách `routeField` trong `studio-art.js`, nên nét sắc ở mọi mức zoom và nhẹ bộ nhớ hơn một ảnh lớn. Blender dùng ảnh `blender/inlays.png` cho nền và `blender/ribbons.png` cho màn hình. Hai vạch cam chạy quanh bàn và các vạch xanh chạy trên ba nhánh. Vòng đi quanh sáu bàn cách bàn 0,9 m ở cả hai bên. Chỗ nghỉ (`POI_lounge`) ở trước cửa sổ bên trái, và Michael rời bàn thẳng về phía cửa phòng. Đường đi và vạch sáng dùng chung các đỉnh của tuyến. Một vòng hiệu ứng kéo dài 12,5 giây (300 khung hình ở 24 fps), gồm năm nhịp sáng của các chấm xanh ngọc. Khi sửa tuyến, xuất lại các canvas `inlays` (3072 × 2304), `beaconMap` (1536 × 1152) từ `blender/floor_pictures.js` và `flowMap` (2048 × 1536) từ `app/js/stage/studio-art.js` lần lượt thành `inlays.png`, `beacons.png` và `flow.png` trong `blender/`. Hai bản đồ ánh sáng dùng dữ liệu màu tuyến tính.

Các tệp mô hình và bản đồ ánh sáng được dựng cục bộ. Chạy từ thư mục gốc với Blender 5.3, Node.js, glTF Transform 4 (core, extensions và functions), meshoptimizer 1.3 và sharp. Dùng thư mục riêng cho các tệp tạo ra. Giữ lại bộ GLB nguồn tại `app/scene/stream`, gồm `shell.glb` và các mức `<tên mẫu>.0.glb` tới `<tên mẫu>.3.glb` từ bộ dữ liệu gốc.

1. Chạy `blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/build_sideboard.py -- app/scene/stream` để tạo tủ với cánh phẳng và cạnh bo. Bản Blender dùng trực tiếp `Sideboard.blend`.
2. Chạy `node blender/optimize_studio.cjs app/scene app/scene`. Công cụ đọc GLB nguồn, ghi các bản `studio-*.glb`, kiểm tra lại cả bốn mức rồi cập nhật danh mục. Giữ nguyên sơ đồ đang dùng khi chạy lại. Tiếp theo chạy `node blender/mend_meshes.cjs app/scene <thư-mục-mới>` để sửa hai mẫu có lỗi lưới thật (công cụ chỉ ghi mức 0, nên chạy trước các bước dưới, từ file chưa lọc): máy Mac Studio (bỏ 85.000 tam giác của lỗ loa nhỏ hơn một điểm ảnh, bịt mặt sau hộp máy bị hở, nâng logo 0,4 mm để hết vỡ hình) và bàn của Michael (mặt bàn từ 42.700 xuống 764 tam giác, giữ đường viền và cạnh bo; tủ phụ chuyển sang đầu bàn bên kia để không chắn lối ra cửa). Các mẫu khác giữ lưới gốc. Sau đó chạy `node blender/studio_lods.cjs app/scene <thư-mục-mới>` để làm lại hai mức nhìn xa (mức 2 sai lệch tối đa 5 mm, mức 3 tối đa 12 mm) từ mức 0. Mức 0 và tủ `bk-fluted-sideboard` giữ nguyên. Công cụ ghi vào `<thư-mục-mới>` các tệp nhẹ hơn và `stream.json` mới; chép chúng về `app/scene`. Ở chế độ toàn cảnh, số tam giác giảm từ khoảng 395.000 xuống 207.000. Cuối cùng chạy `node blender/quad_levels.cjs app/scene <thư-mục-mới>` để đưa cả bốn mức về lưới tứ giác. File glTF chỉ chứa được tam giác, nên mỗi mặt bốn cạnh là hai tam giác liền nhau (tam giác 2k và 2k+1) chung đường chéo. Công cụ ghép các tam giác phẳng với nhau thành mặt bốn cạnh. Tam giác không có cặp thì được thêm một điểm ở giữa cạnh, thành mặt bốn cạnh có một góc bẹt. Bề mặt giữ nguyên. Số tam giác ở mức 2 tăng từ 207.000 lên 262.000. Sau cùng chạy `node blender/trim_unseen.cjs app/scene <thư-mục-mới>` để bỏ phần lưới không cần: mặt mà không góc camera nào thấy được (mặt dưới, mặt áp vào nhau, ruột bên trong), mọi món đồ bày trên bàn họp (chỉ giữ cái bàn), dãy nan gỗ bị ẩn ở quầy lễ tân và toạ độ texture của vật liệu không có ảnh. Công cụ bỏ trọn từng mặt bốn cạnh nên phần còn lại vẫn là lưới tứ giác. Mức 3 giữ nguyên mặt khuất vì nó đổ bóng và làm vật cản cho lưới đi lại. Mỗi file ghi ra được vẽ lại từ các hướng ngẫu nhiên và so từng điểm ảnh với bản cũ. Mức 0 giảm từ 1.124.000 xuống 927.000 tam giác, mức 2 từ 249.000 xuống 202.000, tổng dung lượng bốn mức từ 17,4 xuống 11,3 MB. Từ khi bỏ hai tủ kính, một tủ thấp và năm tủ sách, còn 875.000, 175.000 và 10,4 MB. Khi bỏ thêm món nào, chạy từ các file chưa lọc: mặt bàn nằm dưới món đó đã bị bỏ ở file lọc rồi. Chạy song song được bằng biến `ONLY=<mẫu>` và `LEVEL=<mức>`. Cuối cùng chạy `node blender/level_normals.cjs app/scene <thư-mục-mới>` để mức 1–3 bắt sáng giống mức 0. Khi gộp mặt, công cụ giảm lưới bỏ mất cạnh vát nhưng để góc của mặt phẳng nghiêng theo, nên mặt bàn loang xanh và màn hình có tam giác tối, rồi mất ngay khi phóng to. Công cụ so từng mặt bốn cạnh với mức 0 và chỉ thay pháp tuyến ở mặt lệch, không dời góc nào; file gần như không đổi thì giữ nguyên. Xấp giấy ở ba mức này chỉ giữ một trong ba tờ. Mức 2 còn 168.000 tam giác, mức 3 (đổ bóng) từ 102.000 xuống 95.000, tổng dung lượng bốn mức 11,3 MB. Sau khi sửa máy Mac Studio và bàn của Michael, mức 0 còn 768.000, mức 2 còn 128.000 và mức 3 còn 82.000 tam giác. Khi chỉ làm lại vài mẫu, mức nào nặng hơn file đang dùng thì giữ file đang dùng.
3. Chạy `python blender/layout_studio.py app/scene` để căn 42 vật dụng, cửa và vị trí đứng theo lưới. Sau đó chạy `blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/bake_stream_light.py -- app/scene app/scene/stream --level 1 --samples 144` sau khi đổi vị trí đồ đạc.
4. Chạy `blender -b --factory-startup --disable-autoexec <đường-dẫn-đến-amongus.blend> --python-exit-code 1 -P blender/export_crewmate.py -- app/scene/crew-office.glb --studio --save crew-office.blend` với tệp nhân vật riêng của dự án.
5. Dựng và kiểm tra bản chỉnh sửa trong Blender bằng các lệnh dưới đây.

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/quad_meshes.py -- app/scene studio-pairs.blend --no-people --flat 0.00015
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/finish_quads.py -- studio-pairs.blend app/scene crew-office.blend Agency-Quads.blend app/scene/stream/Sideboard.blend
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/check_studio.py -- Agency-Quads.blend
```

Bản chỉnh sửa dùng mặt tứ giác và chia sẻ dữ liệu lưới giữa các bản sao. Các tấm mỏng như kính vẫn có thể có cạnh hở. Trình duyệt vẽ các tam giác của từng mức chi tiết, xếp theo cặp thành mặt bốn cạnh (`quad_levels.cjs`). Dùng `node app/test/shading-audit.cjs` để kiểm tra nhấp nháy, `node app/test/shadow-test.cjs` để kiểm tra bóng khi lia camera và `node app/test/sit-test.cjs` để đo giao cắt lúc đứng.

### Quy trình tạo bộ nguồn ban đầu

Thư mục `blender/`:
- **Văn phòng tải theo luồng (cách app dùng):** mỗi model giữ nguyên lưới gốc như tác giả thấy trong viewport. Mọi modifier được áp (Bevel, Solidify, Mirror, Array, Subdivision, Smooth by Angle), không giảm lưới.
  1. `blender -b --factory-startup -P build_office_plan.py -- --stream <thư mục> --glb <thư mục>/shell.glb` xuất ba thứ: `models/<id>.glb` (một file cho mỗi model), vỏ phòng `shell.glb` (tường, sàn, kính, ánh sáng nướng sẵn, điểm neo) và `layout.json` (chỗ đặt từng món). Bước nướng ánh sáng với model gốc mất khoảng 45 phút trên 4 nhân CPU và cần khoảng 9 GB RAM, nên chạy một mình. Cycles chỉ đọc texture ở cỡ tối đa 1024 px khi nướng (đổi bằng biến môi trường `DMC_TEX_LIMIT`), file texture gốc vẫn giữ nguyên.
  2. `node blender/stream_lods.cjs <thư mục> <thư mục ra>` tạo cho mỗi model 4 mức:
     - mức 0 là bản gốc đủ mọi tam giác;
     - mức 1, 2, 3 lệch bề mặt gốc tối đa 1,5 / 5 / 12 mm (meshoptimizer, sai số tuyệt đối).

     Texture có đúng độ phân giải mà mức đó hiển thị được, tức một texel không lớn hơn điểm ảnh nhỏ nhất của mức. Lưới được nén meshopt, vị trí 16 bit. Công cụ ghi kèm `stream.json`.

     Chạy lại trên thư mục ra đã có `stream.json` thì công cụ giữ các mục đặt tay của từng model: `hide`, `hob`, `fits` và `cut`. `cut` là danh sách hộp của những phần liền khối cần bỏ khỏi lưới trước khi tạo các mức (tay vịn của hai kiểu ghế văn phòng: ghi phía +x, phía kia lấy đối xứng).
  3. Chép `stream.json` vào `app/scene/` và các file `.glb` vào `app/scene/stream/` (hoặc tải lên làm asset rồi ghi `urls` trong `stream.json`), sau đó ghi `"stream": "stream.json"` trong `scene.json`.

  Khi chạy, engine của app vẽ mỗi model ở mức thô nhất mà sai số vẫn dưới nửa điểm ảnh, nên hình trên màn hình khớp bản gốc. Engine chỉ vẽ các món đang trong khung nhìn, mọi bản sao của một model chỉ tốn một lệnh vẽ cho mỗi vật liệu. Khi phóng to, mức chi tiết hơn rồi bản gốc tự tải về; thiếu bộ nhớ đồ hoạ thì mức không dùng tới được trả lại. Bóng đổ và lưới đường đi dùng mức 3.
- `build_office_plan.py`: dựng văn phòng theo mặt bằng mới, bằng nội thất thật (Assets.blend, cây và nội thất BlenderKit trong `blender/assets/`, không đưa lên repo). Không có `--stream` thì script xuất một file văn phòng duy nhất, mỗi model giảm lưới theo ngân sách (bản dự phòng nhẹ). Đồ lặp lại nhiều lần (ghế, iMac, bàn) dùng chung một lưới, nên giữ được lưới chi tiết mà file vẫn nhẹ; app vẽ chúng bằng instancing. Vật liệu tô màu bằng chuỗi node (đổi màu, đường cong, color ramp) hay cắt lá bằng Mix Shader được script tính sẵn thành một ảnh màu + alpha, vì glTF không mang được các node đó. Script nướng ánh sáng (sàn, tường và bóng góc khuất của đồ nội thất) bằng Cycles, rồi xuất `app/scene/office.glb`. Chạy: `blender -b --factory-startup -P build_office_plan.py -- --glb ../app/scene/office.glb` (thêm `--no-bake` để xuất nhanh, `--render` để render ảnh xem trước). Sau đó nén lưới: `npx gltf-transform meshopt office.glb office-mo.glb --level medium` (app tự giải nén).
- `build_office.py`: dựng văn phòng và render `office-render.png`. Dùng nội thất, cây thật và font trong `blender/assets/`: `Assets.blend`, `plants/*.blend` (cây BlenderKit), `fonts/Inter-SemiBold.otf`. Thư mục này không đưa lên repo vì có bản quyền; thiếu nó thì dựng bằng khối đơn giản. Máy có GPU thì render bằng GPU (thêm `--cpu` để chỉ dùng CPU).
- `make_delivery.py`: từ `office.blend` tạo `DMC-Office.blend` gọn nhẹ (texture tối đa 2048 px), mở ra là ở góc camera.
- `open_rendered.py`: script nhúng trong file giao. Mở file, bấm **Allow Execution** là vào thẳng chế độ Rendered (Cycles); bấm **Continue Safely** thì nhấn Z → Rendered.
- `daz_import.py`: ghép nhân vật xuất từ DAZ Studio (xem `daz/HUONG-DAN-DAZ.md`).
- `export_crewmate.py` + `crew_clips.py`: biến file crewmate (BlenderKit) thành `app/scene/crew.glb` cho app (dùng lại phần IK và ghi clip của `minion_clips.py`). `minion_clips.py`: phần IK và cách ghi clip dùng chung (bản Minion cũ đã bỏ). `preview_glb.py`: render vài khung của từng clip trong file `.glb` để xem tư thế (Cycles CPU).
- `retopo_furniture.py` + `retopo_io.cjs` (thử nghiệm): giảm lưới đồ nội thất bằng Decimate của Blender, khoá cạnh cứng, đường nối UV và ranh giới vật liệu, rồi đo sai lệch hình dạng, pháp tuyến, UV và màu so với lưới gốc. Kết quả: máy tính bỏ túi lệch hình 0,04–0,22 mm nhưng bóng sáng lệch 7–13° ngay cả khi chỉ bỏ 1–3% số mặt; ghế Embody có 69% số đỉnh phải khoá. Đã chọn **giữ lưới gốc** ở mức zoom sát nhất (L0) để không đổi thẩm mỹ; các mức xa vẫn dùng LOD của `stream_lods.cjs`.
- `quad_meshes.py`: dựng lại lưới tứ giác cho mọi model của văn phòng và lưu thành một file `.blend` để làm việc trong Blender. Trình duyệt chỉ vẽ tam giác, nên file của app (`scene/stream/*.glb`, file nhân vật) là lưới tam giác: mỗi tứ giác của model gốc bị cắt đôi, mỗi đỉnh bị tách ra ở chỗ pháp tuyến hay UV khác nhau. Script không dời đỉnh nào và không đổi bề mặt. Nó chỉ hàn lại các đỉnh bị tách, bỏ tam giác có hai góc trùng nhau, rồi xoá đường chéo giữa hai tam giác phẳng với nhau (Tris to Quads của Blender, ngưỡng mặc định 40°) và giống nhau ở mọi thứ một góc mang (pháp tuyến, UV, màu, vật liệu). Trọng số xương và shape key nằm trên đỉnh nên giữ nguyên.
  - Chạy: `blender -b --factory-startup --disable-autoexec -P quad_meshes.py -- ../app/scene <file ra>.blend` (khoảng 2 phút). File ra gồm vỏ phòng, mọi bản sao của mọi model đúng chỗ `stream.json` đặt, các nhân vật `scene.json` ghi, kèm xương và 12 animation, mặt trời, bầu trời và camera. Thêm `--parts` thì không xếp văn phòng, mỗi model một collection. Thêm `--no-people` thì bỏ nhân vật ra khỏi file. Thêm `--step 1` để kiểm tra từng khung hình của animation (mặc định cách một khung).
  - Script tự kiểm tra từng vật thể sau khi chuyển, vật nào không đạt thì giữ lưới gốc: đỉnh đứng nguyên chỗ, trọng số xương và shape key không đổi; không mặt nào quá bốn góc; tập cạnh hở y như trước (không thủng lỗ); UV và màu ở mọi góc không đổi, pháp tuyến lệch dưới 1°; các tam giác Blender vẽ ra đúng là các tam giác gốc, từng cái một (góc của mỗi tứ giác được đánh số để đường chéo Blender dùng là đường chéo gốc). Với lưới có xương, ở mọi khung hình của mọi animation và khi bật hết từng shape key, xương dời đỉnh y như trước và các tam giác được vẽ không đổi.
  - Kết quả hiện tại (ghi ở file `.json` cạnh file ra): 2.965.470 tam giác thành 1.290.867 tứ giác và 354.347 tam giác (87,9% tam giác ghép được), 2.294.904 đỉnh còn 1.584.002; 280 vật thể đều đạt. Model nào vốn dựng bằng mặt nhiều cạnh (phím của bàn phím Mac Studio: 18%) thì phần đó vẫn là tam giác, vì ghép tiếp sẽ phải dời đỉnh.
  - App không đổi: file `.glb` của app giữ nguyên, hình và tốc độ như cũ. File `.blend` chứa model có bản quyền nên không đưa lên repo.

Có module `bpy` (Linux, cloud):
```bash
cd blender && python build_office.py && python make_delivery.py
```
Windows: không cần cài Python, chạy bằng Blender (đổi đường dẫn theo chỗ cài Blender; tham số cho script đặt sau `--`, vd `-- --preview`):
```powershell
cd blender
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b -P build_office.py
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b -P make_delivery.py
```
File `.blend` không đưa lên repo (nặng và chứa asset có bản quyền).
