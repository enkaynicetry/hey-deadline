# B9: Danh sách test

Người test: thành viên B. Xong khi mọi dòng đều đạt, lỗi tìm được đã sửa hết.

- Đạt thì đánh `[x]`. Lỗi thì để trống và ghi vào bảng cuối file.
- **Phần 1** làm được ngay trên máy. **Phần 2 và 3** phải chờ A dựng xong API trên AWS (A7, A8, A9).

## Phần 1. Trên máy tính (làm ngay)

Nạp lại dữ liệu mẫu rồi chạy app, mở http://localhost:3000 và bấm **Vào thử bằng tài khoản demo**:

```bash
npm run seed
npm start
```

Làm hết một lượt ở cửa sổ bình thường. Sau đó nhấn F12, bật chế độ điện thoại (Ctrl+Shift+M), chọn iPhone SE và làm lại các dòng có dấu 📱.

### Lịch và đánh dấu kết quả
- [ ] 1. 📱 Dải "2 việc đã qua giờ" hiện ở Lịch tuần. Bấm **Xếp lịch cho tôi**: app hỏi kết quả 2 việc này trước. Bấm **Đóng** thì lịch chưa đổi.
- [ ] 2. 📱 Bấm **Xếp lịch cho tôi** lần nữa. Việc 1 chọn **Xong**, 2 giờ. Việc 2 chọn **Chưa làm**, Việc đột xuất. App tự xếp lịch: mọi việc có giờ làm, không đè lên giờ học, dải nhắc biến mất.
- [ ] 3. 📱 **Có lịch đột xuất** lúc 19:30–21:30 hôm nay: hộp xem trước ghi rõ việc nào dời, từ giờ nào sang giờ nào. Đồng ý thì lịch đổi đúng như vậy. Nếu đã quá giờ đó thì chọn ngày mai.
- [ ] 4. Chọn giờ kết thúc trước giờ bắt đầu: app báo lỗi, không lưu.
- [ ] 5. Thêm lịch cố định 2 thứ trong tuần: tuần sau vẫn thấy.
- [ ] 6. 📱 Bấm tuần trước, tuần sau và từng ngày: đúng ngày.

### Công việc
- [ ] 7. 📱 Thêm việc để trống tên: báo "Bạn chưa nhập tên việc".
- [ ] 8. 📱 Thêm việc, sửa hạn chót, đánh dấu sao, tick xong, xóa: đều cập nhật ngay.
- [ ] 9. Nhập tên `<b>Thử</b>`: hiện nguyên văn, không in đậm (chặn chèn HTML).

### Tài liệu (bước 11 và 12 tốn lượt Groq, chỉ làm một lần)
- [ ] 10. 📱 Tải lên một file tên có dấu, ví dụ `Đề cương.pdf`: mở lại được, tên đúng.
- [ ] 11. **Phân tích bằng AI** file PDF mẫu: có tóm tắt, trắc nghiệm, hạn nộp đúng ngày trong file.
- [ ] 12. 📱 Hỏi một câu trong khung chat: thấy cả câu hỏi của mình và câu trả lời.
- [ ] 13. Chọn file `.exe`, rồi file lớn hơn 15 MB: báo lỗi rõ, không tải lên.

### Thống kê, nhắc lịch, tài khoản
- [ ] 14. 📱 Thống kê có 5 phần, ghi rõ bao nhiêu buổi là **dữ liệu mẫu**.
- [ ] 15. Bấm **Áp dụng** ở lời khuyên: hộp xem trước đúng, đồng ý thì thời lượng việc đổi.
- [ ] 16. Đổi giờ nhắc, tải lại trang: giờ mới vẫn còn.
- [ ] 17. 📱 **Đăng xuất** rồi vào lại: dữ liệu còn nguyên.
- [ ] 18. 📱 Không màn hình nào phải kéo ngang, chữ không bị cắt.
- [ ] 19. Tắt server rồi bấm một nút: báo "Không kết nối được máy chủ", không treo.

