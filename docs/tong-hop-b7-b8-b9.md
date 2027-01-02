# Tổng hợp B7, B8, B9

Người làm: Khang (thành viên B). Cập nhật 02/01/2027. Gửi: thành viên A.

| Mã | Việc | Trạng thái |
|---|---|---|
| B7 | S3 tài liệu, S3 web, CloudFront | **Xong**, đang chạy trên AWS |
| B8 | Cognito và màn hình nhập mã xác nhận | **Xong**, đã đăng ký và đăng nhập bằng email thật (app chạy trên máy, Cognito trên AWS) |
| B9 | Test máy tính, điện thoại, 4G | **Đang làm**. Phần test trên AWS và 4G phải chờ API (A7) |

Web: https://d1gmol3ykjited.cloudfront.net. Trang hiện được nhưng **chưa đăng nhập được** vì chưa có API. Web trên đó là bản trước B8, có API rồi mình sẽ tải bản mới lên.

## 1. Việc cần A làm

### Khác với kế hoạch cũ
Sandbox của mình đã bị đóng ("This course has ended"), nên nhóm chuyển sang tài khoản AWS riêng của mình, gói Free. Mục 8 của kế hoạch có hai chỗ không còn đúng:

| Kế hoạch ghi | Bây giờ |
|---|---|
| Region `us-east-1` | **`ap-south-1` (Mumbai)**. AWS gán sẵn, không đổi được |
| Mọi Lambda dùng `LabRole` | Không có `LabRole`. `api.yaml` phải **tự tạo IAM Role**; khi tạo stack nhớ tick ô cho phép tạo IAM |

Tài khoản này không có Start Lab hay End Lab, tài nguyên dựng xong thì còn nguyên.

Để dùng chung, mình sẽ mời A vào project bằng email. A gửi mình email muốn dùng.

### Danh sách việc
1. Pull nhánh `feat/frontend`, rồi chạy `npm install` (có thêm 4 thư viện).
2. Sửa `src/adapters/index.js`: hiện `PROVIDER=aws` vẫn báo lỗi "chưa được viết". Cần cho nó nạp các adapter trong `src/adapters/aws/`. `auth.js` và `storage.js` đã có, còn thiếu `db.js` và `notify.js`.
3. Trong `api.yaml`, đặt cho Lambda các biến môi trường sau. Ba giá trị cuối lấy ở tab **Outputs** của stack `hey-deadline-base`:

   | Biến | Giá trị |
   |---|---|
   | `PROVIDER` | `aws` |
   | `DOCS_BUCKET` | `DocsBucket` |
   | `COGNITO_USER_POOL_ID` | `UserPoolId` |
   | `COGNITO_CLIENT_ID` | `UserPoolClientId` |

4. Cho role của Lambda quyền `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` trên `arn:aws:s3:::<DocsBucket>/*`. Cognito không cần thêm quyền.
5. Khi đóng gói Lambda, nhớ kèm `node_modules`. Thư viện `aws-jwt-verify` không có sẵn trên Lambda.
6. Có API rồi thì gửi mình tên miền dạng `abc123.execute-api.ap-south-1.amazonaws.com`. Mình điền vào ô `ApiDomain` của stack `hey-deadline-web` để CloudFront chuyển `/api/*` sang đó.

### Hai lỗi cần để ý
- **`src/routes/stats.js`, `apply-subject-scale`:** nút **Áp dụng** xóa mọi block của việc được tăng giờ, kể cả buổi đã qua giờ mà chưa đánh dấu, nên mất lịch sử. Nên chỉ xóa block chưa tới giờ, hoặc ghi log `UNKNOWN` trước như ở `/schedule/auto`.
- **Ảnh thời khóa biểu:** app nhận ảnh tới 5 MB và gửi dạng base64, lớn hơn file gốc khoảng 1/3. Lambda chỉ nhận request tối đa 6 MB, nên ảnh trên khoảng 4,4 MB sẽ lỗi khi lên AWS dù chạy trên máy vẫn được.

## 2. B7: S3 và CloudFront

**Kết quả:** hai stack CloudFormation chạy ở Mumbai, 6/6 bước kiểm tra đạt.

| File | Nội dung |
|---|---|
| `infra/base.yaml` | Stack `hey-deadline-base`: bucket chứa tài liệu (B8 thêm Cognito vào đây) |
| `infra/web.yaml` | Stack `hey-deadline-web`: bucket chứa web và CloudFront |
| `src/adapters/aws/storage.js` | Đọc, ghi, xóa file và tạo link tải trên S3. Cùng tên hàm với bản local |
| `infra/check_b7.py` | Script kiểm tra sau khi dựng |

