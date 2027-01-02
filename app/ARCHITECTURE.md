# Kiến trúc app văn phòng AI (`app/`)

Tài liệu này cho biết code nằm ở đâu, vì sao chia như vậy và các luật giữ cho nó dễ sửa. Muốn sửa một phần, xem mục **Sửa ở đâu** trước.

## Các file

```
app/
  index.html            khung giao diện (HTML), nạp CSS, three.js rồi js/main.js
  css/                  giao diện, chia theo vùng màn hình
  js/                   code của app: ES modules, mỗi file một việc
  vendor/               three.js đã build sẵn + bản vá + script build lại
  scene/                chọn file 3D (scene.json), văn phòng tải theo luồng (stream.json), nhân vật (crew.glb, không có trong repo)
  test/                 các bài kiểm tra tự động
  eslint.config.mjs     luật lint
  .prettierrc.json      luật định dạng code
```

Artifact trong Claude phục vụ đúng các file trên theo đường dẫn tương đối. Vì vậy không cần bước build: sửa file nào thì đăng lại file đó.

## Bốn tầng

```
            main.js  (khởi động, nối hai bên)
           /                         \
   app: ui/ agents/ data/        stage/  (văn phòng 3D)
           \                         /
   base: lib/ team/ state.js stage/stub.js
```

| Tầng | Thư mục | Được import | Không được import |
|---|---|---|---|
| base | `lib/`, `team/`, `state.js`, `stage/stub.js` | chỉ base | stage, app |
| stage | `stage/` | base, stage | app (`ui/`, `agents/`, `data/`) |
| app | `ui/`, `agents/`, `data/` | base, app | stage |
| entry | `main.js` | tất cả | |

- **App nói chuyện với văn phòng 3D chỉ qua `Stage`** (trong `state.js`). Đây là một đối tượng có danh sách hàm cố định, gắn vào ở `stage/api.js` → `installApi()`. App không biết bên trong văn phòng có gì.
- **Văn phòng 3D chỉ đọc trạng thái của app:** trạng thái từng người `A`, việc đang chạy `S.run`, `working()`. Nó không bao giờ ghi vào đó.
- **Không có three.js hoặc WebGL 2 thì team vẫn làm việc.** `main.js` chỉ nạp `stage/index.js` (bằng `import()`) khi có thư viện 3D. Nạp lỗi, hoặc máy không vẽ được, thì `Stage` là bản thay thế `stage/stub.js`: có đủ các hàm, không làm gì, và có lý do để hiện cho người dùng.

`test/structure-test.cjs` kiểm tra mọi luật trên mỗi lần chạy.

## Bản đồ module

Dòng đầu mỗi file ghi file đó dùng để làm gì. Bảng dưới gom lại.

**base**

| File | Việc |
|---|---|
| `lib/util.js` | Hàm nhỏ thuần: số, easing, chờ, chuỗi, ngày. Không đụng DOM, không đụng trạng thái. |
| `lib/dom.js` | Tìm và dựng phần tử bằng `h()` (không dùng innerHTML), icon, toast, vùng đọc màn hình. |
| `team/team.js` | Danh sách team (Michael và 6 nhân viên, bạn), tính cách (`persona`) và cách nói (`voice`) của từng người, chữ cho từng trạng thái. |
| `team/roles.js` | Vai trò từng người (`ROLE`) và luật chung (`RULES`) gửi cho Claude. |
| `team/knowledge.js` | Nội dung mặc định của kho kiến thức và các việc gợi ý. |
| `team/mechanics.js` | Quy luật văn phòng (`MECH_DEFS`): đi lại, lúc rảnh, chuyển động, hiệu ứng, kèm giới hạn và mặc định. |
| `team/life.js` | Dữ liệu đời sống văn phòng: nhu cầu, việc lúc rảnh và điểm của từng việc, loại chỗ nghỉ, tên cửa sổ khi từng người viết, kiểu gõ phím từng người (`TYPING`), dáng đi từng người (`WALKS`). |
| `team/growth.js` | Tự học: điểm kinh nghiệm cho từng loại việc, cấp và danh hiệu, độ thạo (`skillOf`). |
| `state.js` | Trạng thái sống: `S` (việc, lưu trữ, tab), `A` (từng người), `Stage`. |
| `stage/stub.js` | Văn phòng thay thế khi không có 3D. |

**app**

| File | Việc |
|---|---|
| `agents/prompts.js` | Lời nhắc gửi Claude: kế hoạch của Michael, lượt nói của từng người trong cuộc họp (`meetPrompt`), từng bước, rà soát, rút kinh nghiệm sau việc đã duyệt (`lessonPrompt`). |
| `agents/runner.js` | Chạy một việc: lập kế hoạch → họp → làm từng bước → rà soát → chờ duyệt, sửa lại, duyệt. |
| `agents/meeting.js` | Cuộc họp theo thời gian thật: Michael mở đầu, rồi mỗi người có phần trong kế hoạch tự nghĩ bằng một lượt gọi Claude riêng (tối đa 2 lượt cùng lúc), ai nghĩ xong trước nói trước; người được hỏi nghĩ rồi trả lời; sau đó từng người nghĩ lại một lần và tự đưa ra kết luận của mình (dòng có `end`, không ai nghe kết luận của người khác trước); Michael nói chỗ giống, chỗ khác để người dùng chọn. Họp dài đúng bằng lúc mọi người nghĩ. Ai gọi lỗi thì bỏ lượt. |
| `agents/growth.js` | Cộng kinh nghiệm (xong bước, được duyệt, phải sửa), lên cấp; sau mỗi việc được duyệt hỏi Claude rút ra bài học cho từng người, lưu lại, xoá được. |
| `data/store.js` | Lưu riêng cho từng người dùng (`window.claude` db): việc, kiến thức, ghi chú, kinh nghiệm và bài học; đọc lại khi mở. |
| `data/scene-files.js` | Các file của văn phòng 3D: đọc `scene/scene.json`, `scene/stream.json` rồi xin cùng một lượt vỏ phòng, ảnh ánh sáng, mức xa nhất của mọi món đồ, sau đó tới nhân vật. `index.html` chạy riêng module này (`async`) trước cả thư viện 3D, nên file đã trên đường tải trong lúc máy chuẩn bị 3D. File nào lỗi thì báo ở chỗ dùng tới nó. |
| `data/chat.js` | Nghe tiến độ việc giao trong đoạn chat: Claude ghi vào tài liệu riêng `chat` (cạnh `brain`, `notes`) dạng `{ id, status, title, people: { CJ: { st, prog, verdict } }, meeting: [{ who, to, say, end }], thinking: ['CJ'], since, at }`, module này đưa sang nhân vật và bảng "Tiến độ". Khi `status` là `meeting`, Michael và những người trong `people` vào phòng họp; câu nào tới thì nói câu đó, quay về phía người được hỏi (`to`), giữa hai câu cả phòng chờ người đang nghĩ. Mở app giữa cuộc họp thì các câu đã nói chỉ hiện trên màn hình họp, không nói lại. Quá 45 phút không có tin mới thì coi như đã dừng. |
| `ui/panel.js` | Khung bên phải: tab, danh sách việc, chi tiết việc, tab team (kèm cấp, kinh nghiệm, bài học) và tab kiến thức. |
| `ui/dock.js` | Thanh giao việc: chọn người, gợi ý, ô nhập, tiến độ việc đang chạy. |
| `ui/overview.js` | Cột tổng quan: danh sách team, KPI, kết quả theo người. |
| `ui/hud.js` | Bảng kính "Tiến độ" ở góc trên trái (chỉ hiện ở giao diện gọn, chỉ có văn phòng): % phần việc của từng người và của cả việc. Chỉ chạy khi có việc thật (giao trong đoạn chat, hoặc trong app), còn lại đứng ở 0%. Nút mũi tên gập, mở bảng. Bảng tên kính cũng hiện % và một vạch xanh cobalt ở chân (`stage/api.js` đặt `--p`). |
| `ui/card.js` | Thẻ thông tin người đang chọn: trạng thái, việc đang làm, năng lượng, căng thẳng, giao tiếp, cấp. |
| `ui/sheets.js` | Hộp thoại Cảnh 3D, Trợ giúp; thả file `.glb` vào app. |
| `ui/chrome.js` | Bố cục quanh văn phòng: vùng trống để camera canh khung. |
| `ui/markdown.js` | Markdown → DOM an toàn cho báo cáo. |

**stage** (văn phòng 3D)