### Đăng nhập Cognito (`node infra/dev-cognito.js`)
- [x] 20. Đăng ký bằng email thật, nhập mã, đăng nhập được (02/01).
- [ ] 21. Nhập sai mã: báo mã chưa đúng.
- [ ] 22. Đăng ký email khác, đóng tab khi chưa nhập mã, mở lại và đăng nhập: app gửi mã mới và mở màn hình nhập mã.
- [ ] 23. Đăng nhập sai mật khẩu: báo "Email hoặc mật khẩu chưa đúng".

## Phần 2. Trên AWS, máy tính (chờ A)

Trước khi test: tải web mới nhất lên S3, đặt `ApiDomain` cho stack `hey-deadline-web` (xem `infra/README.md`). Mở địa chỉ CloudFront.

- [ ] 24. `/api/config` trả về `"provider":"aws"`.
- [ ] 25. Đăng ký, nhập mã, đăng nhập ngay trên địa chỉ CloudFront.
- [ ] 26. Làm lại các bước 1, 2, 3, 8, 15.
- [ ] 27. Tải PDF mẫu lên rồi mở lại. Trong S3, bucket `hey-deadline-base-docsbucket-...` có file đó.
- [ ] 28. Phân tích tài liệu bằng AI xong trong 30 giây, không báo lỗi 504.
- [ ] 29. **Gửi email nhắc ngay**: email tới hộp thư (phải bấm Confirm email của SNS trước).
- [ ] 30. Đăng nhập tài khoản thứ hai ở cửa sổ ẩn danh: không thấy dữ liệu của tài khoản đầu.
- [ ] 31. Chờ 15 phút không dùng rồi mở lại: lần tải đầu có thể chậm hơn vì Lambda khởi động, nhưng không lỗi.

## Phần 3. Trên điện thoại thật, 4G (chờ A)

**Tắt Wi-Fi.** Mở địa chỉ CloudFront, tốt nhất thử một máy Android và một iPhone.

- [ ] 32. Trang đăng nhập hiện trong vòng 5 giây.
- [ ] 33. Gõ vào ô nhập không bị phóng to màn hình; bàn phím không che nút cần bấm.
- [ ] 34. Ô mã xác nhận hiện bàn phím số.
- [ ] 35. Làm lại các bước 1, 2, 3, 8, 17.
- [ ] 36. Chụp ảnh bằng điện thoại rồi tải lên làm tài liệu, mở lại được. iPhone có thể chụp ra HEIC, app chỉ nhận JPG và PNG.
- [ ] 37. Mở song song trên máy tính: đánh dấu trên điện thoại, tải lại máy tính thì thấy thay đổi.
- [ ] 38. Thử lại bằng mạng ở phòng báo cáo, trước ngày 08/01.

## Lỗi đã tìm thấy

| # | Thiết bị | Lỗi | Ai sửa | Trạng thái |
|---|---|---|---|---|
| 1 | Điện thoại | Không có nút Đăng xuất | B | Đã sửa 02/01 |
| 2 | Điện thoại | Khung chat tài liệu không hiện câu hỏi của người dùng | B | Đã sửa 02/01 |
| 3 | iPhone | Một số ô nhập chữ nhỏ hơn 16px nên máy tự phóng to | B | Đã sửa 02/01, chờ thử trên máy thật |
| 4 | Tất cả | Bấm **Xếp lịch cho tôi** khi chưa đánh dấu thì mất dải "việc đã qua giờ", không đánh dấu lại được | B | Đã sửa 02/01: app hỏi đánh dấu trước, kịch bản demo đổi theo |
| 5 | Tất cả | Bấm **Áp dụng** ở Thống kê xóa luôn buổi đã qua giờ chưa đánh dấu của môn đó (`src/routes/stats.js`), không ghi nhật ký | A | Chưa sửa. Tránh bằng cách đánh dấu hết trước khi bấm Áp dụng |
