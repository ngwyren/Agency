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
└── workspace/                 ← Nơi lưu sản phẩm của team
    ├── products/ markets/ leads/ emails/ quotes/ shipments/ crm/
    ├── internal/ sales-kit/ exhibitions/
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
