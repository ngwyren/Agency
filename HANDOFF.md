# Bàn giao văn phòng 3D

## Bàn giao cho chat Ngwyren Lab (01/01/2027)

Chủ dự án chuyển mọi việc từ chat "Agency" sang chat Ngwyren Lab. Phần này là tình trạng và các luật mới nhất; chỗ nào khác với phần
bên dưới thì theo phần này.

**Kho này chính là kho `ngwyren/Agency` đã đổi tên, không phải bản sao. Đừng xóa.** Chủ dự án chọn giữ kho công khai.

### Đang ở đâu

- **Văn phòng 3D:** lượt tối ưu mới nhất ở commit `884aadb`, đã có trong app trên Claude. Đồ nhỏ dùng lưới nhẹ hơn khi nhìn xa: nhìn cả phòng
  giảm từ 290 xuống 170 nghìn tam giác, mức Medium nhẹ hơn khoảng 5 % mỗi khung hình, mức Low không đổi. Đo trên máy không có card đồ
  họa, chưa xem trên màn hình thật, không chạy bộ test. Không còn việc đồ họa nào dở dang.
- **Tên app:** Ngwyren Lab, cả trong code (commit `3de490a`) và trong app đang chạy trên Claude (artifact "Ngwyren Lab", trước đây tên
  "Agency"). Các artifact khác còn tên "Agency" là bản cũ, không dùng.
- **Video:** chủ dự án đã nói "k làm video nữa". S001 đã bỏ; S003 đã duyệt nhưng dừng, không đăng. Đừng tự làm tiếp. Việc S002 thuộc một
  phiên khác, bảng tiến độ trong app đang hiện việc đó.
- **File không có trên kho:** model 3D, video, giọng đọc, ảnh bìa. Chúng nằm trong `Ngwyren-Lab-Agency.zip` mà chủ dự án đã nhận. Kiểm tra
  chúng đã có đủ trên máy chưa: `app/scene/crew-office.glb` và 95 file trong `app/scene/stream/`. Thiếu thì lấy từ file zip, hỏi chủ dự
  án nếu không thấy. Cách kiểm tra cả gói ghi trong `BAN-GIAO.md` đi kèm (file riêng tư, không đưa lên kho).

### Luật chủ dự án đã đặt

Thiết kế:
- "Văn phòng 3D isometric, nền trắng; Phong cách stylized, liquid glass, xanh cobalt; Nhân vật trắng, mỗi người có kính khác màu; Animation đi
  bộ và chạy lạch bạch; Bảng tên kính trong suốt; Grid đồng đều, nhân vật di chuyển theo line; Vạch sáng xanh và cam chạy dọc đường dẫn;
  Không có ghế, cây, máy nước và chai nước trên bàn."
- "Không tự thiết kế lại giao diện hoặc thay đổi art style." Không thêm nút, khung hay chữ mới vào app. Việc được giao trong chat.
- Đã bỏ và không đưa lại: máy in, tủ sách, tủ thấp, đồ trên bàn họp, camera trên tivi phòng họp. Nửa phòng bên phải để trống.
- Đồ nội thất giữ lưới tứ giác và giữ nguyên hình gốc. Ưu tiên mượt, không giật: "đẹp nét mà nhẹ là đc".
- Đường cong của bong bóng chat giữ nguyên: `cubic-bezier(0.45, 0, 0.25, 1)`.

Nội dung trong app:
- Màn hình của mỗi nhân vật hiện đúng việc đang làm thật, kể cả trang web đang mở. Lời thoại là nguyên văn câu agent nói.
- Họp dài đúng bằng lúc agent suy nghĩ, không có cuộc họp soạn sẵn.

