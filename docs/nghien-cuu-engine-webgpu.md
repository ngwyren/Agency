# Nghiên cứu engine WebGPU để học và tham khảo

Dữ liệu tới ngày 9/12/2026. Nguồn chính:
- mã nguồn three.js ở tag r187 và nhánh dev
- các PR trên GitHub
- npm registry

Môi trường nghiên cứu chặn forum và tài liệu của Babylon, blogs.windows.com và w3.org. Vì vậy phần về Babylon và WGSL dựa trên kết quả tìm kiếm.

## Đã áp dụng vào app văn phòng (`app/js/stage/`)

| Vấn đề | Đã làm | Kiểm tra |
|---|---|---|
| Mảng đen phủ khoảng một phần ba màn hình ở mức High, trên màn hình độ phân giải cao | **Nguyên nhân (đã đo):** thỉnh thoảng một điểm ảnh của lượt vẽ chính ra NaN (không phải số), nằm trên vách kính bóng (vật liệu "window", độ nhám 0,05). Hiệu ứng phát sáng (bloom), chỉ có ở High, làm mờ nó qua chuỗi mip. Mỗi bước kéo điểm lỗi ra thành hình chữ nhật lớn hơn: 1 điểm NaN thành hơn 2.500 điểm ở một mức mip, đủ thành mảng đen có mép thẳng. TRAA không phải thủ phạm: bơm thẳng 4.096 điểm NaN vào lịch sử TRAA thì sau khoảng 15 khung hình đã sạch, cả khi camera đứng yên lẫn khi đang di chuyển. three.js PR #35825 chỉ kẹp đầu vào TRAA, từ r188.<br>**Đã sửa:** đưa ảnh qua hàm `finite()` trước khi vào bloom và TRAA. NaN bị đưa về 0; hàm nhận ra NaN bằng các bit số mũ của giá trị, vì trình biên dịch shader có thể coi phép so sánh NaN là luôn sai rồi bỏ đi. Giá trị quá sáng bị kẹp: tối đa 65504 cho TRAA, 16 cho bloom, để một đốm loá chỉ toả sáng nhẹ chứ không tràn cả màn hình. Đầu ra của TRAA (thành lịch sử khung sau) cũng qua `finite()` để phòng xa, vì cách GPU xử lý NaN trong min/max khác nhau giữa các máy. Vẫn giữ bước xoá lịch sử TRAA sau khi tải model. | `app/test/engine-test.cjs`: tỉ lệ điểm ảnh gần đen trên ảnh chụp. Test còn đọc lại ảnh của lượt vẽ chính, đếm các điểm ảnh lỗi và chỉ ra chúng nằm trên đồ vật nào. Ở Medium và High, test bơm một khối NaN vào lịch sử TRAA và đòi nó biến mất. Lưu ý: Chromium trong máy test không có WebGPU, nên mọi lần chạy đều dùng WebGL 2. |
| Nền đen quanh văn phòng ở mức Low (SMAA) | SMAA đặt lại màu nền của renderer thành đen đục trước khi cảnh được vẽ. Lượt vẽ cảnh chính giờ luôn dùng nền trong suốt. | Như trên, mức Low |
| Nhân vật đi xuyên qua nhau | Giữ A* trên lưới 0,2 m, thêm bước né nhau mỗi khung hình theo kiểu ORCA/RVO giản lược. Khi sắp chạm thì nghiêng sang một bên, đi ngược chiều thì cả hai giữ bên phải. Sau đó đẩy tách những ai còn đứng quá gần (hai lượt mỗi khung, vì trong đám đông tách cặp này có thể ép cặp khác); ai có đồ đạc sau lưng không bị đẩy được thì người kia nhận cả phần đẩy. Kẹt quá 2 giây thì tìm đường lại và được lách qua người khác một lúc, nhưng vẫn cách ít nhất 0,44 m. | Phần vật lý của bộ test: không cặp nào đứng gần nhau dưới 0,42 m. Có thêm ca một người đi từ máy pha cà phê vào họp muộn: trước khi sửa, 5/30 tổ hợp (người × chỗ nghỉ) có hai người lọt vào nhau ở cửa phòng họp; sau khi sửa còn 0/30. |
| Cả nhóm chen nhau ở cửa phòng họp | Lập lịch lúc đứng dậy cho các lần di chuyển cả nhóm (vào họp, về bàn), một dạng giữ chỗ theo không gian và thời gian. Đường đi của từng người đã biết trước, nên mỗi người đi vào thời điểm sớm nhất mà không ai đi, đứng dậy hay ngồi xuống trong vòng "khoảng cách giữ với người khác". | Như trên |
| Hai người chọn cùng một chỗ | Giữ chỗ ở phòng họp, theo ý "Smart Objects" của Unreal: mỗi chỗ chỉ giao cho một người. Mỗi ghế có điểm neo, hướng ngồi, ô bước ra khỏi ghế, và độ ngồi sâu đo bằng tia quét vào lưng ghế và mép bàn. | Kiểm tra ghế: mọi ghế `SEAT_`/`MEET_` đều có bàn phía trước |
| Đi xuyên tường, xuyên bàn | Lưới đi lại chỉ dùng vùng sàn liền mạch lớn nhất. Chỗ hẹp vẫn đi được nhưng A* tính chi phí gấp 4. Ô bước ra khỏi ghế được chọn sao cho không xuyên qua vật khác. | Đoạn rời ghế và ngồi vào ghế không được đi qua đồ quá 1 m |
| Đồ lơ lửng hoặc lún xuống sàn | Chưa cần physics engine. Bộ test bắn tia xuống từ đáy mỗi món đồ để kiểm tra. | 108 bản sao đồ nội thất |