| File | Việc |
|---|---|
| `index.js` | Cửa vào: tạo renderer, gắn API, chạy vòng lặp. |
| `core.js` | Phần dùng chung: `T` (three.js), canvas, renderer, scene, camera, đèn, controls, `G` (thông tin văn phòng), `api`. |
| `api.js` | Các hàm công khai (`installApi`) và phần nối phía sau. |
| `loop.js` | Vòng lặp khung hình: hoạt ảnh, khung bóng, vẽ, nhãn; đổi cỡ, đổi tab. |
| `pipeline.js` | DMC Render: một pass vẽ cảnh (ảnh có ánh sáng, normal, chuyển động, metal/rough, độ sâu; ở Low chỉ ảnh có ánh sáng) → GTAO → SSR → TRAA hoặc TAAU → bloom → chỉnh màu; Low chỉ có MSAA 4 mẫu ngay trong pass vẽ cảnh và làm nét nhẹ (`crisp`), vì viền mỏng hơn một điểm ảnh thì khử răng cưa trên ảnh đã vẽ xong không cứu được. Dựng shader sẵn (`ahead`) khi mở văn phòng và khi đổi qua lại với Low. |
| `graphics.js` | Mức đồ hoạ Low/Medium/High, độ phân giải của cảnh (`dpr`) và của hình trên màn hình (`gfx.scale` là tỉ lệ giữa hai số), chế độ Tự động giữ FPS. |
| `lighting.js` | Mặt trời, đèn phụ, bóng mềm (khung bóng theo màn hình), ánh sáng môi trường. |
| `materials.js` | Vật liệu dùng chung, hình cơ bản, texture vẽ bằng canvas, sửa vật liệu của model. `prepMaterials` cũng bật lọc bất đẳng hướng 8× cho mọi texture của model và vỏ phòng (hầu hết bề mặt được nhìn nghiêng: mặt bàn, thảm, đá, ảnh ánh sáng sàn), đặt trước lần vẽ đầu tiên của texture. |
| `geometry.js` | Instancing, gộp mesh tĩnh, giải phóng, bounds. |
| `office.js` | Nạp văn phòng (`.glb` hoặc bản tải theo luồng), điểm neo, khu vực, lưới đi lại. Khi bố trí lại đồ đạc mà không dựng lại vỏ phòng, `stream.json` ghi thêm: `marks` (điểm neo dời chỗ: tên → [x, z], giữ hướng; tên → [x, z, độ] để quay luôn hướng ngồi, 0 là hướng +z, 90 là hướng +x, vd. bàn Giám đốc xoay một góc vuông; hoặc tên → tên điểm neo khác để lấy chỗ và hướng của điểm đó, vd. đổi ghế họp để người tới trước ngồi ghế sâu, không ai phải chen qua lưng người đã ngồi; tên có thể là `SEAT_…`, `MEET_…`, `ZONE_…` hay `POI_…`, `POI_x.001` là chỗ thứ hai cùng loại; tên người đọc qua bảng `NAMES` như khi đọc vỏ phòng, nên `SEAT_Daniel` là chỗ của Michael), `shellHide` (phần vỏ phòng bỏ đi, theo tên trong Blender), `shellMove` (phần vỏ phòng dời đi: tên → [dx, dz] mét, vd. vách giữa dãy bàn khi dời cả dãy) và `floorLight`, `wallLight` (ảnh ánh sáng sàn, tường vẽ lại cho cách bày mới, cùng cỡ và cùng UV với ảnh trong vỏ phòng; `blender/bake_stream_light.py` dựng lại phòng từ `stream.json`, đồ đạc ở mức LOD 1, rồi bake bằng Cycles với đúng đèn của `build_office_plan.py`; `--sky`, `--sun` đổi cường độ và màu trời, nắng, `--scale k` bake tối đi k lần để ảnh 8 bit không bị cháy trắng, và `lightScale` trong `stream.json` nhân lại khi hiển thị. Bản hiện tại: `--scale 4 --sky 0.6,.85,.9,1.0 --sun 6,1.0,.9,.75`, `lightScale` 2.4; đèn của app trong `core.js` cùng tông nắng ấm, trời hơi lạnh). `blender/stream_lods.cjs` giữ nguyên các mục này khi tạo lại manifest. |
| `stream.js` | Tải theo luồng: mỗi model ở mức chi tiết vừa đủ cho số điểm ảnh nó chiếm. Mức chi tiết hơn chỉ được dựng khi góc nhìn đứng yên, từng việc một (xem mục Một khung hình). Trong `stream.json`, một model có thể ẩn bớt phần của nó (`hide`, theo tên), đặt mặt bếp vẽ sẵn (`hob`, hộp trong toạ độ của model), ghi thân hình rộng nhất ngồi lọt giữa hai tay vịn của nó (`fits`: nửa bề ngang thân, mét; xem "Ngồi vừa ghế") và ghi những phần mà `blender/stream_lods.cjs` cắt khỏi lưới khi dựng (`cut`: tay vịn của hai kiểu ghế văn phòng). |
| `hob.js` | Mặt bếp từ kính đen (4 vùng nấu, dải cảm ứng, không logo), vẽ thay mặt bếp của model nào có `hob` trong stream.json. Bếp trắng hiện tại (BlenderKit) có bếp ga 3D riêng nên không dùng. |
| `default-office.js` | Văn phòng dựng từ khối, dùng tạm tới khi model thật tải xong. |
| `nav.js` | Lưới đi lại 0,2 m, độ cao bề mặt, tìm đường A*, nhìn thẳng (`los`). Ô sàn có ba loại: ô thoáng (cách đồ đạc từ hai ô, vừa cả thân lẫn tay), ô sát (cách một ô: tay quẹt vào đồ, tính bằng hai bước) và ô khe (sát đồ: tính bằng bảy bước). Đường đi ưu tiên ô thoáng và chỉ được kéo thẳng qua ô thoáng. |
| `seating.js` | Chỗ ngồi: dò tia vào lưng ghế, đo mặt ghế cao bao nhiêu và đệm còn dài bao nhiêu phía trước (ghế sâu như sofa, ghế bành), vật dưới một điểm, chọn chỗ đứng. Người ngồi quay mặt theo hướng của chính món đồ (trục +Z của nó) khi phía sau có lưng tựa; không thì thử 16 hướng. |
| `seatfit.js` | Ngồi trên ghế, không lún vào ghế: đo "lòng ghế" của từng chỗ ngồi bằng tia dò (mặt đệm, mặt lưng tựa, mặt trong hai tay vịn, mép bàn phía trước), chọn điểm trên da của từng thân hình, rồi nâng, dời, nhấc đùi vừa đủ để da không cắt qua đồ. Thân chỉ được dời, không bao giờ bị ép hẹp hay bóp méo. `suits` cho biết một thân hình có ngồi lọt một chiếc ghế hay không. Xem "Ngồi vừa ghế" bên dưới. |
| `rays.js` | Tia dò ngắn vào văn phòng, chạy nhanh: tam giác của mỗi lưới được xếp một lần vào các ô, mỗi tia chỉ thử tam giác trong những ô nó đi qua. Phép tính trúng hay trượt là của three.js, nên kết quả giống hệt `Raycaster` (`rays-test` so từng tia). |
| `characters.js` | Khung từng người (nhóm hông, chân, tay, đầu, không có hình), nhãn tên, vòng chọn. Bóng chạm sàn: một vệt mờ rộng dưới mỗi người và một vệt đậm dưới từng chiếc ủng (`tread`), nhấc chân lên thì nhạt và loe ra; mọi chiếc ủng chung một lệnh vẽ. Không còn linh vật dựng bằng code: hình là model `.glb`. |
| `crew-look.js` | Chất liệu nhân vật ở văn phòng cobalt: thân sứ trắng tráng men (bóng cửa sổ phòng mềm theo góc nhìn, khe quanh ba lô và giữa hai chân tối dần, tính một lần lúc nạp), viền kính, kính màu trông dày (sâu ở trên, sáng dần xuống dưới, đốm sáng trượt nhẹ khi đổi góc nhìn). Mọi thứ nằm trong chính vật liệu, không thêm lượt vẽ, ảnh hay đèn. Màu riêng của mỗi người là màu của vật liệu (`materialColor`), không ghi thành số trong shader, nên tám người dùng chung shader. Nhìn xa thì phần thân vẽ bằng một phần tư số mặt (`thin`, `crewDetail`): lưới là khung tứ giác chia 4 × 4, bản thưa là chính khung đó chia 2 × 2, dùng chung đỉnh và chỉ khác danh sách mặt. |
| `flutes.js` | Kính sóng ở mức Low: nhìn xa thì mỗi gân kính một mặt thay vì bốn, xa hơn nữa thì mỗi vách một tấm phẳng (`thinFlutes`, `flutesDetail`). Hai lưới gọn nằm sau lưới gốc trong cùng danh sách đỉnh, đổi bằng `drawRange`. Medium và High luôn vẽ đủ mặt. |
| `gltf-characters.js` | Nhân vật `.glb` có xương và hoạt ảnh, mặc lên khung từng người; đo bề ngang thân từ chính model để tính va chạm. Dáng đi riêng từng người phủ lên clip đi chung: lắc người sang chân trụ (xoay quanh đế chân trụ nên chân không trượt), nghiêng, xoắn và nhún ở thân trên, đổi theo cảm xúc. Chuyển clip mềm trong 0,4 giây. |
| `face.js` | Mặt nhân vật `.glb`: miệng theo chữ đang nói, chớp mắt, ánh nhìn, cảm xúc. |
| `talk.js` | Ai đang nói với ai: hai người nói chuyện quay mặt vào nhau, trong phòng họp nhìn người đang nói, còn người nói nhìn người mình hỏi. Ở giao diện gọn, bảng tên của người đang nói nở thành bong bóng chat (`say` trong `api.js`), nói xong thu lại. |
| `chairs.js` | Ghế dời được: ghế xoay có bánh và ghế bốn chân kê ở bàn (ghế ăn, ghế gỗ). Tay kéo ghế ra rồi ngồi, chống tay vịn (ghế không tay vịn thì chống mép đệm) đứng dậy, đẩy ghế vào; ghế xoay theo người đang nói chuyện (ghế bốn chân thì không); ghế xoay thẳng dưới người ngồi; ghế đứng cách bàn đúng khoảng mà `seatfit.js` đo được cho người đang ngồi. |
| `perch.js` | Ghế không dời được (ghế bành, sofa, ghế đẩu): không ai đi thẳng vào ghế rồi ngồi xuống bên trong nó. Người đi tới một chỗ đứng trên sàn ngay trước ghế, quay lưng lại rồi nhảy lên; đứng dậy thì nhảy xuống đúng chỗ đó rồi mới bước đi. Xem "Lên ghế, xuống ghế" bên dưới. |
| `feelings.js` | Thỉnh thoảng một hành động cảm xúc: vươn vai, ngủ gật, cáu đập bàn (đồ trên bàn nảy lên), giậm chân, thở dài, xoay ghế khi xong việc, nghịch ghế. |
| `movement.js` | Mỗi người mỗi khung hình: né nhau, giữ khoảng cách, đi, ngồi, gõ phím, ăn mừng. Đi thì tăng tốc vài bước đầu và chậm dần ở nửa mét cuối; quay người theo lò xo tắt dần, quay đón trước góc rẽ. Lách qua người đang đứng mà sau lưng là đồ đạc thì người đứng tránh sang. Người đang ngồi xuống hay đứng dậy không tránh được (ghế còn kéo ra sau lưng), nên ai đi tới mà bước tiếp sẽ lấn vào họ thì đứng chờ họ xong, tối đa 3 giây (trước đây có lần một người lách sát 0,37 m sau lưng người đang ngồi xuống ở lối hẹp sau hàng ghế phòng họp). Né người khác mà đi lệch qua một điểm rẽ (vd. ở khung cửa) thì đi tiếp tới điểm sau nếu nhìn thẳng thấy nó, không quay lại điểm đã qua. |
| `errands.js` | Đi đâu đó: về bàn, đi cả nhóm không va nhau (lịch tính cả lúc tăng tốc, giảm tốc, `walkCurve`), chỗ họp. |
| `life.js` | Đời sống văn phòng: nhu cầu (năng lượng, căng thẳng, giao tiếp), chọn việc lúc rảnh theo điểm, nghỉ khi căng thẳng; có việc thì bỏ ngay để làm. Chỗ nghỉ được xin qua `placeFor`: một người chỉ nhận chiếc ghế mà thân mình ngồi lọt (`suits` của `seatfit.js`). |
| `places.js` | Chỗ nghỉ dạng Smart Object: mỗi chỗ ghi nó dùng để làm gì (cà phê, nghỉ, ăn nhẹ, đọc sách), mỗi lúc một người giữ; `claim` nhận thêm một điều kiện của người xin (ghế có vừa người không). Danh sách ghế trống được tính một lần rồi nhớ; chỉ tính lại khi có thêm khối thế thân của đồ đạc (thứ tia dò chạm vào). |
| `programs.js` | Phần mềm và trang web có tên, vẽ đúng giao diện của nó: Photoshop, Illustrator, Premiere, Express, Canva, Figma, Blender, Pinterest, YouTube, TikTok, Adobe Stock, trang web đang đọc, cửa sổ lệnh, hoặc ảnh chụp thật. Lướt web thì hiện đúng từng ảnh chụp của trình duyệt (`steps`, do `tools/web.cjs` ở gốc repo chụp): cuộn thì trượt từ ảnh này sang ảnh kia trong 0,4 giây, phần cố định của trang đứng yên. Hình trong đó là asset của artifact, thiếu hình thì để khung trống kèm tên. Thêm phần mềm: thêm một dòng vào `PROGRAMS`. |
| `screen-apps.js` | Bảng việc của team khi làm video cho đoạn chat: trang tra cứu, bảng ý tưởng, kịch bản, storyboard, dựng video có timeline. Nội dung lấy từ bản ghi của việc. |
| `tv.js` | Màn hình phòng họp: đang họp thì hiện đúng cuộc họp đó (việc đang bàn, đã họp bao lâu, câu vừa nói và hai câu trước, ai đang nghĩ, đang nói, đã nói), không họp thì về ảnh nền. Vẽ lại tối đa hai lần một giây, không cùng khung hình với màn hình máy tính. |
| `screens.js` | Màn hình từng người vẽ bằng canvas: phần mềm hay trang đang mở, chữ đang viết, thứ làm sau cùng khi rảnh, đồng hồ khi vắng hoặc chưa làm gì, dải báo đã nộp, lỗi hoặc chờ duyệt. Tỉ lệ như máy thật: một màn hình 1280 × 720 điểm, vẽ trong khung 480 × 270 rồi ra ảnh 960 × 540. Màn hình tự phát sáng chứ không nhận đèn phòng, nên màu nhạt trên trang không bị cháy trắng. Chỉ vẽ lại khi hình đổi. |
| `fresh.js` | Hình đổi trên vật đứng yên (màn hình máy tính, TV phòng họp): mỗi màn hình có hai canvas, một đang hiện, một để vẽ hình kế tiếp. Chỗ nào hai hình khác nhau thì điểm ảnh bỏ hình cũ ngay (`freshness`), chỗ không đổi giữ nguyên độ nét. |
| `effects.js` | Đường chuyển giao, tài liệu bay, danh sách chuyển động đang chạy của góc nhìn. |
| `particles.js` | Bụi dưới chân, pháo giấy, giấy trong khay. |
| `pins.js` | Nhãn HTML gắn vào điểm 3D: bảng tên và bong bóng chat. Dùng kích thước thật (trình duyệt báo khi đổi, không đo từng khung hình); bong bóng tự trượt ngang hoặc nâng lên chỗ che ít nhất, đuôi vẫn ở trên đầu người nói (`--tail`); đứng yên thì nằm đúng điểm ảnh để chữ nét. |
| `camera.js` | Canh khung, đặt lại, xoay, zoom, theo một người. Ba loại chuyển động (điểm nhìn, hướng, zoom) đi theo một đường cong chung (`glide` trong `lib/util.js`); mỗi loại chỉ có một cái đang chạy, cái sau nối tiếp vị trí và vận tốc của cái trước. |
| `input.js` | Chuột, touchpad, phím: chọn người, hover. Chuột: kéo chuột phải (hoặc Shift + kéo chuột trái) di chuyển, kéo chuột trái hoặc chuột giữa xoay. Touchpad kiểu MacBook: chụm hai ngón phóng to tại con trỏ, vuốt hai ngón xoay và nghiêng góc nhìn, Shift + hai ngón di chuyển; kéo ba ngón là thao tác kéo chuột trái của macOS (bật "Kéo bằng ba ngón" trong Trợ năng), nên nó xoay như kéo chuột trái; trang web không nhận được sự kiện ba ngón. Safari báo thêm góc vặn hai ngón (`gesturechange.rotation`). |
| `mechanics.js` | Áp dụng, lưu, đặt lại quy luật; tốc độ đi của từng người (`paceOf`), không nhanh hơn nhịp bước của clip đi bộ cho phép. |
| `clock.js` | Đồng hồ của nhân vật (test cho chạy nhanh hơn). |
| `debug.js` | Móc cho các bài test (`window.__debug`). |

