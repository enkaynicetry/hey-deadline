# Dựng hạ tầng AWS

Dùng tài khoản AWS riêng (gói Free), region **ap-south-1 (Mumbai)**: AWS gán sẵn cho tài khoản ở Việt Nam, không đổi được.
Tài khoản này không có `LabRole` như Sandbox, nên `api.yaml` phải tự tạo IAM Role cho Lambda.

| Thứ tự | File | Tên stack | Tạo ra |
|---|---|---|---|
| 1 | `base.yaml` (B) | `hey-deadline-base` | S3 tài liệu (B8 thêm Cognito) |
| 2 | `api.yaml` (A) | `hey-deadline-api` | Lambda, API Gateway, DynamoDB... |
| 3 | `web.yaml` (B) | `hey-deadline-web` | S3 web, CloudFront |

Stack `web` dựng trước `api` cũng được: để trống `ApiDomain`, có API rồi thì Update stack và điền vào.

## Lệnh nhanh trong CloudShell

Đứng ở thư mục gốc của project:

```bash
aws cloudformation deploy --stack-name hey-deadline-base --template-file infra/base.yaml
aws cloudformation deploy --stack-name hey-deadline-web --template-file infra/web.yaml
# khi đã có API: thêm  --parameter-overrides ApiDomain=abc123.execute-api.ap-south-1.amazonaws.com

BUCKET=$(aws cloudformation describe-stacks --stack-name hey-deadline-web --query "Stacks[0].Outputs[?OutputKey=='WebBucket'].OutputValue" --output text)
aws s3 sync public "s3://$BUCKET" --delete --cache-control no-cache

python3 infra/check_b7.py
```

Lambda cần biến môi trường `DOCS_BUCKET` bằng output `DocsBucket` của stack `hey-deadline-base`,
và role có quyền `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` trên `arn:aws:s3:::<DocsBucket>/*`.

Muốn xóa stack thì phải làm trống bucket của stack đó trước.