Chưa làm, để sau:
- **Crowd có sẵn (navcat, recast-navigation-js):** chỉ đáng thêm khi số người nhiều hơn khoảng 10. Hiện văn phòng chỉ có 8 người.
- **Rapier:** chỉ cần khi có vật thể động, ví dụ đẩy ghế hay ném đồ.
- **three.js r188 chính thức:** app đã chạy bản build từ nhánh dev (188dev, commit 92d35b8, 10/12/2026). Khi r188 phát hành thì build lại từ tag bằng `app/vendor/build/build.sh`; script tự áp lại bản vá TRAA. Bản dev chỉ sửa đầu vào của TRAA, nên app vẫn tự làm sạch đầu vào của bloom.
- **Occlusion culling:** ít lợi với góc nhìn isometric và khoảng 100 bản sao đồ.
- **Texture KTX2:** dùng `gltfpack -tc` khi cần giảm bộ nhớ.

## (A) 5 engine/dự án nên học

1. **three.js nhánh dev (MIT).**
   - TRAANode mới có:
     - kiểm tra disocclusion bằng depth
     - variance clipping
     - lớp `Reprojection`
     - chặn NaN/Inf
   - r188 chưa phát hành; tag mới nhất là r187 (30/10/2026). [PR #35825](https://github.com/mrdoob/three.js/pull/35825)
2. **Babylon.js 9.x (Apache-2.0, npm 9.39.0).**
   - [Frame Graph](https://doc.babylonjs.com/features/featuresDeepDive/frameGraph) lên v1 từ bản 9.0: pipeline dạng DAG các task, tái dùng texture.
   - [Snapshot rendering](https://doc.babylonjs.com/setup/support/webGPU/webGPUOptimization/webGPUSnapshotRendering): ghi lại draw call một lần rồi phát lại, nhưng không thêm hay bớt mesh được.
   - [GPUPicker](https://doc.babylonjs.com/features/featuresDeepDive/mesh/interactions/picking_collisions) có từ bản 8.0.
   - Navigation V2 chạy trên recast-navigation-js.
3. **meshoptimizer 1.x (MIT, v1.3 ra 9/2026).**
   - `clusterlod.h`: cây cluster kiểu Nanite, có từ v1.0.
   - meshlet codec, từ v1.1.
   - `MeshoptClusterizer` cho JS.
   - [Releases](https://github.com/zeux/meshoptimizer/releases)
4. **Virtual geometry trên web (chỉ nên coi là tài liệu nghiên cứu).**
   - [nanite-webgpu](https://github.com/Scthe/nanite-webgpu) (MIT): LOD theo meshlet và Hi-Z từ depth của frame trước. Không có streaming, thiếu `atomic<u64>`, tác giả đã ngừng phát triển.
   - [three-virtual-geometry](https://github.com/elad12390/three-virtual-geometry) (MIT, 0.1.3): rất mới, chỉ hỗ trợ mesh tĩnh. Occlusion culling của nó tự tắt khi camera không phải perspective, nên không hợp với camera ortho của app.
5. **[@needle-tools/gltf-progressive](https://www.npmjs.com/package/@needle-tools/gltf-progressive) (MIT, bản alpha).**
   - Tải LOD mesh và texture theo mật độ điểm ảnh trên màn hình.
   - Nên đối chiếu với hệ streaming hiện có.
   - Needle Engine cần license Pro nếu dùng thương mại.

Các engine khác, ưu tiên thấp:
- **PlayCanvas v2 (MIT):** từ [v2.24](https://newreleases.io/project/github/playcanvas/engine/release/v2.24.0), TAA và temporal upscaling nằm trong CameraFrame.
- **Bevy:** meshlet chỉ chạy native.
- **Unity 6.6:** nguồn thứ cấp nói WebGPU đã bỏ nhãn experimental nhưng mặc định vẫn tắt. Chưa kiểm chứng được.
- **Godot:** chỉ có fork cộng đồng đang beta.
- **Orillusion:** tự nhận là beta, không khuyến nghị dùng thương mại.
- **Galacean:** dựa trên WebGL.

## (B) Khuyến nghị, xếp theo giá trị/công sức

### 1. TRAA bị nhiễm vệt đen
- **[Cao/rất thấp] Vá TRAANode.**
  - Triệu chứng khớp đúng với PR #35825 (merge 4/12, gắn milestone r188): một texel NaN/Inf nằm lại trong history và lan thêm một texel mỗi frame theo hướng ảnh di chuyển.
  - Ở r187, mẫu láng giềng chỉ qua `.max(0)` nên không chặn được +Inf; current và history không được kẹp.
  - Cách sửa: kẹp cả ba vào [0, 65504] (dải giá trị của half-float) trong hàm `resolve` của `TRAANode.js`.
  - App đã kẹp ở đầu vào: ảnh hiện tại, láng giềng và history đều lấy từ ảnh đã kẹp nên đều hữu hạn.
  - Trên app này, mảng đen thật ra không do TRAA mà do bloom. Đã đo: điểm NaN nằm trên vách kính bóng, và lịch sử TRAA bị bơm NaN tự sạch sau khoảng 15 khung hình (đo trên WebGL 2).
    - Bloom làm mờ ảnh qua nhiều mức mip. Ở mỗi mức, một texel NaN/Inf bị kéo thành hình chữ nhật lớn hơn. Lấy mẫu song tuyến cũng không cứu được, vì 0 × NaN vẫn là NaN.
    - Vì vậy phép kẹp `[0, 65504]` ở đầu vào TRAA không đủ. App dùng hàm `finite()` cho cả bloom lẫn TRAA, xem bảng ở đầu tài liệu.
- **[Cao/thấp] Tìm nguồn NaN/Inf.**
  - Làm debug view tô màu các pixel NaN hoặc lớn hơn 65504 trên từng MRT (output, velocity, normal), rồi bật/tắt lần lượt SSR và GTAO.
  - Ba giả thuyết, chưa kiểm chứng trên dự án:
    - highlight vượt dải half-float
    - normal/tangent bằng 0 ở các LOD đã giản lược
    - texel NaN trong lightmap EXR từ Cycles
  - WGSL cho phép trình biên dịch giả định không có NaN/Inf, nên không thể tin hoàn toàn vào `isNan`; kẹp ngay tại nguồn mới chắc ([CTS fp primer](https://github.com/gpuweb/cts/blob/main/docs/fp_primer.md)).
- **Velocity cho instance mới: không cần làm gì thêm.**
  - Trong `Instance.js` của r187, lần đầu dùng sẽ clone ma trận instance hiện tại làm "previous", nên velocity ở frame đầu bằng 0. Đó là hành vi đúng.
  - Vùng mới lộ ra đã có bước so depth của TRAA xử lý.
  - Lưu ý: tái dùng slot instance cho vật khác sẽ sinh velocity giả trong một frame.
  - Một InstancedMesh được vẽ trong hai velocity pass cùng frame vẫn là lỗ hổng đã biết ([PR #35236](https://github.com/mrdoob/three.js/pull/35236)).
- **Quy tắc reset history:**
  - Chỉ reset khi đổi kích thước hoặc render scale, đổi preset đồ hoạ, hoặc camera cắt cảnh.
  - Không reset theo streaming.
- **[Đã làm] Chạy bản build nhánh dev 188dev (commit 92d35b8).** Test low/medium/high đều qua. Bản này thêm:
  - fix tangent cho instanced/batched mesh (#35653)
  - velocity tách theo từng camera (#35775)
  - lớp `Reprojection` (#35605)

### 2. Nhân vật đi xuyên nhau
- **[Cao/thấp] Giữ A*, thêm ORCA 2D.**
  - [RVO2](https://github.com/snape/RVO2) (Apache-2.0, 2D) là bản tham chiếu chuẩn.
  - Với khoảng 10 agent, tự port vài trăm dòng là đủ; các port JS hiện có đều nhỏ và ít được bảo trì.
  - Nên thêm cơ chế giữ chỗ ô đích và ghế để hai nhân vật không chọn trùng.
- **[Cao/trung bình] Hoặc dùng crowd có sẵn** (hai thư viện cùng một tác giả):
  - [navcat](https://github.com/isaac-mason/navcat) (MIT, thuần JS, 0.4.1):
    - crowd trong `navcat/blocks` né được agent khác và tường
    - có sẵn `navcat/three`
    - còn ở bản 0.x nên API có thể đổi
  - [recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js) (MIT, 0.44.0):
    - Detour Crowd với `separationWeight` và `collisionQueryRange`
    - TileCache cho vật cản động
    - file wasm khoảng 340 KB chưa nén

### 3. Tính "vật lý"
- **[Cao/thấp] Chưa cần physics engine.**
  - Navmesh nướng theo bán kính agent đã đủ chặn va chạm với đồ đạc tĩnh.
  - Chống lơ lửng: snap Y theo navmesh hoặc raycast xuống bằng [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh).
  - Ngồi đúng chỗ: coi mỗi ghế là một "slot", theo mẫu [Smart Objects của Unreal](https://dev.epicgames.com/documentation/en-us/unreal-engine/smart-objects-in-unreal-engine---overview).
    - Mỗi slot có anchor: điểm tiếp cận, vị trí và hướng ngồi, chiều cao ghế.
    - Có cơ chế giữ chỗ và nhả chỗ.
- **[Trung bình/trung bình] Khi cần vật thể động (đẩy ghế, ném đồ): dùng Rapier** (Apache-2.0, npm 0.21.0).
  - three.js có sẵn addon `RapierPhysics.js` và ví dụ `physics_rapier_character_controller`.
  - [Character controller](https://rapier.rs/docs/user_guides/javascript/character_controller) có autostep và bám mặt sàn, nhưng không tự né nhau, nên vẫn cần crowd.
  - File wasm khoảng 3,1 MB chưa nén.
  - Repo rapier.js đã được gộp vào dimforge/rapier từ 7/2026.
- **Các lựa chọn khác:**
  - Jolt (MIT, khoảng 2 MB wasm): phải tự giải phóng bộ nhớ.
  - Havok: đội Babylon không hỗ trợ dùng ngoài Babylon.
  - cannon-es: bản cuối từ 8/2022, nên tránh.

### LOD/culling
- Với góc nhìn isometric và khoảng 100 instance, occlusion culling ít lợi. Kitware đo với khoảng 10M tam giác thì frustum culling trên CPU còn nhanh hơn occlusion + frustum trên WebGPU ([bài viết](https://kitware.com/webgpu-occlusion-culling-in-vtk)).
- Theo nguồn tìm được, multi-draw indirect trên Chrome vẫn là experimental.
- Nếu muốn thử, three.js có `object.occlusionTest` kèm `renderer.isOccluded()`; kết quả trễ vài frame.
- Texture: dùng `gltfpack -tc` để chuyển sang KTX2/BasisU.

## (C) Nên học gì tiếp
1. Đọc `TRAANode.js`, `TAAUtils.js` và `Reprojection.js` trên nhánh dev, kèm hai bài được trích trong TRAANode:
   - [Alex Tardif](https://alextardif.com/TAA.html)
   - [Holy Trail](https://www.elopezr.com/temporal-aa-and-the-quest-for-the-holy-trail/)
2. [pmndrs/upscaler](https://github.com/pmndrs/upscaler) (MIT, three.js r186+): theo kiến trúc FSR 2/3, có disocclusion guide và reactive mask.
3. Frame Graph của Babylon, để học cách tổ chức RenderPipeline theo task và tài nguyên.
4. Detour crowd, ORCA và cách chỉnh tham số crowd.
5. `clusterlod.h`, nếu sau này thật sự cần continuous LOD.
6. [Migration guide của three.js](https://github.com/mrdoob/three.js/wiki/Migration-Guide). Các đổi tên đáng chú ý:
   - r183: `PostProcessing` → `RenderPipeline`
   - r179: `TRAAPassNode` → `TRAANode`
   - r181: `setResolution` → `setResolutionScale`

## Kiểm định shading (10/12/2026)

Đo bằng `app/test/shading-audit.cjs`, trên WebGL 2 headless. Số liệu là % điểm ảnh lệch hơn 12 mức sáng giữa các ảnh khi camera đứng yên.

| Mức / góc nhìn | Trước | Sau |
|---|---|---|
| Medium, toàn cảnh | 0,49 | 0,12 |
| Medium, bếp | 0,21 | 0,11 |
| High, toàn cảnh | 0,24 | 0,085 |
| High, bàn làm việc | 0,10 | 0,11 |
| High, bếp | 0,10 | 0,08 |

Mức Low không nhấp nháy, cả trước và sau.

Đã tìm ra và sửa:
- **Viền bóng lấm tấm hạt.**
  - Nguyên nhân: three.js dev đã bỏ `PCFSoftShadowMap` và tự chuyển sang PCF 5 mẫu, xoay theo nhiễu IGN cố định trên màn hình. Với bán kính 6 texel, viền bóng thành lớp hạt cố định. Mức Low không có TRAA nên thấy rõ, còn khi camera chạy thì hạt trượt trên bóng.
  - Cách sửa: `shadow.filterNode` 16 mẫu cố định, cách nhau dưới 1 texel, đặt `shadowMap.type = PCFShadowMap` (để giữ sampler so sánh có lọc tuyến tính).
- **Viền văn phòng nhấp nháy.**
  - Nguyên nhân: alpha của canvas lấy từ pass chính đã bị rung jitter mà không được TRAA lấy trung bình.
  - Cách sửa: lấy alpha từ đầu ra của TRAA.
- **Bóng ít tác dụng.**
  - Nguyên nhân: mặt trời gần đỉnh đầu (68°) nên bóng nằm khuất dưới đồ. Khung bóng lại phủ cả văn phòng nên mỗi texel khoảng 1,7 cm.
  - Cách sửa: hạ mặt trời xuống khoảng 52°, và khung bóng bám theo vùng nhìn, có bước kích thước và snap texel.

Đã thử nhưng bỏ:
- **RCAS (`sharpen`) sau TRAA ở High:** độ hạt tăng từ 0,95 lên 1,23, nhấp nháy cũng tăng.
- **Nới variance clipping của TRAA cho mọi điểm ảnh khi đứng yên:** giảm nhấp nháy ở chi tiết mảnh nhưng dễ để lại vệt sau người và bóng đang di chuyển. Không làm theo cách này; xem cách làm hẹp hơn ở mục dưới.

Vẫn còn:
- **Nhấp nháy nhẹ ở chi tiết dưới 1 điểm ảnh:** bàn phím, nan gỗ quầy lễ tân, chân ghế khi nhìn xa. Đây là giới hạn thường gặp của TAA.
- **Cảnh báo `uv not found` (vô hại):** do vài model đồ nội thất không có UV và cũng không có texture.
- **SSGI:** không dùng. Node này tính hướng nhìn theo camera phối cảnh, không hợp với camera orthographic, lại tạo nhiễu.

## Mượt hơn khi camera đứng yên, bóng chắc hơn (10/12/2026, lần 2)

**TRAA biết camera đứng yên** (bản vá `app/vendor/patches/traa-stillness.patch`):
- Thêm hai uniform: `stillness` (0 khi camera vừa chạy, lên 1 sau khoảng 0,6 giây đứng yên) và `stillGamma` (1,75).
- Chỉ điểm ảnh không chuyển động mới được nới khung clip màu theo `stillness`. Người đang đi và bóng của họ vẫn dùng khung chặt như cũ.
- Kết quả, góc bàn làm việc: số điểm ảnh nhấp nháy mạnh giảm 27% ở Medium và 39% ở High. Góc toàn cảnh thay đổi nằm trong sai số đo.
- Kiểm tra vệt bóng ma: camera đứng yên, một vật đổ bóng nhảy 1,2 m, so ảnh với ảnh hội tụ. Sai lệch trung bình 0,79–1,9 mức sáng (bản gốc) và 0,81–1,65 (bản vá), tức như nhau. Bản vá không để lại vệt.

**Test bóng khi zoom và kéo camera** (`app/test/shadow-test.cjs`):
- Khung bóng phải phủ hết vùng nhìn ở 40 góc ngẫu nhiên và trong một cử chỉ zoom liên tục. Tệ nhất đo được: 0,88–0,92 (1 là phủ vừa khít).
- Kéo camera thì bóng không được trườn. Test dùng shadow map thô 512 để một texel lớn khoảng 2 điểm ảnh, tách riêng phần bóng bằng hai ảnh có và không có bóng, bỏ qua viền vật. Một lần đẩy khung bóng nửa texel làm đối chứng: nó phải lệch rõ hơn giới hạn 5 lần, để chắc phép đo đủ nhạy.
- Bản đầu của phép đo quá thô: đếm điểm ảnh đổi quá 6 mức sáng thì kéo camera ra 0,027%, đối chứng ra 0,036%, không phân biệt được. Lý do: viền bóng mềm 16 mẫu biến một lần trườn nửa texel thành thay đổi chỉ 2–3 mức sáng, nhưng trải trên cả một dải.
- Bản sửa: đếm điểm ảnh đổi quá 2 mức **và** có ít nhất 2 trong 8 điểm bên cạnh cũng đổi. Trườn thì cả viền bóng dịch nên lệch thành dải. Kéo camera đúng số điểm ảnh chỉ còn vài chấm lẻ, do làm tròn số khi so độ sâu ở chi tiết mảnh như chân ghế, mép bàn.
- Đo: kéo camera 0,022%, đối chứng nửa texel 1,08% (gấp khoảng 50 lần), trượt khung đúng một texel 0,000%. Giới hạn đặt 0,1%, đối chứng phải trên 0,5%.

**Lỗi thật tìm ra nhờ test: mất bóng khi chọn mức High lúc app đang chạy.**
- Nguyên nhân: three.js dev vẽ shadow map vào một render target chỉ có depth, lấy kích thước từ depth texture. `RenderTarget.setSize` không đổi kích thước depth texture, nên map 4096 bị vẽ vào một góc của texture 2048 cũ.
- Đo phần màn hình trong bóng khi đổi mức: trước khi sửa 11,7% → **1,6%** sau khi chuyển sang High; sau khi sửa 11,7% → 11,7%, và giữ nguyên qua các lần đổi High → Medium → Low → High.
- Cách sửa: `setShadowMapSize()` trong `app/js/stage/lighting.js` đổi cả kích thước depth texture.

**Nhãn tên không còn giật:** khi hai nhãn chồng nhau, nhãn bị đẩy lướt sang chỗ mới trong khoảng 0,2 giây, thay vì nhảy cả chiều cao nhãn (khoảng 10 điểm ảnh) trong một khung hình.

Tất cả số liệu trên đo bằng WebGL 2 chạy trên CPU (swiftshader). GPU thật có thể cho số khác.