Cách làm việc:
- Trả lời bằng tiếng Việt, ngắn. Nói thật cái gì đã kiểm và chưa kiểm.
- Không tự chạy các bộ test của app ("không chạy test nữa"). Chỉ chụp hình kiểm tra, đo nhỏ và chạy `node app/test/structure-test.cjs`.
- Làm xong và kiểm xong thì cập nhật luôn lên app.
- Không tự đăng, gửi email, trả lời bình luận hay chi tiền. Hỏi trước khi xóa.
- "Không đưa các file 3D có bản quyền lên GitHub công khai." Gồm `.blend`, `.glb`, ảnh trong `scene/`, hình Adobe Stock và ảnh chụp trang web
  của người khác; video cũng vậy. Các file này đã nằm trong `.gitignore`, đừng dùng `git add -f`. App cũng giữ riêng tư vì có model
  trả phí và nhân vật Among Us.
- Nội dung mới trong `workspace/` chỉ đẩy lên khi chủ dự án đồng ý.

### Cập nhật app trên Claude

Lấy số phiên bản đang chạy trước, chỉ gửi các file đã sửa, xong thì so mã từng file. Không đè các file này của bản đang chạy bằng bản trong
kho: `index.html`, `ARCHITECTURE.md`, `js/state.js`, `scene/scene.json`, `scene/stream.json`. Hai file JSON của bản đang chạy trỏ tới các
model đã tải lên app; đè là mất cảnh 3D. Cần đổi chữ trong `index.html` (như tên app) thì sửa đúng chỗ đó trên bản đang chạy.

### Việc còn lại

- [x] Xác nhận file 3D và video đã có đủ trên máy của chủ dự án (105 file, xem nhật ký).
- [x] Đổi tên Ngwyren Lab trên app đang chạy (01/01/2027).
- [ ] Máy Windows có tác vụ `update-ngwyren-studio`, 12 tiếng một lần, kéo code từ địa chỉ cũ. Địa chỉ cũ hiện tự chuyển sang tên mới, nhưng
      nên đổi hẳn. Đừng tạo kho mới tên `Agency`, vì như vậy đường chuyển sẽ mất.
- [ ] Bản code trên máy Windows có ba file sửa dở chưa đẩy lên (thấy lúc 30/12/2026): `app/js/stage/studio-routes.js`,
      `app/scene/stream.json`, `blender/layout_studio.py`. Hỏi chủ dự án giữ hay bỏ.

---

## Studio làm việc đứng

Mã nguồn ở `app/`. Đọc `app/ARCHITECTURE.md` trước khi sửa. Bản đang dùng có `standing: true`, `look: "cobalt"`, 8 nhân vật và 56 vật dụng thuộc 28 mẫu. Sàn trắng, bàn làm việc đứng, kính nhân vật khác màu, thẻ tên trong và vạch sáng chạy theo tuyến. Đã bỏ ghế, cây, cây nước cạnh cửa sổ và chai nước trên bàn CJ.

### Mở đúng cảnh trong Claude

1. Dùng nhánh `main`. Nếu đã có bản sao trên máy, chạy `git switch main` rồi `git pull --ff-only origin main`. Giải nén **`Agency-Claude-3D.zip` ở thư mục gốc của repo**. Gói riêng chứa `app/scene/crew-office.glb`, các mức chi tiết và hai bản đồ ánh sáng trong `app/scene/stream/`, cùng năm ảnh cho Blender. Gói này không ghi đè mã nguồn hay JSON. Giữ các tệp nhị phân ngoài repo công khai.
2. Từ gốc repo chạy `python -m http.server 8766 --bind 127.0.0.1 --directory app`, rồi mở <http://127.0.0.1:8766/>. Bấm **0** để xem toàn phòng. Kiểm tra bàn CJ và góc cửa sổ bên phải đều đã bỏ bình nước.
3. Khi cập nhật artifact riêng của Claude, dùng nội dung `app/` và các tệp 3D đi kèm. Nếu lưu tệp lớn dưới dạng asset, ánh xạ đúng tên tệp vào `urls` trong `scene.json` cho nhân vật và `stream.json` cho nội thất. Dùng tên mới `crew-office.glb` và `studio-shell.glb`. Không chép đè hai JSON từ bộ gốc.
4. Chạy `node app/test/structure-test.cjs`. Khi có Playwright và gói 3D, chạy thêm `node app/test/sit-test.cjs` và `node app/test/engine-test.cjs`. Quy trình dựng lại được mô tả ở mục “Bản studio làm việc đứng” trong README.

