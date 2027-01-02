// Chạy app trên máy nhưng đăng nhập bằng Cognito thật: node infra/dev-cognito.js
// Dùng để thử B8 khi chưa có Lambda. Dữ liệu và file vẫn nằm trên máy.
const fs = require('node:fs');
const path = require('node:path');
const env = path.join(__dirname, '../.env');
if (fs.existsSync(env)) process.loadEnvFile(env);

const adapters = require('../src/adapters');
adapters.auth = require('../src/adapters/aws/auth'); // thay trước khi nạp app
adapters.provider = 'aws'; // ẩn nút tài khoản demo

const port = process.env.PORT || 3000;
require('../src/app').listen(port, '127.0.0.1', () => console.log(`Hey! Deadline với Cognito thật: http://localhost:${port}`));
