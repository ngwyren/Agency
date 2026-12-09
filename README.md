# Team AI Export Sales — Công ty TNHH DMC (BLACK ROUGE, CAT'S LAB, OEM/ODM)

## Cấu trúc
```
export-agency/
├── CLAUDE.md                  ← Giám đốc (phiên Claude chính) + thông tin doanh nghiệp
├── .claude/agents/            ← 6 nhân viên
│   ├── market-researcher.md   1. Nghiên cứu thị trường
│   ├── lead-hunter.md         2. Tìm kiếm khách hàng
│   ├── outreach-writer.md     3. Email chào hàng
│   ├── pricing-quotation.md   4. Báo giá
│   ├── logistics-docs.md      5. Logistics & chứng từ
│   └── account-manager.md     6. Chăm sóc khách hàng / CRM
├── workspace/                 ← Nơi lưu sản phẩm của team
│   ├── products/ markets/ leads/ emails/ quotes/ shipments/ crm/
│   └── internal/ sales-kit/ exhibitions/
├── app/                       ← App văn phòng AI 3D, chạy trong Claude
└── blender/                   ← Dựng và render văn phòng 3D (Blender 5.3)
```

## Bắt đầu
1. Mở `CLAUDE.md`, điền phần **Thông tin doanh nghiệp** ở cuối file.
2. Mở Claude Code trong thư mục `export-agency/`:
   ```bash
   cd export-agency && claude
   ```
3. Gõ `/agents` để kiểm tra 6 nhân viên đã được nhận.
4. Giao việc cho Giám đốc, ví dụ:
   - "Nghiên cứu thị trường Nhật và Hàn cho cà phê robusta rang xay, rồi tìm 30 nhà nhập khẩu và soạn email chào hàng."
   - "Khách ABC GmbH hỏi giá 1 container 40'HC hạt điều W320 CIF Hamburg — lập báo giá và checklist chứng từ."
   - "Báo cáo pipeline tuần này và cho tôi biết cần follow-up ai."

Giám đốc sẽ tự chia việc, giao cho nhân viên phù hợp (chạy song song khi được), kiểm duyệt và báo cáo lại.

## An toàn
- Team chỉ **soạn nháp**: không tự gửi email, ký hợp đồng hay thanh toán.
- Dữ liệu chưa xác minh được đánh dấu `[CẦN XÁC MINH]`.

## App văn phòng AI (`app/`)
**Hiện app đang ở bản sạch:** chỉ hiện văn phòng 3D và các nhân viên. Các phần khác của giao diện đang ẩn và sẽ được thêm lại dần, gồm thanh trên cùng, khung giao việc, nút góc nhìn, bảng tổng quan, hàng avatar, nhãn tên và thẻ thông tin. Danh sách phần đang ẩn nằm trong CSS, ở dòng `.clean … {display:none}`. Bỏ một mục khỏi danh sách để hiện lại phần đó, hoặc bỏ `class="clean"` ở `#app` để hiện lại tất cả.

Văn phòng 3D chạy ngay trong Claude, dạng artifact. Bạn gõ việc vào ô dưới cùng. Cả team vào phòng họp bàn việc, ai về bàn nấy làm, rồi Daniel mang báo cáo tới bàn duyệt. Bạn duyệt, hoặc ghi góp ý để team làm lại. Muốn giao thẳng một người, không họp, thì chọn tên ở mục **Giao cho**.

- `index.html`: toàn bộ app.
- `vendor/three-r170.min.js`: three.js r170 (giấy phép MIT).
- `scene/scene.json`: chọn file 3D cho văn phòng (`model`) và cho nhân vật (`characters`).

Nhân viên AI chỉ làm việc được khi app mở trong Claude; mở `index.html` ở nơi khác thì chỉ xem được cảnh 3D. Công việc và ghi chú huấn luyện được lưu riêng cho từng người dùng.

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
| `STAND_Report` | Chỗ Daniel đứng khi mang báo cáo tới bàn duyệt. |
| `ZONE_…`, `POI_…` | Nhãn khu vực (`ZONE_Meeting`, `ZONE_Director`, `ZONE_Approval`…) và chỗ đi dạo lúc rảnh (pantry, sofa). |

`<tên>` là Daniel, Mia, CJ, Olivia, Peter, Jason, Lucia, hoặc `You` cho bàn của bạn. Thiếu điểm nào thì app tự xếp chỗ tạm.

Nhân vật là file `.glb` có xương và các hoạt ảnh tên Idle, Walk, Sit, Typing, Talk, Wave. Ghi vào `characters` theo tên người, ví dụ `{"Mia": "Mia.glb"}`, hoặc `{"*": "staff.glb"}` cho cả team.

File `.glb` không đưa lên repo (đã có trong `.gitignore`), vì repo công khai mà mô hình thường chứa asset có bản quyền.

## Văn phòng 3D (Blender 5.3)
Thư mục `blender/`:
- `build_office.py`: dựng văn phòng và render `office-render.png`. Dùng nội thất, cây thật trong `blender/assets/` (Assets.blend + cây BlenderKit, không đưa lên repo vì có bản quyền); thiếu thư mục này thì dựng bằng khối đơn giản.
- `make_delivery.py`: từ `office.blend` tạo `DMC-Office.blend` gọn nhẹ (texture tối đa 2048 px), mở ra là ở góc camera.
- `open_rendered.py`: script nhúng trong file giao. Mở file, bấm **Allow Execution** là vào thẳng chế độ Rendered (Cycles); bấm **Continue Safely** thì nhấn Z → Rendered.
- `daz_import.py`: ghép nhân vật xuất từ DAZ Studio (xem `daz/HUONG-DAN-DAZ.md`).

```bash
cd blender && python build_office.py && python make_delivery.py
```
File `.blend` không đưa lên repo (nặng và chứa asset có bản quyền).
