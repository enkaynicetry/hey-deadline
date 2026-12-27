// Chọn bộ adapter theo biến PROVIDER. Route và core chỉ dùng 4 adapter này,
// không biết phía sau là file JSON hay DynamoDB.
const provider = process.env.PROVIDER || 'local';

if (provider !== 'local') {
  throw new Error(`PROVIDER=${provider} chưa được viết. Tạo src/adapters/${provider}/ theo đúng các hàm trong src/adapters/local/.`);
}

module.exports = {
  provider,
  auth: require('./local/auth'),
  db: require('./local/db'),
  storage: require('./local/storage'),
  notify: require('./local/notify'),
};