Nhân vật: app không còn linh vật dựng bằng code (`characters.js` chỉ giữ khung vô hình cho chuyển động). `crew-office.glb` tải song song với văn phòng, người và thẻ tên ẩn tới khi model vào chỗ (`Stage.holdPeople`). Artifact chỉ còn 116 asset mà `scene.json` và `stream.json` đang trỏ tới; các asset của bản cũ đã xoá. Các file cũ trong `blender/` (bản dựng v1–v3, `export_minion.py`, bản xem web `office-model.json`) cũng đã xoá khỏi repo, còn trong lịch sử git.

Đường đi và ánh sáng dùng chung hình học trong `app/js/stage/studio-routes.js`. Màu và hiệu ứng nằm trong `studio.js` và `studio-art.js`. Khi đổi nội thất, giữ `blender/layout_studio.py` đồng bộ với `app/scene/stream.json`.

---

## Ghi chú cũ cho bản có ghế

Các ghi chú bên dưới mô tả bản trước khi chuyển sang văn phòng đứng. Chỉ dùng để tra cứu nguồn model và lịch sử xử lý lỗi.

## Bối cảnh cần biết

- App chạy dưới dạng artifact riêng tư trong Claude ("Ngwyren Lab"). Repo này chỉ giữ mã nguồn. Muốn bản sửa hiện trong artifact
  thì phải có một phiên Claude cập nhật artifact; đẩy lên repo thôi là chưa đủ.
- Repo **công khai**. Không commit `.blend`, `.glb`, `.zip`, ảnh tài nguyên, nội dung BlenderKit hay dữ liệu kinh doanh
  (`workspace/`). `.gitignore` đã chặn phần lớn.
- Nhân vật crewmate lấy từ một model Among Us trên BlenderKit (thương hiệu của Innersloth; dự án thử cá nhân, không thương
  mại). File gốc `.blend` và `crew.glb` **không có trong repo**. Muốn xuất lại thì cần tải lại model đó từ BlenderKit bằng tài
  khoản của chủ repo. Lệnh xuất (Blender 5.x, chạy ở chế độ nền):

  ```bash
  blender -b --factory-startup --disable-autoexec amongus.blend --python-exit-code 1 -P blender/export_crewmate.py -- out/crew.glb --save out/crew.blend --report out/report.json
  ```

  Script tự kiểm tra gãy lưới (`folds`) và xuyên (`checks`) trên cả 12 clip: Walk, Idle, Sit, Typing, Talk, SitTalk,
  SitCheer, Wave, Cheer, SitDeep, SitDeepTalk, SitDeepCheer. Mọi clip phải ra 0. Sau đó chép `crew.glb` vào `app/scene/`
  (file này không được commit).
- Yêu cầu của chủ repo về chất lượng: lưới không được gãy trong mọi animation, không làm méo nhân vật, không đổi thẩm mỹ,
  không xuyên ghế, bàn hay người khác. Lưới gãy khi animation thì chủ động sửa trọng số.
- Định dạng code: Prettier `printWidth` 130, ESLint (`app/eslint.config.mjs`). Các module `base/` và `stage/` không được dùng
  `window`. Sau mỗi thay đổi chạy `node app/test/structure-test.cjs`. Các test khác xem README, mục "Kiểm tra".

## File 3D (không có trong repo)

Chủ repo đã tải về máy 5 file zip (thư mục Downloads). Repo công khai nên không commit các file này.