## Khởi động

1. `index.html` nạp CSS, `vendor/three-r188dev-webgpu.min.js` (đặt `window.THREE`), rồi `js/main.js`. Mọi module có một dòng `modulepreload` để trình duyệt xin cùng lúc. Không có các dòng này thì trình duyệt đọc xong file này mới biết file kia, thành 14 đợt chờ nối nhau. Thêm module mới thì thêm dòng (`structure-test.cjs` nhắc nếu quên).
2. `data/scene-files.js` chạy trước, không đợi thư viện 3D: xin danh sách rồi xin mọi file mà lần mở nào cũng cần. Đo trên HTTP/2 với một người chưa có gì trong bộ nhớ đệm: mỗi lượt trễ 60 ms, 40 Mbit/s thì văn phòng dựng xong sau 1,2 giây (trước là 2,5); trễ 150 ms, 20 Mbit/s thì 1,9 giây (trước là 4,8). Chưa tính thời gian dựng shader. Các module còn lại chạy theo thứ tự import: base → app → `main.js`.
3. `main.js` → `openStage()`: có three.js thì `import('./stage/index.js')` → `makeStage()`:
   - `createRenderer()`: WebGPU, không được thì WebGL 2;
   - `initGraphics()`;
   - `installApi()`;
   - `installDebugHooks()`;
   - `wake()`: bắt đầu vòng lặp.
4. `start()`:
   - gắn `Stage` vào app, dựng giao diện;
   - dựng văn phòng từ các file `data/scene-files.js` đã xin (máy không có 3D thì dòng chữ đang tải nói lý do);
   - nối Claude (`window.claude.use('sample')`) và kho lưu (`connectStore()`).

## Một việc chạy thế nào

Bạn gõ việc ở `ui/dock.js` → `agents/runner.js`:

| Bước | Trạng thái (`run.status`) | Văn phòng 3D (`Stage`) |
|---|---|---|
| Michael lập kế hoạch | `planning` | `fly()`: tờ việc bay từ bàn bạn tới Michael; `say()`: Michael báo đang chia việc |
| Họp | `meeting` | `gather()` đưa người trong kế hoạch vào phòng họp, từng người tự nghĩ rồi `say()`, `tv()` cho màn hình phòng họp biết ai đang nghĩ và câu vừa nói; họp xong mới bắt đầu làm |
| Làm từng bước | `working` | `disperse()` về bàn, ai tới bàn trước thì màn hình người đó bật trước (việc từ chat), `screenText()` trên màn hình bàn, `handoff()` khi chuyển kết quả cho người sau |
| Rà soát | `reviewing` | Michael rà soát, báo cáo hiện dần trên màn hình của Michael |
| Chờ duyệt | `review` | `deliver()`: Michael mang báo cáo tới bàn bạn |

Mỗi lần đổi bước, `save()` trong `data/store.js` lưu lại, nên tải lại trang vẫn còn việc. Giao thẳng cho một người thì không họp và không rà soát. Kết quả bay thẳng về bàn bạn.

## Một khung hình

`stage/loop.js` → `tick()`, theo thứ tự:
1. canh khung camera, chuyển động của góc nhìn, phím, controls;
2. hoạt ảnh từng người (cả mặt), tách người đứng quá gần, bụi, hiệu ứng;
3. vòng chọn, đời sống văn phòng (`lifeTick`), màn hình bàn (`updateScreens`);
4. chọn mức chi tiết của đồ đạc (`G.stream.update`), của nhân vật (`crewDetail`) và của kính sóng ở Low (`flutesDetail`);
5. khung bóng (`fitShadow`). Bóng vẽ lại khoảng 30 lần mỗi giây khi có người đi, nói, vẫy tay hay ăn mừng, khoảng 16 lần khi ai cũng đứng yên (không theo số khung hình, để màn 120–144 Hz không vẽ gấp bốn), và ngay khi khung bóng đổi. Góc nhìn đã đứng yên hơn 0,6 giây thì không tính lại khung bóng;
6. độ đứng yên cho TRAA và TAAU (`engine.stillness`), khoảng độ sâu camera phủ (`keepDepth`);
7. vẽ (`engine.render()`), đếm tuổi các hình vừa đổi (`freshFrame`), đặt nhãn. Văn phòng mới mở thì chờ shader dựng xong rồi mới vẽ (`engine.opening`).

Mỗi khung hình, cả cảnh chỉ được vẽ một lần. Pass chính ghi cùng lúc ảnh có ánh sáng, normal, vector chuyển động, độ sâu, và metal/rough nếu văn phòng có phản chiếu; GTAO, SSR và TRAA đọc từ đó. Trước đây có một pass riêng vẽ normal, chuyển động và độ sâu trước, nên mỗi vật thể bị gửi cho GPU hai lần, mà chính việc gửi đó chiếm phần lớn thời gian của bộ xử lý trong một khung hình (đo trên WebGPU: `engine.render()` nhanh hơn khoảng 35%). Kính không ghi vào normal và chuyển động, cũng như nó không ghi độ sâu: vật liệu trong suốt ghi alpha 0 vào hai đích này, và hai đích này hoà trộn theo vật liệu nên giữ nguyên thứ đã vẽ phía sau. Nhờ vậy AO và phản chiếu đọc cái bàn sau tấm kính chứ không đọc tấm kính. Bốn đích màu (hai RGBA16F, hai RGBA8) vừa đúng 32 byte mỗi điểm ảnh, là mức trần mặc định của WebGPU: thêm đích thứ năm thì phải bỏ bớt một đích. Studio không có phản chiếu (SSR) nên không ai đọc metal/rough: ở đó pass chỉ ghi ba đích (`writes` trong `pipeline.js`), bớt một đích cho mọi vật và cho từng lớp kính chồng lên nhau. Đo bằng CPU ở Medium, một khung hình nhẹ đi khoảng 5 %, hình không đổi. Mức Low không dùng dữ liệu nào trong số đó, nên có lượt vẽ riêng chỉ ghi ảnh có ánh sáng. Nếu dùng chung lượt vẽ bốn đích thì ở Low mỗi vật thể vẫn phải mang theo normal và vector chuyển động, mà vector chuyển động là thứ tốn bộ xử lý nhất trên mỗi vật thể (three.js khi đó làm mới dữ liệu của mọi vật thể ở mọi khung hình), trong khi Low là nơi các máy chậm nhất dừng lại. Mỗi lần đổi mức, lượt vẽ không dùng tới trả lại bộ nhớ GPU của nó.

Shader được dựng trước khung hình cần tới nó (`ahead` trong `pipeline.js`, dùng `compileAsync` của three.js): trình duyệt dựng nhiều shader cùng lúc, ngoài luồng chính. Nếu để khung hình tự dựng thì nó dựng lần lượt từng cái trong lúc cả trang đứng yên: khoảng 90 shader khi mở văn phòng, gần 80 khi chuyển từ Medium sang Low. Lúc mở, dòng chữ báo đang dựng nội thất ở lại cho tới khi shader xong. Lúc đổi qua lại với Low (`gfxApply` trong `graphics.js`), hình cũ vẫn chạy tiếp, dựng xong mới đổi. Chờ tối đa 20 giây rồi vẽ luôn. Shader của bóng và của các bước xử lý hình vẫn dựng trong khung hình đầu. Để số shader ít, màu hay kích thước riêng của từng vật nên là uniform hoặc màu của vật liệu; `F.color(…)` với giá trị riêng của từng vật sẽ thành một shader riêng.

**Cảnh có thể được vẽ ít điểm ảnh hơn hình trên màn hình.** Trên màn hình retina (2x), Medium vẽ cảnh ở 1,125x nhưng hình hiện ra vẫn đủ 2x: mỗi khung hình vẽ lệch đi một phần điểm ảnh, và TAAU ghép các khung hình liên tiếp vào lưới điểm ảnh mịn của màn hình. So với hiện thẳng ảnh 1,125x thì tốn thêm khoảng 12 %; vẽ cả cảnh ở 2x thì tốn khoảng gấp đôi (đo trên bộ vẽ bằng CPU, chưa đo trên GPU thật). `gfx.scale` từ 0,99 trở lên thì dùng TRAA. Màn hình 1x không đổi gì.

Độ nét của texture và của nét vẽ trong shader đi theo điểm ảnh của hình, không theo điểm ảnh của cảnh: `finer` (`core.js`) là tỉ lệ giữa hai bên. Mỗi texture có mipmap trong lượt vẽ cảnh lấy mức chi tiết lệch đi `log2(finer)` (`getTextureBias` trong `pipeline.js`), còn shader đo bề rộng một điểm ảnh bằng `pixelOf()` (`studio.js`) chứ không gọi thẳng `fwidth`. Thiếu một trong hai thì chữ và hoa văn vẫn mờ như ảnh nhỏ dù viền đã nét.

Hai bề mặt nằm sát nhau dưới khoảng nửa milimét thì tranh nhau từng điểm ảnh, nhìn xa càng rõ. Bốn tờ giấy nhớ trên bảng trắng chỉ cách mặt bảng 0,05 mm nên bị loang và nhấp nháy khi kéo góc nhìn. Vật liệu nào có `userData.lift` thì `stream.js` nhấc lưới của nó lên bấy nhiêu mét theo trục z của mô hình, ở mọi mức chi tiết. Ở văn phòng khác studio, lớp hứng bóng của sàn và tường (`shadowCatcher` trong `office.js`) dùng chung lưới với chúng nên được nhấc 2 mm theo cả ba trục: chỉ nhấc theo chiều cao thì nó vẫn nằm trong mặt tường, và bóng khung kính trên tường chập chờn khi kéo góc nhìn.

Camera trực giao chỉ phủ độ sâu 60 m (`REACH`) mỗi phía của điểm nhìn. Khoảng cũ 800 m làm bộ đệm độ sâu thô đi khoảng bảy lần, nên hai bề mặt cách nhau dưới một milimét lẫn vào nhau (vệt loang ở viền dưới iMac). Mọi chỗ đọc độ sâu theo mét nhân với `2 * REACH`.

