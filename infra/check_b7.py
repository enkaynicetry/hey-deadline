"""Kiểm tra B7 sau khi dựng hai stack. Chạy trong CloudShell: python3 infra/check_b7.py"""
import sys
import urllib.error
import urllib.request

import boto3
from botocore.config import Config

REGION = boto3.session.Session().region_name or 'ap-south-1'  # CloudShell tự biết region đang mở
cfn = boto3.client('cloudformation', region_name=REGION)
s3 = boto3.client('s3', region_name=REGION, endpoint_url=f'https://s3.{REGION}.amazonaws.com',
                  config=Config(signature_version='s3v4', s3={'addressing_style': 'virtual'}))
failed = 0


def outputs(stack):
    try:
        found = cfn.describe_stacks(StackName=stack)['Stacks'][0].get('Outputs', [])
    except cfn.exceptions.ClientError:
        sys.exit(f'Chưa thấy stack {stack}. Kiểm tra lại tên stack và region (đang dùng {REGION}).')
    return {o['OutputKey']: o['OutputValue'] for o in found}


def call(url, method='GET', data=None, headers=None):
    """Trả (mã HTTP, header, nội dung); lỗi mạng thì mã là 0."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers=headers or {}), timeout=20) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()
    except OSError as e:
        return 0, {}, str(e).encode()


def check(name, ok, detail=''):
    global failed
    failed += not ok
    print(('ĐẠT   ' if ok else 'LỖI   ') + name + (f'  ({detail})' if detail and not ok else ''))


base, web = outputs('hey-deadline-base'), outputs('hey-deadline-web')

code, _, body = call(web['WebUrl'])
check('Mở web qua CloudFront', code == 200 and b'Hey! Deadline' in body, f'mã {code}; 403 thường là chưa tải thư mục public lên')
code, _, _ = call(f"https://{web['WebBucket']}.s3.{REGION}.amazonaws.com/index.html")
check('Mở thẳng bucket web thì bị chặn', code == 403, f'mã {code}')

bucket, key, text = base['DocsBucket'], 'check-b7.txt', 'Thử tải lên'.encode()
direct = f'https://{bucket}.s3.{REGION}.amazonaws.com/{key}'
put = s3.generate_presigned_url('put_object', Params={'Bucket': bucket, 'Key': key, 'ContentType': 'text/plain'}, ExpiresIn=300)
code, head, _ = call(put, 'OPTIONS', headers={'Origin': web['WebUrl'], 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type'})
check('CORS cho phép web tải file lên', code == 200 and head.get('Access-Control-Allow-Origin') in ('*', web['WebUrl']), f'mã {code}')
code, _, _ = call(put, 'PUT', text, {'Content-Type': 'text/plain'})
check('Tải file lên bằng presigned URL', code == 200, f'mã {code}')
code, _, body = call(s3.generate_presigned_url('get_object', Params={'Bucket': bucket, 'Key': key}, ExpiresIn=300))
check('Tải file về bằng presigned URL', code == 200 and body == text, f'mã {code}')
code, _, _ = call(direct)
check('Mở file không có chữ ký thì bị chặn', code == 403, f'mã {code}')
s3.delete_object(Bucket=bucket, Key=key)

print('\nĐịa chỉ web:', web['WebUrl'])
print('DOCS_BUCKET =', bucket)
sys.exit(1 if failed else 0)