| File | Dung lượng | Nội dung | Dùng khi |
|---|---|---|---|
| `Agency-3d-scene-crewmate.zip` | 111.133.722 bytes | `scene/`: `office.glb`, `stream/` (199 model), `stream.json`, `scene.json`, `crew.glb`. `crewmate/`: `amongus.blend` (gốc BlenderKit), `crew.blend`, `crew.glb`, `report.json` của lần xuất cuối | Mọi việc: chép nội dung `scene/` vào `app/scene/`; `crewmate/` cho mục 1 và 2 |
| `Agency-3d-blender-1-office.zip` | 412.091.667 bytes | `blender/office.blend` | Dựng lại văn phòng |
| `Agency-3d-blender-2-DMC.zip` | 213.473.673 bytes | `DMC-Office.blend`, `DMC-Office-quads.blend`, `among-us/` | Dựng lại văn phòng |
| `Agency-3d-blender-3-plants.zip` | 398.618.911 bytes | `blender/assets/plants/` | Dựng lại văn phòng |
| `Agency-3d-blender-4-assets.zip` | 91.171.742 bytes | `blender/assets/` (kit BlenderKit, `Assets.blend`) | Dựng lại văn phòng |

Codex bản web/đám mây chỉ thấy GitHub, nên các việc cần file 3D phải chạy ở máy có các file này.

## 1. Crewmate ngồi trông lơ lửng (ưu tiên cao, chưa sửa)

**Triệu chứng.** Ở ghế Embody trắng, nhìn ngang thấy một khe hình nêm cao khoảng 10–13 cm giữa phần sau đáy thân (mông) và
mặt đệm. Chỉ phần đùi phía trước chạm mép trước ghế. Thân không bị ngả: xương Hips 0°, Spine từ −5° đến +5°.

**Số đo** trong hệ toạ độ ghế, từ app (`stage/seatfit.js` → `fitOf`, `chairOf`):

| Ghế | Thân chiếm (dọc ghế) | Đáy thân (y) |
|---|---|---|
| Embody | −0.11 đến 0.56 m | khoảng 0.535 |
| Ghế Giám đốc (Michael) | −0.21 đến 0.46 m | 0.653 |
| Ghế văn phòng ("You") | −0.21 đến 0.45 m | 0.601 |

`seatfit` còn nâng thêm khoảng 0.025 m (fit up) và đẩy tới khoảng 0.08 m.

**Nguyên nhân (giả thuyết, chưa xác nhận).** Bảng trọng số và khe hở đã đo; cơ chế bên dưới là suy luận, chưa đo lưới ở tư thế ngồi. Đo lại trước khi sửa.
- Mặt trước của bean là −y (kính mắt ở y ≈ −0.149). Khớp đùi `LeftUpLeg`/`RightUpLeg` ở z ≈ 0.18, Hips ở z 0.145.
- Ở nửa dưới thân (z < 0.36), dải giữa y −0.15…+0.08 có trọng số chân (UpLeg/HipJoint/Leg) trung bình 0.74–0.93, còn Hips
  chỉ khoảng 0.03. Chỉ phần sau (y > 0.08) có Hips 0.28–0.36.
- Khi ngồi, clip xoay đùi ra trước khoảng 90° quanh khớp ở z 0.18. Toàn bộ đáy thân đi theo đùi, nên bị kéo lên ngang khớp.
  Đáy thực của thân lúc ngồi vì thế cao hơn điểm mà export tính.
- `export_crewmate.py` tính điểm chạm ghế (`bottom`, dòng khoảng 342–353) và `sitLift = SEAT - bottom * S` (khoảng dòng 648)
  từ các đỉnh có Hips/HipJoint trội **ở tư thế đứng**, không phải ở tư thế ngồi đã biến dạng. Thêm vào đó
  `even_out([Hips, HipJoints, UpLegs], 0.02, 0.36, …)` rải trọng số chân lên tận z 0.36.