Đồ đạc đứng yên không bị làm mới ở mỗi khung hình (`atRest` trong `materials.js`, chỉ gắn cho đồ tải theo luồng). Khi có vector chuyển động, hoặc khi vật liệu có node riêng, three.js làm mới toàn bộ dữ liệu của mọi vật thể ở mọi khung hình. `atRest` trả các vật liệu này về cách rẻ hơn có sẵn trong three.js: so sánh những gì có thể đổi (vị trí từng bản sao, vật liệu, texture, lưới, ánh sáng, cỡ bóng), chỉ gửi lại phần đã đổi, còn giá trị dùng chung như camera thì gửi một lần. Sau mỗi thay đổi, vật được làm mới thêm hai khung hình, vì vị trí của khung hình trước (dùng cho vector chuyển động) được gửi trễ một khung. Vật liệu đồ đạc vì vậy chỉ được đọc hằng số, texture, vị trí và các uniform thuộc `renderGroup`; thêm uniform riêng cho từng vật thì nó sẽ không được cập nhật.

Bóng mềm đọc 12 điểm trải khắp vùng mờ trước. Các điểm giống nhau (sáng hẳn hoặc tối hẳn, tức là phần lớn màn hình) thì dừng; chỉ ở viền bóng mới đọc thêm 16 điểm nữa. Viền mịn hơn cách cũ (16 điểm ở mọi chỗ), phần còn lại thì rẻ hơn. Mặt quay lưng với nắng không đọc điểm nào, vì nắng ở đó bằng 0 dù có bóng hay không. Kính trong suốt cũng không nhận bóng (`receiveShadow` trong `geometry.js`) và không đọc ánh sáng môi trường (`studioPane` cộng thẳng một mức sáng đều): các tấm kính chồng nhiều lớp, mỗi lớp trước đây đọc lại hết mà hình gần như không đổi. Ba việc này bớt khoảng 15 % thời gian vẽ toàn cảnh ở Low và Medium (đo trên bộ vẽ bằng CPU, chưa đo trên GPU thật).

Ánh sáng trên sàn của studio: sàn phẳng, màu gốc đen và camera không có phối cảnh, nên phần nắng, đèn phụ và ánh sáng
môi trường hắt lên sàn chỉ là **một màu cho cả khung hình**. `floorGloss` (studio.js) tính màu đó ở bốn góc sàn bằng
chính công thức của thư viện 3D, từng điểm ảnh chỉ cộng vào. Lệch dưới 1/255 so với tính ở từng điểm ảnh; đo bằng CPU
thì toàn cảnh nhẹ thêm 2 % ở Medium và 5 % ở Low. Muốn sàn gồ ghề hay camera phối cảnh thì phải bỏ cách này.

Sàn và tường của studio tự nhận bóng đổ ngay trong vật liệu của mình (`catchShadows` trong `materials.js`), không còn lớp
trong suốt phủ lên trên: bớt một lần vẽ hai bề mặt lớn nhất, và bóng nằm sau kính thì nhuộm màu kính thay vì đè lên kính.
Đo bằng CPU thì chưa thấy nhanh hơn rõ (Medium −2 %, Low +1 %, trong sai số). Khi mức Tự động tắt bóng thì đèn vẫn còn nút
bóng rỗng, nên phải hỏi `renderer.shadowMap.enabled`; quên hỏi thì cả sàn thành màu bóng. Văn phòng khác studio vẫn dùng
`shadowCatcher`.

Bóng trong studio đều xanh, sáng bằng màu xám mà chúng thay: bóng đổ trên sàn (0x5482cf), chỗ khuất chân đồ và góc
(`cornerLight` trong `pipeline.js`), phần tối nướng sẵn (`skyShade`, sàn nhận nhiều xanh hơn tường để tường vẫn trắng).

Bóng trên đồ đạc có màu (`shadowTint` trong `lighting.js`): chỗ khuất nắng giữ lại một ít xanh, cùng tông với bóng trên sàn; không có nó thì bóng trên mặt bàn trắng bị xám. Kênh đỏ phải bằng 0, vì lớp hứng bóng của sàn chỉ đọc kênh đỏ.

Bóng tiếp xúc (GTAO) được làm mịn bằng bốn điểm quanh mỗi điểm ảnh, nhưng chỉ tính điểm nằm cùng bề mặt (độ sâu gần nhau), nên bóng của sàn không lem lên mép vật đứng trên nó.

GTAO chạy ở nửa độ phân giải ở mọi mức và đọc độ sâu từ một ảnh nhỏ bằng chính nó (`smallDepth` trong `pipeline.js`), không đọc ảnh độ sâu của cả cảnh. Mỗi điểm ảnh đọc 32 chỗ cách xa tới nửa mét: khi phóng gần, các chỗ đó cách nhau hàng trăm điểm ảnh nên GPU phải lấy từ bộ nhớ chính. Đo trên GPU thật (M1 Pro, màn hình retina 1512 × 860, WebGPU, hai bản chạy xen kẽ), một khung hình mất:

| Mức, góc nhìn | Trước | Sau |
|---|---|---|
| High, phóng vào bàn | 20–25 ms | 8–9 ms |
| High, toàn cảnh | 10–13 ms | 7–8 ms |
| High nét nhất (bậc 1,34), phóng vào bàn | 37,7 ms | 13,2 ms |
| High nét nhất, toàn cảnh | 15,8 ms | 9,7 ms |
| Medium, phóng vào bàn | 6,6–6,9 ms | 5,4–5,9 ms |
| Medium, toàn cảnh | 5–6 ms | không đổi (trong sai số) |

Hình không đổi: ở sáu góc nhìn, đứng yên và đang kéo, bản mới khác bản cũ ngang mức hai lần chạy của cùng một bản khác nhau. Độ sâu và normal phải lấy từ cùng một điểm trong mỗi ô 2 × 2, lấy lệch nhau thì mặt sàn nghiêng tự đổ bóng lên mình. Ảnh nhỏ phải là số thực 32 bit, vì số thực 16 bit chỉ phân biệt được độ sâu cách nhau 6 cm.

App không giới hạn FPS. Menu Đồ hoạ (trong Cảnh 3D) có bốn lựa chọn: Tự động, High, Medium, Low; chọn một mức cố định thì app không tự đổi nữa cho tới khi chọn lại Tự động. Dòng dưới menu cho biết mức đang chạy, độ phân giải, FPS, tần số màn hình, số mili giây bộ xử lý dùng cho mỗi khung hình và backend (WebGPU hay WebGL 2). Chế độ Tự động mở lên ở bậc mà máy này đã giữ được trong lần trước (nhớ trong `localStorage`, sau 8 giây chạy đều; hạ bậc thì nhớ ngay); lần đầu thì bắt đầu ở mức Medium, hạ độ phân giải rồi hạ mức khi máy không giữ được khoảng 48 FPS (dưới mức đó, màn hình 60 Hz hiện khung hình lúc nhanh lúc chậm, nhìn thấy giật), và nâng lên High khi máy dư sức (bậc chỉ tăng độ nét thì chờ khoảng 3 giây chạy mượt, bậc đổi mức thì 6 giây). Bậc nào không làm hình khác đi trên màn hình đang dùng thì bị bỏ khỏi thang (màn hình 1x còn ba bậc, 2x có tám). Khung hình chậm mà đều tăm tắp thì chưa chắc do GPU yếu, nên Tự động phân biệt ba trường hợp. (1) Khung hình đang tới nhanh bằng mức nhanh nhất trang này từng thấy (`gfx.screen`, đo từ khoảng cách giữa các lần `requestAnimationFrame`): đó là trình duyệt tiết kiệm pin giữ 30 FPS, hoặc màn hình 40–50 Hz; hạ đồ hoạ chỉ mất hình, nên giữ nguyên. (2) Màn hình đã từng cho khung hình nhanh hơn mà giờ đều ở 30 hay 40 FPS: GPU đang hụt một nhịp làm tươi của màn hình, phải hạ bậc. Bậc vừa leo lên mà không giữ nổi thì bị khoá, không thử lại trong lần mở này. (Trước đây mọi mức 30 hay 40 FPS đều đặn đều bị coi là giới hạn của trình duyệt, nên máy leo lên một bậc quá sức rồi đứng luôn ở đó với 30 FPS.) (3) Hạ bốn bậc liên tiếp mà thời gian khung hình không đổi (bốn bậc cắt hơn nửa việc của GPU): thứ giữ khung hình lại không phải hình ảnh, mà là giới hạn FPS bật giữa chừng hoặc bộ xử lý. Tự động trả hình ảnh về bậc ban đầu, bật lại bóng đổ nếu chính nó vừa tắt, và đứng yên cho tới khi khung hình nhanh lên lại; dòng trạng thái trong Cảnh 3D nói rõ điều này. Đồ vật nhỏ (dưới 0,6 m) đổ bóng ở mức High; văn phòng nhẹ (mọi vật đổ bóng cộng lại dưới 250 nghìn tam giác, như bộ nội thất studio) thì cả ở Medium. Bóng của mỗi model chỉ tốn một lệnh vẽ: các phần đặc của nó được gộp làm một khối (bóng không có màu nên không cần tách theo vật liệu), chỉ phần trong suốt hay cắt hình (kính, lá cây) là vẽ riêng. Vật liệu của hiệu ứng (tài liệu bay, đường chuyển giao) được dùng lại, không tạo mới mỗi lần, để không phải dựng shader giữa chừng. Khi zoom, model chi tiết hơn tải xong thì không vẽ ngay: texture của nó được đưa lên GPU dần, khoảng 4 triệu điểm ảnh mỗi khung hình, rồi mỗi khung hình vẽ thêm tối đa một model. Nếu đưa hết lên một lượt thì một khung hình có thể mất tới 400 ms. Trong lúc đồ đạc đang được dựng như vậy (`G.stream.busy()`; không tính lúc việc dựng đang chờ góc nhìn đứng yên, vì khi đó khung hình không bị khựng), và một giây sau đó, Tự động không chấm điểm khung hình: khung hình khựng vì đọc file, đưa texture lên GPU hay dựng shader không nói gì về sức của máy. Trước đây Tự động vẫn chấm, nên máy khoẻ cũng bị hạ đồ hoạ mỗi lần zoom vào chỗ mới, rồi phải leo lại từng bậc. Việc bỏ qua này chỉ kéo dài 15 giây đầu của mỗi đợt tải: mạng chậm thì đồ đạc tải cả phút, và máy yếu vẫn cần được hạ bậc trong lúc đó.

Mức chi tiết được chọn theo sai số: mức thô nhất mà sai số dưới nửa điểm ảnh. Nhưng đồ nhỏ cũng nhiều tam giác như đồ lớn: một bàn phím có tới 57 nghìn tam giác mà khi nhìn cả văn phòng chỉ chiếm khoảng hai nghìn điểm ảnh. Nên `worth` (`stream.js`) cho món đó lùi thêm một mức khi cả ba điều sau đều đúng: nó có nhiều tam giác hơn nửa số điểm ảnh nó chiếm, mức sau bớt được hơn một nửa, và mức sau lệch không quá khoảng một điểm ảnh. Điều thứ hai giữ cho chuột còn khe và quả táo còn lá. Trên màn hình retina, đồ đạc từ 290 nghìn còn 170 nghìn tam giác khi nhìn cả văn phòng, từ 482 nghìn còn 200 nghìn khi phóng vào một bàn.

Zoom vào thì mọi model trong khung hình cùng lúc cần mức chi tiết hơn (góc nhìn trực giao nên ngưỡng zoom theo sai số của mọi model như nhau): mức 1 của cả văn phòng là 19 MB file và 71 triệu điểm ảnh texture. Dựng một mức tốn thời gian của luồng chính: giải nén lưới, chỉnh vật liệu, đưa texture lên GPU. Trước đây việc đó chạy ngay giữa lúc đang chụm ngón tay, nên zoom bị giật. Giờ `stage/stream.js` làm khác ở ba chỗ:

