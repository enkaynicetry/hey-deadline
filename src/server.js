const fs = require('node:fs');
const path = require('node:path');
const env = path.join(__dirname, '../.env');
if (fs.existsSync(env)) process.loadEnvFile(env);

const app = require('./app');
const { seedIfEmpty } = require('./seed');
const port = process.env.PORT || 3000;

seedIfEmpty().then(() => app.listen(port, '127.0.0.1', () => console.log(`Hey! Deadline đang chạy: http://localhost:${port}`)));