**Hướng sửa đề xuất** (chọn một hoặc kết hợp, và giữ 0 gãy lưới):
1. Trong `export_crewmate.py`, sau `backpack_to_hips(0.16, 0.30)`, thêm một bước chuyển trọng số của các đỉnh mông (phía sau
   khớp đùi, z thấp) từ UpLeg/HipJoint sang Hips, theo dốc mượt (smoothstep), giống cách `backpack_to_hips` làm. Đùi trước vẫn
   theo chân.
2. Tính `bottom` và `sitLift` từ lưới **đã biến dạng** ở khung giữa clip Sit (đánh giá mesh có armature modifier), lấy điểm
   thấp nhất vùng mông, thay vì đỉnh Hips ở tư thế đứng.
3. Cân nhắc cho đệm lún nhẹ (1–2 cm) trong `seatfit.js` nếu cách 1 và 2 vẫn còn hở.

**Kiểm tra sau khi sửa.**
- Report xuất: `folds` bằng 0, `checks` sạch trên cả 12 clip.
- Chụp ngang và chụp góc isometric ở cả ba kiểu ghế: mông phải đặt trên đệm, không xuyên đệm.
- Chạy `node app/test/sit-test.cjs` và `node app/test/engine-test.cjs`.

## 2. Làm lại toàn bộ pose và animation (chủ repo yêu cầu, chưa bắt đầu)

- Các clip được dựng trong `blender/crew_clips.py` (`author()`, `seated()`, `walk()`, `arms()`, `head()`, `breathe()`,
  `float_hands()`).
- Lúc chạy, app chồng thêm lên clip: cúi về bàn phím, tay IK lên phím (`app/js/stage/reach.js`), quay hoặc cúi khi nói
  (bảng `'seat'`/`'stand'` gần dòng 606–630 của `export_crewmate.py`), ngồi vừa ghế (`seatfit.js`).
- Nên làm sau mục 1, vì tư thế ngồi phụ thuộc trọng số mông.
- Mỗi clip mới phải qua kiểm tra gãy lưới và xuyên của script xuất, cùng `sit-test` và `engine-test`.
- Crewmate đã bỏ tay theo yêu cầu trước đó. "Tay" là hai bàn tay nổi (`float_hands`).

## 3. Vách bếp che khu bếp ở góc nhìn mặc định

- `app/js/stage/office.js`, hàm `kitchenWalls()` (khoảng dòng 62–117), dựng vách cao 2.4–3.2 m (tên `'kitchen wall'`) dọc
  các mép sàn trống cạnh bếp.
- Từ camera mặc định, vách này che gần hết bếp.
- Hướng đề xuất: kiểu cắt tường như game mô phỏng. Vách quay mặt về phía camera thì hạ thấp xuống khoảng 0.3–1 m hoặc làm mờ;
  vách quay lưng vẫn cao. Phải giữ bóng đổ hợp lý và qua `node app/test/shading-audit.cjs`.

## 4. Đồ hoạ còn có thể nâng tiếp

- Kính mắt crewmate vẫn hơi nhạt dù đã có lớp clear coat (`COATS` trong `app/js/stage/gltf-characters.js`). Có thể giảm
  độ sáng màu gốc hoặc tăng phản chiếu.
- Cân bằng sáng hiện tại nằm ở `lookFor()` trong `app/js/stage/lighting.js`. Đã thử: giảm trời và probe thêm nữa làm phòng
  đục; mức hiện tại là mức đã chọn.

## Bộ test

- Mỗi test trong `app/test/*.cjs` cần Playwright và Chromium. Thời gian chạy ghi trong README.
- Toàn bộ mất khoảng 40 phút.
- Lần chạy cuối (commit b242920) đều qua: structure, input, shading, shadow, ui, webgpu, auto, rays, stream, sit, engine
  (ba mức low, medium, high).