- **Đang di chuyển thì chỉ tải file.** Mỗi khung hình, streamer đo xem hình trượt bao nhiêu điểm ảnh so với khung trước (ba điểm trên sàn: giữa màn hình và cách nửa màn hình theo x, theo z). Trượt quá 0,75 điểm ảnh là đang di chuyển. File vẫn được tải, nhưng việc dựng chờ tới khi góc nhìn đứng yên 150 ms. Mức nào zoom đã đi qua trong lúc chờ, hoặc model đã ra khỏi màn hình, thì bỏ luôn, không giải nén; góc nhìn nào cần lại thì nó được yêu cầu lại.
- **Đứng yên thì mỗi 1/60 giây một việc.** Ở 60 khung hình/giây, mỗi khung hình chỉ một model được bắt đầu giải nén hoặc được hoàn tất, cộng với phần texture đưa lên GPU (khoảng 4 triệu điểm ảnh) như trước. Máy có khung hình dài hơn thì mỗi khung hình được vài việc (tối đa 6), để đồ đạc không tới chậm hơn.
- **Di chuyển lâu vẫn nét dần.** Di chuyển liên tục quá 1,5 giây (ví dụ camera bám theo một người) thì cứ 300 ms cho qua một khung hình có việc.

Sau khi đồ đạc chuyển hết sang lưới 4, zoom giật lại. Số tam giác không phải nguyên nhân chính (GPU dùng lại đỉnh gần như lưới cũ: mỗi đỉnh được tính 1,21 lần, trước là 1,17). Nguyên nhân là những việc bị làm lặp ở mỗi khung hình của cú zoom, nên bốn chỗ sau được làm khác:

- **Các mức của một model dùng chung vật thể và vật liệu.** Trước đây mỗi mức có vật thể và vật liệu riêng, nên lần đầu vẽ một mức là three.js dựng lại shader cho từng phần của từng model. Giờ một mức chỉ là các khối lưới (`parts` trong `stream.js`), được treo lên vật thể có sẵn (`slots`), không phải dựng shader. `studioMaterials` nhận `kept` (`finishes` của model) để các mức cùng mang đúng một vật liệu. Để lưới của mọi mức giống nhau về cấu tạo, UV bị bỏ ở những phần không cần (vật liệu studio không đọc UV); phần cắt hình (`alphaTest`) có ảnh riêng theo mức nên vẫn có vật thể riêng.
- **Vị trí các bản sao chỉ gửi lại khi thay đổi.** Trước đây chúng được gửi ở mỗi khung hình của cú zoom, nên `atRest` coi mọi món đồ là vừa đổi và làm mới toàn bộ. Giờ mỗi model có một số hiệu (`stamp`), chỉ tăng khi danh sách bản sao trong khung hình đổi, hoặc một chiếc ghế được đẩy đi.
- **Khung bóng đứng yên khi góc nhìn còn nằm trong nó** (`fitShadow`). Zoom vào không cần khung mới; zoom ra thì mở rộng dư 35 %, nên vài khung hình mới có một khung mới. Dừng 180 ms thì bóng nét lại như trước. Trước đây khung được căn lại, và cả bản đồ bóng được vẽ lại, ở mỗi khung hình.
- **Model ngoài màn hình được dựng shader sẵn.** Khi góc nhìn đứng yên và không còn gì đang tải, cứ 250 ms một model chưa từng vẽ được vẽ một khung hình ở đúng chỗ của nó, ngoài màn hình (`warmUp`), để lúc zoom ra hay kéo tới thì không khựng.

Dựng một mức cũng nhẹ hơn: số nguyên nén được đổi sang số thực bằng cách đọc thẳng mảng, và model nặng được chia thành nhiều lượt, khoảng 60 nghìn đỉnh một lượt. Zoom bằng chuột và touchpad đi theo thời gian chứ không theo số khung hình, nên tốc độ như nhau ở mọi tần số màn hình; các bước không đều của hai ngón tay được làm mịn (`zoomTo` trong `input.js`).

Ảnh của đồ đạc được giải nén ngoài luồng chính (`createImageBitmap` trong `parseGlb` của `office.js`, tuỳ chọn `bitmaps`), với cùng tuỳ chọn mà loader của three.js dùng nên từng texel giống hệt cách cũ. Cách cũ dùng thẻ `<img>`, và trình duyệt giải nén `<img>` trên luồng chính, đúng lúc ảnh được đo hay đưa lên GPU. Độ sáng trung bình của ảnh màu (để quyết định mặt tối có cần lớp hoàn thiện satin hay không) được đo từ một bản 8 điểm ảnh, cũng làm ngoài luồng chính; kết quả trùng với cách cũ ở cả 796 vật liệu của mọi mức. Ảnh đã giải nén chiếm bộ nhớ ngang với bản trên GPU, nên được đóng ngay khi GPU đã nhận. Cũng vì vậy, mức chi tiết hơn chỉ được dựng cho model đang nằm trong màn hình: mức đã dựng xong mà chưa kịp vẽ, nếu góc nhìn không còn cần, thì được giải phóng ngay chứ không giữ lại. Tuỳ chọn `bitmaps` chỉ dùng cho đồ đạc tải theo luồng (toàn WebP, không có hồ sơ màu): ảnh giải nén kiểu này bỏ qua hồ sơ màu, còn `<img>` trên WebGPU thì không, mà ảnh của vỏ phòng và nhân vật có hồ sơ màu. Safari trước bản 17 và Firefox trước bản 98 vẫn dùng `<img>`, như three.js.

Tia dò (tìm lưng ghế, mặt ghế, vật dưới một điểm) đi qua `stage/rays.js`, không gọi `Raycaster` của three.js: three thử mọi tam giác của mọi lưới mà tia đi qua hộp bao, nên một tia cạnh bàn giám đốc là hơn 80.000 phép thử, và tìm hướng của một chiếc ghế mất khoảng 0,1 giây. Danh sách ghế trống từng được tính lại ở mỗi lần gọi chừng nào đồ đạc còn đang tải (lúc mở app, và sau mỗi lần zoom), mỗi lần hơn một giây: đó là nguyên nhân app khựng từng giây. Giờ danh sách được nhớ, và mỗi tia nhanh hơn 30 đến 240 lần.

## Luật viết code

1. **Mỗi file một việc.** Dòng đầu là chú thích nói file đó dùng để làm gì. File quá dài, hoặc làm hai việc, thì tách ra.
2. **Import có tên, mỗi file một danh sách export ở cuối file.** Không `export default`, không đổi tên khi import.
3. **Mỗi biến dùng chung có đúng một chủ.** Module khai báo `let` là nơi duy nhất được gán nó. Module khác gọi hàm của chủ, ví dụ:
   - `setStage()`;
   - `select()` cho người đang chọn;
   - `thinkSoon()` cho lúc mọi người tính lại việc tiếp theo;
   - `runClockTo()`;
   - `ensureEngine()`.

   Biến kiểu object (`S`, `A`, `G`) thì đổi thuộc tính, không gán lại cả biến.
4. **Code chạy ngay khi nạp module** chỉ được dùng `lib/`, `team/`, `state.js` và khai báo của chính file đó. Phần còn lại đặt trong hàm. Như vậy thứ tự nạp module không làm hỏng gì.
5. **Không dựng HTML bằng chuỗi.** Không dùng `innerHTML`, `insertAdjacentHTML`, `eval`; dùng `h()` trong `lib/dom.js`. Báo cáo của team đi qua `ui/markdown.js`.
6. **Thêm hàm cho văn phòng 3D:** viết trong `stage/`, thêm vào `installApi()` ở `stage/api.js`, và thêm một bản không làm gì vào `stage/stub.js`.
7. **Biến toàn cục mới của trình duyệt** (ví dụ `IntersectionObserver`) phải thêm vào danh sách trong `eslint.config.mjs`.
8. **Chữ hiện cho người dùng viết tiếng Việt; chú thích trong code viết tiếng Anh.**
9. **Định dạng bằng Prettier** (`.prettierrc.json`), không chỉnh tay.
10. **Không sửa trong `vendor/three-r188dev-webgpu.min.js`.** Sửa three.js bằng một bản vá trong `vendor/patches/` rồi build lại.

## Sửa ở đâu

| Muốn | Sửa |
|---|---|
| Đổi lời dặn, vai trò một nhân viên | `team/roles.js` |
| Đổi tính cách, cách nói một nhân viên | `persona`, `voice` trong `team/team.js` (app gửi cho Claude qua `mannerOf` trong `agents/prompts.js`); nhân viên trong đoạn chat: mục "Tính cách và cách nói" ở `.claude/agents/` |
| Đổi cách Michael lập kế hoạch, rà soát | `agents/prompts.js` |
| Đổi quy trình (thêm bước, đổi thứ tự) | `agents/runner.js` |
| Thêm người vào team | `team/team.js`, `team/roles.js`; điểm neo `SEAT_`/`DESK_`/`MEET_` trong file 3D |
| Đổi tốc độ đi, độ nhún, pháo giấy… | `team/mechanics.js` (giá trị mặc định, giới hạn) |
| Đổi màu, chữ, khoảng cách giao diện | biến CSS trong `css/base.css`; từng vùng ở `css/layout.css`, `panel.css`, `controls.css`, `scene.css`, `dialogs.css`, `responsive.css` |
| Đổi hiệu ứng hình (AO, phản chiếu, khử răng cưa, chỉnh màu) | `stage/pipeline.js` |
| Đổi bóng, mặt trời | `stage/lighting.js` |
| Đổi các mức đồ hoạ | `stage/graphics.js` |
| Đổi nhân vật crewmate (động tác, chiều cao) | `blender/crew_clips.py`, `blender/export_crewmate.py`, rồi xuất lại `scene/crew.glb` (xem mục Nhân vật `.glb`) |
| Đổi cách chọn hoạt ảnh cho nhân vật `.glb` | `stage/gltf-characters.js` |
| Đổi cách gõ phím, cúi, chống xuyên bàn | `stage/reach.js`; kiểu gõ từng người ở `team/life.js` (`TYPING`) |
| Đổi dáng đi từng người | `team/life.js` (`WALKS`); cách phủ lên clip đi ở `stage/gltf-characters.js` (`gait`) |
| Đổi cảm xúc (ngủ gật, cáu, vươn vai…) | `stage/feelings.js`; độ hay xảy ra là quy luật "Cảm xúc" trong `team/mechanics.js` |
| Đổi cách tự học, điểm kinh nghiệm, cấp | `team/growth.js`, `agents/growth.js`; lời nhắc rút kinh nghiệm ở `agents/prompts.js` |
| Đổi cách kéo ghế, ngồi, đứng dậy, xoay ghế | `stage/chairs.js` |
| Đổi cách đi, né, ngồi | `stage/movement.js`, `stage/errands.js`, `stage/nav.js`, `stage/seating.js` |
| Thêm hiệu ứng trong văn phòng | `stage/effects.js` hoặc `stage/particles.js` |
| Thêm việc lúc rảnh, đổi điểm | `team/life.js`; cách chạy ở `stage/life.js`, chỗ nghỉ ở `stage/places.js` |
| Thêm phần mềm, trang web trên màn hình máy tính | `PROGRAMS` trong `stage/programs.js`; màn hình ở `stage/screens.js` |

## Đời sống văn phòng

Lúc không có việc, mỗi người tự sống như người trong game AAA. App dùng cách của Unreal (StateTree, Smart Objects) và The Sims (utility AI), viết lại bằng JavaScript trong `stage/life.js`. Unreal không chạy trong artifact được. Chi tiết và nguồn: `docs/hanh-vi-van-phong.md`.

- **Nhu cầu.** Mỗi người có năng lượng, căng thẳng và giao tiếp, từ 0 tới 1, lúc đầu mỗi người một khác.
  - Làm việc làm mệt và căng thẳng thêm. Họp tăng giao tiếp. Bước bị lỗi tăng căng thẳng, nộp xong thì giảm một chút.
  - Thẻ thông tin hiện ba thanh này. Mặt nhân vật cũng thể hiện: mệt thì mí nặng và ngáp, căng thẳng thì mí căng.
- **Chọn việc.** Người đang rảnh chấm điểm từng việc theo mức nó giúp nhu cầu lúc này, rồi chọn một trong hai việc điểm cao nhất. Điểm tăng nhanh hơn nhu cầu, nên nhu cầu gấp nhất thắng rõ. Việc vừa làm bị trừ điểm.
  - Ở bàn: xem lại việc vừa làm (thứ làm sau cùng vẫn mở trên màn hình; chưa làm gì thì không có việc này) hoặc ngồi tại bàn.
  - Đi ra ngoài: pha cà phê, nghỉ trước cửa sổ bên trái (hoặc trên sofa, nếu văn phòng có) khi căng thẳng, ăn nhẹ ở pantry, đọc sách ở kệ.
  - Căng thẳng trên 0,8 hoặc năng lượng dưới 0,15 thì bỏ việc ở bàn, đi nghỉ ngay.