**Cách hoạt động**
- Cả hai bucket đều private. Người dùng mở web qua CloudFront; CloudFront dùng OAC để ký từng yêu cầu gửi tới S3.
- Khi tải tài liệu, trình duyệt xin một link (presigned URL) có hạn 5 phút rồi đưa file thẳng lên S3. File không đi qua Lambda.
- `/api/*` được cấu hình sẵn: không cache, nhận đủ các method, chuyển tiếp header đăng nhập. Phần này chỉ bật khi đã điền `ApiDomain`.

**Cách làm:** viết template, tạo hai stack trong CloudFormation Console, tải thư mục `public` lên S3 bằng CloudShell, rồi chạy `check_b7.py`. Lệnh cụ thể nằm trong `infra/README.md`.

**Chỗ từng bị nhầm:** lần đầu stack web được tạo bằng file `base.yaml`. Stack vẫn báo `CREATE_COMPLETE` nhưng không có CloudFront. Sửa bằng **Update stack** với đúng file. Khi dựng nên xem tab **Resources**, đừng chỉ nhìn trạng thái.

## 3. B8: Cognito

**Kết quả:** đăng ký bằng email thật, nhận mã, nhập mã và đăng nhập được.

| File | Nội dung |
|---|---|
| `infra/base.yaml` | Thêm kho tài khoản (User Pool) và App Client không có secret |
| `src/adapters/aws/auth.js` | Đăng ký, xác nhận, đăng nhập, kiểm tra token |
| `public/js/app.js` | Màn hình nhập mã 6 số, nút gửi lại mã |
| `src/seed.js` | Trên AWS, tự tạo tài khoản demo trong Cognito và không gửi email |
| `infra/dev-cognito.js` | Chạy app trên máy với Cognito thật, dùng khi chưa có Lambda |

**Cách hoạt động**
1. Người dùng đăng ký, Cognito gửi mã 6 số qua email.
2. Nhập đúng mã thì app đăng nhập luôn. Cognito trả token có hạn 12 giờ.
3. Mỗi request kèm token. `auth.js` kiểm tra chữ ký bằng khóa công khai của Cognito, nên token giả, hết hạn hoặc của ứng dụng khác đều bị từ chối.
4. Nếu đóng tab khi chưa nhập mã, lần đăng nhập sau sẽ nhận mã mới và mở lại màn hình nhập mã.

**Không đổi API:** các route trong `src/routes/auth.js` giữ nguyên. Chỉ thêm một quy ước: `/api/auth/login` trả **403** khi đúng mật khẩu nhưng chưa xác nhận email.

**Nạp dữ liệu mẫu (cho A9):** chạy `npm run seed` trong CloudShell với đủ 4 biến môi trường ở mục 1. Phần tạo tài khoản mới được test với Cognito giả lập; cả lệnh chưa chạy trên AWS vì còn thiếu `db.js`.

## 4. B9: Test

**Đã làm:** viết danh sách 38 mục trong `docs/test-b9.md` và chạy thử các luồng chính ở cỡ màn hình điện thoại (giả lập trên máy tính, tắt AI).

| Phần | Số mục | Trạng thái |
|---|---|---|
| 1. Trên máy tính | 23 | 1 mục đã đánh dấu đạt, còn lại mình đang làm |
| 2. Trên AWS | 8 | Chờ API |
| 3. Điện thoại thật, 4G | 7 | Chờ API |

**Lỗi đã tìm thấy và sửa**
- Điện thoại không có nút **Đăng xuất**.
- Khung chat tài liệu trên điện thoại không hiện câu hỏi của người dùng.
- Một số ô nhập chữ quá nhỏ, iPhone có thể tự phóng to khi gõ. Còn phải thử lại trên iPhone thật.
- Bấm **Xếp lịch cho tôi** làm mất các buổi đã qua giờ chưa đánh dấu. Giờ app hỏi đánh dấu trước rồi mới xếp. Chỉ sửa giao diện (`calendar.js`, `checkin.js`), không đụng vào API.

**Kịch bản demo đổi theo:** A bấm **Xếp lịch cho tôi** ở phút 0:45, mình đánh dấu 2 việc ở phút 1:30, A làm phần lịch đột xuất ở phút 2:15. Từ phút 3:15 giữ nguyên.

## 5. Kiểm tra lại trên máy A

```bash
npm install
npm test
```

Kết quả đúng là **49 test đạt, 0 lỗi**. Các test S3 và Cognito chạy với server giả trên máy, không cần tài khoản AWS.

Không commit file `.env` và không gửi API key qua file này hay qua GitHub.
