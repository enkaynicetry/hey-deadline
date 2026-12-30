# Hey! Deadline

App quản lý lịch, công việc và tài liệu cho sinh viên. Kế hoạch: [final_project_plan.md](../final_project_plan.md).

## Chạy trên máy

Cần Node.js 24 trở lên.

```powershell
npm install
npm start
```

Mở http://localhost:3000 và bấm **Vào thử bằng tài khoản demo**.

| Lệnh | Tác dụng |
|---|---|
| `npm run dev` | Chạy và tự khởi động lại khi sửa backend |
| `npm test` | Chạy toàn bộ test |
| `npm run seed` | Xóa dữ liệu của tài khoản demo và nạp lại dữ liệu mẫu |

## Đã có và chưa có

| Phần | Trạng thái |
|---|---|
| Đăng nhập, công việc, lịch cố định, tự xếp lịch, lịch đột xuất | Chạy thật, dữ liệu nằm trong `.data/` |
| Tải tài liệu lên, tải về | Chạy thật, file nằm trong `.data/uploads/` |
| AI phân tích tài liệu, góp ý lịch | **Kết quả mẫu.** Nối Gemini trong `src/core/gemini.js` (29/12) |
| Thống kê | Màn hình đã có. **Tài khoản demo thấy số liệu mẫu** cho tới khi có API `/api/stats` (cấu trúc ở đầu `public/js/stats-sample.js`) |
| Nhắc lập lịch hằng tuần và mỗi tối | Nhắc trong app. **Giờ nhắc lưu trên trình duyệt** cho tới khi có API `/api/settings` và `/api/nudges` (cấu trúc ở đầu `public/js/nudge-rules.js`) |
| Gửi email nhắc | **Chỉ ghi vào `.data/mail.json`.** Email thật cần SNS (01/01) |
| AWS | Chưa có. Viết trong `src/adapters/aws/` và `infra/` (từ 31/12) |

## Muốn sửa gì thì mở file nào

| Muốn sửa | File |
|---|---|
| Quy tắc xếp lịch (giờ bắt đầu, giới hạn mỗi ngày, giờ nghỉ) | `RULES` trong `src/core/scheduler.js` |
| Màu sắc | đầu file `public/css/style.css` |
| Dữ liệu demo | `seed/sample-data.json` |
| Một màn hình | `public/js/calendar.js`, `tasks.js`, `docs.js`, `stats.js`, `reminders.js` |
| API | `src/routes/` |

Mỗi màu có một nghĩa: tím là việc cần làm (càng đậm càng ưu tiên), đỏ là đột xuất và hạn chót, xanh là giờ học, xám là sinh hoạt, vàng là quan trọng.

Không commit `.env` và `.data/` (đã có trong `.gitignore`).