- **Smart Object.** `stage/places.js` lấy chỗ nghỉ từ điểm neo `POI_` và các ghế, sofa không phải bàn hay ghế họp. Mỗi chỗ có loại (cà phê, nghỉ, pantry, đọc sách), theo tên và khu vực. Phải giữ chỗ trước khi đi, nên hai người không bao giờ đi tới cùng một ghế.
- **StateTree.** Mỗi việc đi qua các bước: đi tới, ở đó, về bàn. Có việc thật thì mọi việc khác dừng ngay, người đó về bàn làm việc. Việc thật là bước của một task, cuộc họp, hoặc lúc mang báo cáo. Ai bị đưa đi chỗ khác thì bỏ việc đang làm.
- **Nói chuyện.** Mỗi người được cho biết tính cách và cách nói của mình (`mannerOf` trong `prompts.js`) rồi tự tìm lời, nên nghe ra ai đang nói. Chữ trong bong bóng là nguyên văn lời agent, không có câu soạn sẵn: câu nói trong cuộc họp (`meeting.js`, hoặc bản ghi từ chat), và câu mở đầu của bài khi nộp việc hay đưa báo cáo (`sayOpening` trong `runner.js`). Câu dài thì để lâu hơn cho kịp đọc (`readMs`). Lúc rảnh không ai nói gì, và phòng họp chỉ có người khi có việc thật.
  - Nói thì miệng mấp máy theo chữ, người nghe quay sang nhìn.
- **Giới hạn.** Cùng lúc tối đa 3 người ra khỏi bàn, 2 người khi đang có task. Hai người không đứng dậy cùng một lúc. Tắt "Ra pantry, sofa khi rảnh" trong quy luật thì ai đang ngoài bàn về bàn hết.
- **Cảm xúc.** `stage/feelings.js` thỉnh thoảng cho một người một hành động, mỗi loại có thời gian chờ riêng (vài phút), cả văn phòng thì chờ ít nhất 25 giây giữa hai lần:
  - mệt thì vươn vai, rất mệt thì ngủ gật trên ghế rồi giật mình tỉnh;
  - bước bị lỗi hoặc quá căng thẳng thì cáu, đập bàn (bàn phím, chuột nảy lên) hoặc giậm chân; căng thẳng vừa thì thở dài;
  - xong việc thì xoay một vòng ghế; ngồi không thì nghịch xoay ghế.

  Quy luật "Cảm xúc" chỉnh độ hay xảy ra (0 là tắt). Người giỏi hơn ít cáu, ít thở dài hơn.
- **Tự học.** Mỗi người có điểm kinh nghiệm: xong một bước, được duyệt, làm đúng ngay lần đầu thì được cộng; phải sửa cũng được cộng ít. Đủ điểm thì lên cấp (Tập sự → Bậc thầy), văn phòng chúc mừng. Càng giỏi thì càng bình tĩnh (mệt và căng thẳng tăng chậm hơn) và gõ phím nhanh hơn.
  - Sau mỗi việc được duyệt, app hỏi Claude thêm một lần ngắn: từ góp ý sửa của bạn và báo cáo của Michael, rút ra tối đa một bài học cho mỗi người, về cách làm việc, không có số liệu, giá hay tên khách.
  - Bài học được lưu (tối đa 12 bài một người) và đưa vào lời nhắc của người đó lần sau; hướng dẫn của bạn luôn được ưu tiên. Xem và xoá bài học ở tab Team.
- **Màn hình.** `stage/screens.js` vẽ màn hình từng người, đúng thứ người đó đang làm:
  - mở phần mềm hay trang web: cửa sổ của chính nó (`programs.js`) với tên file, địa chỉ, từ khoá, hình thật; đang đọc hay lướt thì cuộn trang;
  - đang viết: đoạn chữ thật đang chạy ra, thanh trên là tên phần việc hoặc tên file;
  - nộp xong, lỗi, chờ duyệt: dải báo ở dưới;
  - rảnh: thứ làm sau cùng vẫn còn mở;
  - vắng, hoặc chưa làm gì: đồng hồ.

  Không có trang giả hay dòng giữ chỗ. Hình được trải thẳng lên mặt màn hình theo hướng nhìn từ ghế, nên không phụ thuộc UV của file văn phòng.

## Nhân vật `.glb`

`scene.json` ghi `"characters": { "*": "crew.glb" }` thì cả team dùng `crew.glb`; ghi thêm tên người (vd. `"CJ": "other.glb"`) thì người đó dùng file riêng. Mỗi file chỉ tải và đọc một lần dù nhiều người dùng chung. File được tải song song với văn phòng; người và thẻ tên ẩn cho tới khi model vào chỗ. Thiếu file thì chỉ còn thẻ tên, không báo lỗi; file hỏng thì báo. "Bỏ nhân vật đã thả" mặc lại model ban đầu cho cả team.

- **Tên hoạt ảnh.** `stage/gltf-characters.js` đọc tên clip: Idle, Walk, Sit, Typing, Talk, SitTalk, Wave, Cheer, SitCheer, SitDeep, SitDeepTalk, SitDeepCheer. Thiếu clip nào thì dùng clip gần nhất. Người đang ngồi không bao giờ chuyển sang clip đứng, vì như thế sẽ đứng lên giữa ghế. Clip được dời cho khoá đầu tiên nằm ở 0 giây, để vòng lặp không khựng một khung hình.
- **Ngồi.** Tới ghế, `seating.js` đo mặt ghế cao bao nhiêu và đệm còn dài bao nhiêu phía trước người. Người được hạ xuống đúng mặt ghế. Ghế thấp có đệm dài từ 25 cm trở lên (sofa, ghế bành) thì dùng clip SitDeep: duỗi chân trên đệm (crewmate ngồi thẳng lưng, vì ngả ra thì ba lô lún vào lưng tựa). Ghế bàn làm việc, ghế ăn thì ngồi thả chân.
- **Thông số trong file.** Phần `extras` của cảnh trong `.glb` có `height` (cao bao nhiêu mét), `walkSpeed` (clip đi bộ đi được bao nhiêu m/s khi chạy đúng tốc độ, đo từ bàn chân chạm sàn), `seat` (mông cao bao nhiêu khi ngồi, để hạ người xuống mặt ghế), `sitLift` (ngồi thì đầu cao thêm bao nhiêu, để nhãn tên nâng theo) và `bend` (0 tới 1: cúi, gật, vươn vai bằng bao nhiêu phần góc của người thường; crewmate là 0,5 vì cả thân là một khối). Thiếu thì app coi là người thật cao 1,62 m.
- **Mặt.** `extras.face` trong file ghi xương hàm (góc ngậm, góc há), mắt, mí trên và mí dưới (góc nhắm), và shape key của miệng. Crewmate không có hàm hay mắt: `face` của nó ghi `head` (xương xoay khi nhìn, ở đây là cả thân), `turn` (xoay tối đa 0,22 rad) và `moods` (shape key `SAD`, `ANGRY`: buồn khi mệt, căng thẳng, buồn ngủ; giận khi bực), cùng `eyeHeight`. `stage/face.js` chạy sau clip mỗi khung hình, theo từng lớp như mặt nhân vật trong game:
  - **Nói:** hàm há theo từng chữ trong bong bóng thoại. Chữ a, o há rộng; e, i há vừa; m, b, p ngậm. Hết nói thì ngậm.
  - **Chớp mắt:** nhịp theo tâm trạng, đôi khi chớp hai lần.
  - **Ánh nhìn:** nhìn người đang nói gần đó, màn hình của mình (đọc từng dòng), đường phía trước, đồng nghiệp hoặc bạn. Mắt giật nhẹ như mắt thật, đầu xoay theo một phần.
  - **Cảm xúc:** vui, tập trung, căng thẳng, mệt (thỉnh thoảng ngáp), ngạc nhiên khi có việc mới.
- **Gõ phím, không xuyên đồ.** `stage/reach.js` chạy sau clip mỗi khung hình khi người đang gõ ở bàn mình. Người cúi về phía bàn phím (gập ở ngực), hai tay đặt lên bàn phím bằng IK hai xương, các ngón gõ lần lượt. Mỗi 3 khung hình, vài trăm điểm trên da (bụng, ngực, đầu, tay) được đo với mặt bàn, mép bàn, bàn phím và mặt kính màn hình. Bụng chạm mép bàn thì người lùi trên ghế, ngực hoặc mặt chạm bàn hay màn hình thì cúi ít lại, tay chạm bàn thì nâng tay lên. Vị trí bàn phím, mép bàn, mặt bàn và mặt kính lấy từ `G.keys` (`office.js` → `fitScreens`). Bàn phím và chuột là model riêng, tách khỏi iMac và bộ Mac Studio (`blender/split_keyboards.cjs`), nằm cách mép bàn 6 cm; màn hình đứng sau bàn phím khoảng 30 cm (`blender/place_keyboards.py`).
- **Ghế xoay.** `stage/chairs.js` cho mỗi ghế xoay có bánh (ghế Embody, ghế văn phòng, ghế giám đốc) một chỗ nghỉ và độ lệch so với chỗ đó (kéo lùi bao nhiêu, xoay bao nhiêu):
  - **Ngồi xuống:** còn cách ghế 1,6 m, người chọn một kiểu kéo ghế (lùi 25 đến 50 cm, xoay tới nửa vòng) sao cho chỗ đứng trước ghế không vướng đồ, tường, người khác hay ghế người khác đang kéo. Tay với tay vịn gần nhất kéo ghế ra, người bước tới trước ghế, quay lưng lại, chống hai tay vịn ngồi xuống rồi lăn ghế vào bàn. Nếu có người sắp đi ngang qua chỗ ghế sẽ kéo ra hoặc chỗ mình sẽ đứng (vd. lối hẹp sau hàng ghế phòng họp), người ngồi đứng chờ họ đi qua rồi mới kéo ghế (tối đa 2,5 giây; không chờ khi chính mình đang chắn đường họ).
  - **Đứng dậy:** chống tay vịn đẩy ghế lùi và xoay về phía lối ra, đứng lên, một tay đẩy ghế vào khi bước đi. Phía sau không có chỗ thì ngồi chờ tối đa 3 giây, rồi vẫn ra (người đứng gần tự tránh).
  - **Nói chuyện:** ghế xoay người ngồi về phía người kia, lùi nhẹ cho khỏi vướng bàn, không xoay vào người ngồi cạnh.
  - **Người ngồi lên thì ghế xoay thẳng theo người.** Ghế ở bàn được đặt lệch ngẫu nhiên ±0,25 rad cho tự nhiên; người rời đi thì ghế về góc cũ.
  - **Ghế bốn chân kê ở bàn** (ghế ăn quanh bàn tròn, ghế gỗ ở bàn đá) cũng được kéo ra, ngồi, đẩy vào như vậy, vì khe giữa lưng ghế và mép bàn hẹp hơn thân người. Ghế loại này được kéo lùi tới 85 cm và xoay ra tối đa 1,4 rad (người bước vào từ phía ghế xoay ra, vì thân người dày hơn khe giữa ghế và bàn), không xoay theo người nói chuyện và không quay vòng.
  - **Ghế đứng cách bàn bao nhiêu** là do `seatfit.js` đo cho người đang ngồi (tối đa 22 cm): bụng to thì ghế đứng xa bàn hơn, không lăn sát vào rồi để bụng cắt qua mép bàn.
  - Người đi bộ được đẩy vòng qua ghế đang kéo ra, không đi xuyên.
  - **Chỗ đứng trước ghế** tính theo thân thật: lưng cách mép đệm 5 cm (lưng nhô ra sau nhiều hơn nửa bề ngang thân), và quanh chỗ đứng phải trống đủ cho tay và mặt khi xoay người. Kiểu kéo ghế nào để ghế nằm chắn giữa chỗ đứng và hướng người đi tới (hoặc hướng sẽ rời đi) thì chỉ được chọn khi không còn kiểu nào khác.
