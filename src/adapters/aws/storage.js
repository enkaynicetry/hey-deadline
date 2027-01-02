// Lưu file trên S3. Cùng tên hàm, tham số và kết quả như local/storage.js.
// Cần biến môi trường DOCS_BUCKET (output của stack hey-deadline-base).
// AWS_REGION và quyền truy cập do Lambda cấp qua IAM Role, không ghi key trong code.
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const Bucket = process.env.DOCS_BUCKET;
if (!Bucket) throw new Error('Thiếu biến môi trường DOCS_BUCKET.');

// WHEN_REQUIRED: nếu không đặt, SDK gắn checksum của nội dung rỗng vào link và S3 sẽ từ chối file thật.
const s3 = new S3Client({ region: process.env.AWS_REGION || 'ap-south-1', requestChecksumCalculation: 'WHEN_REQUIRED' });
const expiresIn = 5 * 60;

module.exports = {
  /** Link PUT có hạn 5 phút. Content-Type nằm trong chữ ký nên không đổi được loại file. */
  uploadUrl: (Key, { type }) =>
    getSignedUrl(s3, new PutObjectCommand({ Bucket, Key, ContentType: type }), { expiresIn, signableHeaders: new Set(['content-type']) }),
  downloadUrl: (Key, { name, type }) =>
    getSignedUrl(s3, new GetObjectCommand({
      Bucket,
      Key,
      ResponseContentType: type.startsWith('text/') ? 'text/plain; charset=utf-8' : type,
      ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
    }), { expiresIn }),
  exists: async (Key) => {
    try {
      await s3.send(new HeadObjectCommand({ Bucket, Key }));
      return true;
    } catch (e) {
      // Role không có quyền liệt kê bucket (s3:ListBucket) thì S3 trả 403 thay cho 404 với file không tồn tại.
      if ([403, 404].includes(e.$metadata?.httpStatusCode)) return false;
      throw e;
    }
  },
  read: async (Key) => Buffer.from(await (await s3.send(new GetObjectCommand({ Bucket, Key }))).Body.transformToByteArray()),
  write: async (Key, data) => {
    await s3.send(new PutObjectCommand({ Bucket, Key, Body: data }));
  },
  remove: async (Key) => {
    await s3.send(new DeleteObjectCommand({ Bucket, Key }));
  },
};