- **Lên ghế, xuống ghế.** Hông nhân vật thấp hơn mặt đệm (crewmate: mặt dưới thân cách sàn khoảng 16 cm, đệm cao 45 đến 50 cm), nên "ngồi xuống" thật ra là nhảy lên ghế. Trước đây người hạ thẳng xuống tại chỗ ngồi: thân đi xuyên mép đệm, giày lún vào đệm, và với ghế bành, sofa thì người đi thẳng vào trong ghế rồi lúc rời đi lại bước xuyên lưng tựa (9 đến 24 m đường cắt giữa da và đồ ở khung hình xấu nhất). Nay:
  - **Lên trước, lùi sau.** Trong lúc ngồi xuống, người đứng trước ghế một khoảng bằng `standOff × (1 − onto(độ ngồi))` (`chairs.js`: `onto` là đường cong mềm từ 0,3 tới 0,9). Mỗi khung hình `seatfit.js` (`fitHop`) nâng thân đúng bằng mức cần để mặt dưới thân và giày nằm trên mặt đệm và trên mép đệm mà chúng sắp vượt qua. Đứng dậy là đúng cú nhảy đó theo chiều ngược lại. Độ ngồi đổi tối đa 2,2 đơn vị mỗi giây để cú nhảy kịp diễn ra.
  - **Ghế không dời được** (`perch.js`): còn cách ghế 1,6 m, đường đi được đổi sang một chỗ đứng trên sàn trước ghế. Chỗ đứng được tìm từ mép đệm ra (5 đến 32 cm), lệch sang hai bên tới 48 cm khi có bàn trà chắn, và phải cách mọi món đồ khác một bề ngang thân kể cả tay. Tới nơi người quay lưng về ghế rồi nhảy lên. Khi rời ghế, người nhảy xuống chỗ đứng đó và đường đi được tính lại từ đó. Ghế nào không có chỗ đứng phía trước (ghế kê sát bàn) thì vẫn ngồi theo cách cũ.
  - **Tay** chỉ với tới tay vịn chừng nào đường từ vai tới đó không xuyên qua chính chiếc ghế (`chairs.js`: `grip`). Ghế không có tay vịn thì tay chống lên mép đệm: `armsOf` thả ba tia dò từ trên xuống (giữa đệm và hai chỗ tay vịn sẽ nằm) để biết ghế có tay vịn hay không, mỗi ghế một lần.
  - Phần còn lại: lần đầu một thân hình to ngồi lên một kiểu ghế, vai có thể chạm lưng ghế trong khoảng 0,1 giây lúc vừa đáp xuống, trước khi phép chỉnh "ngồi vừa ghế" kịp có số đo (các lần sau dùng lại số đo cũ). Ở lối hẹp hơn thân người (giữa sofa và bàn trà), tay vẫn quẹt nhẹ vào đồ.
- **Ngồi vừa ghế.** `stage/seatfit.js` giữ cho da người ngồi không cắt qua ghế, tay vịn hay bàn. Trước đây mỗi người ngồi ở bàn có 3 đến 17 m đường cắt giữa da và đồ (giày lún vào đệm, tay vịn xuyên hông, bụng trong bàn); nay ở bàn làm việc là 0 cm, và thân không bị bóp méo để đạt được điều đó.
  - **Lòng ghế.** Mỗi chỗ ngồi được đo một lần bằng tia dò vào khối thế thân của đồ: mặt đệm cao bao nhiêu ở từng ô, mặt lưng tựa ở đâu, mặt trong của hai tay vịn, và mép bàn phía trước theo chiều cao. Ghế bị dời thì đo lại.
  - **Điểm trên da.** Với mỗi thân hình, app chọn một lần vài trăm tới hơn một nghìn đỉnh lưới theo hình dạng: mặt dưới thân, lưng, cả mặt trước thân và đầu (kính mũ crewmate nhô ra ngang bụng), hai bên sườn, hai chân. Mỗi ô chỉ giữ điểm nhô ra xa nhất theo hướng nó sẽ chạm đồ; ô mặt trước nhỏ 2 cm vì mặt bàn chỉ dày 3 cm. Điểm được nhớ theo xương nên mỗi lần đo chỉ là vài phép nhân ma trận.
  - **Chỉnh.** So điểm da với lòng ghế rồi chỉnh theo thứ tự: nâng người lên mặt đệm, dời tới lui giữa lưng tựa và mép bàn, nhấc đùi cho giày khỏi lún vào mép đệm, canh giữa hai tay vịn (tối đa 12 cm). Giày được kê cao hơn mặt đệm 1,6 cm, hông 0,6 cm. Ở bàn, phần còn thiếu được bù bằng cách để ghế đứng xa bàn hơn (`chairs.js`) và giới hạn độ chồm tới khi gõ phím (`reach.js`). Dời ngang ra xa tay vịn thì làm ngay, dù chỉ 1 mm (vùng chết chỉ áp cho việc dời về giữa): trước đây thiếu 1 mm là người bị nâng hẳn 4 cm lên tay vịn. Khoảng chừa giữa da và tay vịn là 1,2 cm. Ở mép bàn, điểm trên cẳng chân được so với hàng tia gần hơn (các điểm khác so với hàng xa hơn), nên mặt trên cẳng chân không lẹm lên thanh ngang dưới mặt bàn nâng; ghế vì vậy đứng xa bàn thêm khoảng 1 cm.
  - **Không bóp méo.** Thân crewmate là một khối tròn rộng 49 cm (Minion trước đó: 53 và 77 cm), trong khi lòng ghế giữa hai tay vịn của ghế văn phòng chỉ 44 cm. Bản trước ép hẹp thân tới 15% và thu vai vào cho lọt, nên nhân vật trông méo. Nay thân luôn được vẽ đúng tỉ lệ (ba trục cùng một hệ số), và thay vào đó app làm ba việc theo nguyên tắc nhân trắc: ghế phải vừa người, không phải người vừa ghế.
  - **Ghế văn phòng không tay vịn.** Hai kiểu ghế ở bàn làm việc và bàn họp (Embody trắng, ghế của bạn) được dựng không có tay vịn: `blender/stream_lods.cjs` cắt các phần đó khỏi lưới ở cả 4 mức theo mục `cut` của model trong `stream.json` (hộp của từng phần liền khối phía +x, phía kia lấy đối xứng). Người ngồi nằm trên mặt đệm, không phải ngồi vắt lên tay vịn.
  - **Chỉ ngồi ghế vừa người.** Model ghế nào có tay vịn hẹp thì ghi `fits` trong `stream.json`: nửa bề ngang của thân rộng nhất ngồi lọt giữa hai tay vịn (ghế Esra, ghế accent và ghế ăn 0,24 m; ghế không ghi thì ai cũng ngồi được). `suits(c, s)` đo nửa bề ngang thân của từng người một lần rồi so với số đó, và `placeFor` (`life.js`) chỉ giao chỗ nghỉ có ghế vừa người. Kết quả: không ai ngồi ghế Esra, ghế accent (chúng là đồ trang trí) và ghế ăn (crewmate rộng 49 cm, lòng ghế ăn hẹp hơn: ngồi thử thì vắt trên tay vịn cao 12 cm); ở khu ăn uống mọi người ngồi ghế gỗ hoặc đứng ở quầy, sofa thì ai cũng ngồi được. Số `fits` được `sit-test` kiểm lại bằng cách cho người ngồi thật: ai được giao ghế thì mặt dưới thân phải nằm cách mặt đệm không quá 6 cm.
  - **Lưới an toàn.** Nếu một người vẫn bị đặt lên ghế hẹp hơn thân (test đặt thẳng, hoặc model ghế mới chưa ghi `fits`), thân được nâng lên trên tay vịn tối đa 26 cm thay vì để tay vịn xuyên qua hông. Trông không đẹp (ngồi vắt trên tay vịn), nên đó chỉ là phương án cuối.
  - **Không giật.** Mỗi giá trị có vùng chết 1,2 cm và được làm mượt (vào 10 lần/giây, ra 4 lần/giây), nên người không nhấp nhô theo nhịp thở hay nhịp gõ. Việc canh giữa hai tay vịn và khoảng ghế đứng cách bàn lấy theo mức lớn nhất vừa đo gần đây (mờ dần 5 mm mỗi giây), nên người và ghế không nhích qua nhích lại theo nhịp đung đưa của tư thế. Khi đã ngồi yên, cú nhảy lên ghế (`fitHop`) không còn tác động, chỉ còn phép chỉnh đã làm mượt.
  - **Rẻ.** Lúc đang ngồi xuống thì đo cách khung hình; tư thế đổi thì 120 ms một lần; ngồi yên thì giãn dần tới 480 ms. Mỗi lần đo khoảng 0,25 ms.
  - **Ghế bành, sofa** không dời được, nên người được cân giữa lưng tựa và bàn trà phía trước.
- **Bề ngang thân.** App đo bề ngang thân từ mọi đỉnh lưới mà xương của thân giữ, không tính tay và chân (chúng đung đưa), lấy phân vị 97 % theo chiều ngang. Trước đây chỉ tính đỉnh của hông, cột sống, cổ và đầu, cứ ba đỉnh lấy một: thân crewmate phần lớn thuộc xương HeadTop và nửa dưới ba lô thuộc hông, nên mẫu chỉ còn vài chục đỉnh gần giữa lưng và đo hụt 2,5 cm (test vật lý bắt được hai người đứng sát 0,32 m). Hai người được coi là va nhau khi đứng gần hơn tổng hai bề ngang, nên thân to giữ khoảng cách xa hơn thân nhỏ.
- **Màu riêng từng người.** Vật liệu tên có `uniform` (hoặc `shirt`, `body color`, `cloth`…) được tô màu của người đó. Với crewmate đó là cả thân (`BodyColor`).
- **Lớp phủ bóng.** File crewmate có thân là vân da thuộc, nhám khắp nơi, nên dưới ánh sáng dịu của văn phòng trông như đất sét lì. `coated()` trong `gltf-characters.js` đổi hai vật liệu theo tên sang vật liệu có clear coat, giữ nguyên màu, vân, bản đồ độ nhám: thân (`BodyColor`) có lớp phủ mỏng (0,55, nhám 0,32) nên đỉnh đầu bắt sáng mềm; kính mũ (`Visor`) có lớp phủ cứng (1, nhám 0,05) và nhận phản chiếu mạnh hơn (×1,6). Các model khác giữ vật liệu như file.
- **Cân bằng sáng** (`lookFor` trong `lighting.js`, văn phòng đồ thật): ánh sáng bầu trời và probe đã giảm (hemi 0,55 → 0,33, probe 0,85 → 0,64, fill 0,25 → 0,15), nắng tăng (2,6 → 3). Ánh sáng đều từ mọi phía làm người và đồ đạc phẳng; so trên cùng một khung hình, giờ thân crewmate rõ khối, màu đậm hơn một chút, còn sàn và tường (ánh sáng nướng sẵn) gần như không đổi (lệch 1–2/255). Giảm bầu trời thêm nữa thì phòng xỉn màu.
- **Xuất lại `crew.glb`** từ file `.blend` của crewmate (BlenderKit). Mở file với script trong file bị tắt (`--disable-autoexec`):

```bash
blender -b --factory-startup --disable-autoexec amongus.blend --python-exit-code 1 --python blender/export_crewmate.py -- app/scene/crew.glb --report crew.json
```

  Script đổi tên xương sang tên mixamo mà app đọc (thân là `Spine`, chậu hông là `Hips`), thêm xương chân và cánh tay vô hình (vai và khuỷu nằm trong thân), áp Subdivision ở mức 1 (model dựng ở mức 2; 2.080 mặt tứ giác) mà vẫn giữ shape key, xoá hai găng tay nổi của model (crewmate không có tay; xương tay còn nhưng không mang lưới), kiểm tra lưới còn lại là một khối kín toàn mặt tứ giác, gộp vật liệu da thành `BodyColor`, rồi làm đều trọng số quanh nếp gấp đùi và bụng (dải từ sát đế giày tới bụng, 500 vòng) để lúc ngồi, kể cả khi app cúi và xoay thân thêm, lưới không gập ngược, và chuyển dần trọng số nửa dưới ba lô sang hông (đáy ba lô đi theo hông khi thân ngả ra sau). Kiểm tra gập: mọi khung hình của mọi clip, cứ 4 khung chồng thêm các kiểu cúi, ngả, xoay của app (đi bộ thử cả kiểu của lúc đứng).

  Clip viết bằng code trong `blender/crew_clips.py` (dùng IK và cách ghi clip của `blender/minion_clips.py`). Đi bộ: chân gần như thẳng, lắc thân; độ cao hông được chọn sao cho gối không gập quá 20° (gập nhiều hơn thì lưới chân gãy), chân trụ trượt dưới 3 mm. Ngồi: chân duỗi thẳng ra trước, không dạng, để đùi không chạm tay vịn.

  Script tự kiểm tra trước khi xuất, ghi kết quả vào `--report`:
  - mọi khung hình của mọi clip: không mặt lưới nào gập ngược so với mặt bên cạnh (gãy lưới), kể cả khi app cộng thêm cúi, xoay thân lúc nhìn;
  - tay không lọt vào thân: tay nào lọt thì được xoay ra ở vai vừa đủ, làm mượt qua các khung hình lân cận.

  Crewmate cao 0,92 m: đủ thấp để thân lọt giữa hai tay vịn ghế, đủ cao để kính mũ nhìn qua mặt bàn.
- **Bản quyền.** Crewmate là nhân vật có bản quyền (Among Us, Innersloth) và mô hình tải từ BlenderKit (có trả phí). `*.glb` nằm trong `.gitignore`: `crew.glb` chỉ đăng làm asset của artifact riêng tư, không đẩy lên repo công khai. Script Minion cũ (`export_minion.py`) đã bỏ; `minion_clips.py` còn giữ vì `crew_clips.py` dùng lại.

## three.js

- `vendor/three-r188dev-webgpu.min.js` được build từ three.js nhánh dev, commit 92d35b8, gồm đúng những gì app dùng (`vendor/build/entry.js`).
- Bản vá `vendor/patches/traa-stillness.patch` thêm cho TRAA hai uniform, `stillness` và `stillGamma`. Khi camera đứng yên, điểm ảnh không chuyển động giữ lại nhiều lịch sử hơn, nên chi tiết nhỏ ít nhấp nháy.
- Bản vá `vendor/patches/taau-still-sharp.patch` làm điều tương tự cho TAAU, và khi đứng yên thì chỉ lấy mẫu nằm sát điểm ảnh, nên hình nét dần tới mức của màn hình (những khung hình đầu sau khi dừng được tính nặng hơn, nên nét lại sớm hơn khoảng một phần tư); điểm ảnh vừa lộ ra thì không giữ lịch sử, nên người đi không để lại vệt. Ảnh lịch sử được đổi chỗ với ảnh vừa vẽ chứ không chép (như bản r188 chính thức), bớt một lần chép ảnh cỡ cả màn hình ở mỗi khung hình. Đã thử thay cả thư viện bằng bản r188 chính thức (12/2026): xử lý mỗi khung hình chậm hơn khoảng 10 % ở WebGL 2, ngang ở WebGPU, còn bộ lọc mới của nó làm viền màn hình bị đứt nét, nên vẫn dùng bản dev này.
- Cả hai bản vá trên còn đọc kênh thứ ba của đích `velocity`: phần tối thiểu của khung hình mới mà điểm ảnh phải nhận. Vật liệu có `freshNode` ghi vào đó, vật liệu khác ghi 0. Không có nó thì hình cũ trên một màn hình còn hiện chồng lên hình mới khoảng nửa giây, vì màn hình không chuyển động nên không có gì báo là hình đã đổi; vạch sáng chạy trên sàn cũng kéo đuôi nhoè và để lại vệt màu trên đường. Thêm vật nào đứng yên mà bề mặt đổi hình thì đặt `freshNode` cho nó (`stage/fresh.js`).
- Bản vá `vendor/patches/taa-borders.patch` (và một dòng trong mỗi bản vá TRAA, TAAU) giữ cho bước cộng dồn không đọc ra ngoài mép ảnh. Điểm nằm ngoài đọc ra số 0, nên ở hàng ngoài cùng khoảng màu cho phép quá rộng và khung hình cũ còn sót lại thành chấm khi phóng to hay xoay. Ngoài mép thì lấy điểm sát mép.
- Bản vá `vendor/patches/texture-bias.patch` cho phép một lượt vẽ dịch mức chi tiết của mọi texture trong lượt đó, qua `getTextureBias` trong context của lượt vẽ. Texture tự đặt mức chi tiết, cube map và texture bóng thì không đổi.
- Build lại (cần Node, tải esbuild qua npx). Script tự áp các bản vá rồi ghi đè file vendor:

```bash
git clone https://github.com/mrdoob/three.js && git -C three.js checkout 92d35b8
```

```bash
sh app/vendor/build/build.sh three.js
```

## Kiểm tra

| Lệnh | Kiểm tra gì | Thời gian |
|---|---|---|
| `node app/test/structure-test.cjs` | Luật tầng, import/export, chú thích đầu file, stub đủ hàm, file CSS đã nối | 1 giây |
| `cd app && npx eslint@9 js` | Tên chưa khai báo, gán vào import, biến thừa, đọc trước khi khai báo | vài giây |
| `cd app && npx prettier@3 --check "js/**/*.js" "css/*.css"` | Định dạng | vài giây |
| `node app/test/ui-test.cjs` | Cả quy trình trên giao diện, dùng Claude giả (`mock-runtime.js`): giao việc, họp, làm, duyệt, sửa, giao thẳng, thẻ, tab, phím, tải lại | 3–6 phút |
| `node app/test/input-test.cjs` | Touchpad và chuột bằng sự kiện giả lập: chụm phóng to tại con trỏ, hai ngón xoay và nghiêng trong giới hạn, Shift + hai ngón và kéo chuột phải di chuyển, kéo chuột trái xoay, bánh xe chuột, sự kiện gesture của Safari | 1–2 phút |
| `node app/test/shadow-test.cjs` | Khung bóng phủ hết màn hình ở mọi góc, khi zoom và kéo; kéo camera thì bóng không trườn (người bị ẩn và đứng yên, `G.still`, để ghế họ ngồi không nhích giữa hai lần chụp) | 3–5 phút |
| `node app/test/engine-test.cjs` | 3 mức đồ hoạ × 2 độ phân giải, NaN, vùng đen, vật lý, quy luật, chỗ nghỉ | 15–25 phút |
| `node app/test/shading-audit.cjs` | Nhấp nháy, độ hạt khi camera đứng yên | khoảng 40 phút |
| `node app/test/auto-test.cjs` | Chế độ đồ hoạ Tự động quyết định đúng: 27 trường hợp với các máy giả định (mỗi máy là thời gian khung hình ở từng bậc), ví dụ máy giữ 60 FPS thì leo lên, GPU hụt nhịp màn hình thì hạ tới khi đủ 60, trình duyệt giới hạn 30 FPS thì giữ nguyên hình, khung hình khựng vì đồ đạc đang tải thì không bị hạ bậc. Không đo máy thật | dưới 1 phút |
| `node app/test/rays-test.cjs` | Tia dò nhanh (`rays.js`) cho đúng kết quả của `Raycaster` three.js trên văn phòng thật: hơn 12.000 tia (quanh mọi ghế, ngẫu nhiên khắp phòng, quanh một ghế vừa bị dời, vào các lưới tự dựng thuộc những loại văn phòng không có), cùng vật, cùng khoảng cách tới chữ số cuối. Danh sách ghế trống không bị tính lại khi đồ đạc chi tiết hơn đang tải | khoảng 1 phút |
| `node app/test/sit-test.cjs` | Ngồi trên ghế, không lún vào ghế, trên văn phòng thật: đo độ dài đường cắt giữa từng tam giác da của người ngồi và từng tam giác đồ đạc quanh họ (không tính bàn tay, vì tay đặt lên bàn). Mọi người ở bàn mình chỉ được chạm nhẹ (dưới 30 cm đường cắt; trước đây 3 đến 17 m; hiện là 0 cm) và các giá trị chỉnh nằm trong giới hạn; ở mọi chỗ ngồi được đo, thân phải được vẽ đúng tỉ lệ (không ép hẹp) và mặt dưới thân nằm cách mặt đệm không quá 6 cm (không ngồi vắt trên tay vịn); ngồi yên thì thân không nhảy quá 12 mm trong một khung hình (đã trừ động tác rướn tới bàn phím); hai người thân kiểu A đi tới bàn ăn kéo ghế ra, ngồi, ghế không xoay dưới người và đứng cách bàn, rời đi thì ghế về chỗ; bảng "ghế vừa ai" in `fits` của từng kiểu ghế và những người nó hợp, và xin chỗ nghỉ 12 lần cho mỗi người, mỗi loại chỗ, không lần nào được giao ghế không vừa; một người mỗi kiểu thân đi tới ghế gỗ đọc sách, ngồi, rời đi; mọi ghế trống có lưng tựa đều được ngồi đúng hướng ghế. Lên ghế và xuống ghế được đo từng khung hình (ghế ăn, ghế gỗ, sofa): không khung hình nào quá 7 m đường cắt (đi thẳng vào ghế rồi ngồi xuống bên trong nó là 9 đến 24 m; hiện tệ nhất là 1,7 m trong một khoảnh khắc khi thân kiểu B nhảy lên sofa), người đi tới sofa phải đứng trước ghế rồi mới ngồi, và ngồi xong thì chỉ chạm nhẹ như người được đặt sẵn lên ghế | khoảng 4 phút |
| `node app/test/stream-test.cjs` | Zoom không làm giật: trong lúc góc nhìn di chuyển không ảnh nào được giải nén, không texture nào lên GPU, không mức chi tiết hơn nào được vẽ, còn file vẫn được tải; đứng yên thì mọi thứ tới nơi, ở 60 khung hình/giây mỗi khung hình tối đa một model được dựng; mức mà zoom đã đi qua bị bỏ, không giải nén; góc nhìn đi chỗ khác trước khi đứng yên thì file đang chờ cũng bị bỏ, quay lại thì được tải lại; di chuyển lâu thì việc nhỏ giọt cách nhau ít nhất 300 ms. Trên app đang chạy: mức chi tiết hơn tới nơi và không ảnh đã giải nén nào còn nằm trong bộ nhớ | khoảng 2 phút |
| `node app/test/webgpu-test.cjs` | App chạy trên backend WebGPU thật (các test khác chạy WebGL 2, là đường dự phòng): cả 3 mức đồ hoạ rồi từ Low quay lại Medium, không lỗi hay cảnh báo nào ở console, khung hình không trống, không đen | 3–4 phút |

Sửa code thì ít nhất chạy `structure-test` và `eslint`. Sửa giao diện hay quy trình thì chạy thêm `ui-test`. Sửa chuột, touchpad hay phím điều khiển góc nhìn thì chạy `input-test`. Sửa phần 3D thì chạy `engine-test` và `webgpu-test` (trình duyệt hiện nay chạy WebGPU; chỉ `webgpu-test` chạy đường đó). Sửa `graphics.js` (bậc thang Tự động) thì chạy `auto-test`. Sửa `rays.js`, `seating.js` hay `places.js` thì chạy `rays-test` và `engine-test`. Sửa `seatfit.js`, `chairs.js`, `reach.js` hay cách chọn hướng ngồi thì chạy `sit-test` và `engine-test`. Sửa `stream.js` hay `parseGlb` thì chạy `stream-test` và `engine-test`. Sửa bóng hay khử răng cưa thì chạy `shadow-test` và `shading-audit`. Các bài test 3D cần Playwright và bộ văn phòng tải theo luồng (xem README).
