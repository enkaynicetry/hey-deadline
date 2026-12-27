// Database giả bằng 1 file JSON. Khóa giống DynamoDB: PK = userId, SK = "<loại>#<id>".
const { readJson, writeJson } = require('./files');

const load = () => readJson('db.json', {});
const sk = (kind, id) => `${kind}#${id}`;

module.exports = {
  async list(userId, kind) {
    const rows = load()[userId] || {};
    return Object.keys(rows).filter((k) => k.startsWith(kind + '#')).map((k) => rows[k]);
  },
  async get(userId, kind, id) {
    return (load()[userId] || {})[sk(kind, id)] || null;
  },
  /** Ghi mới hoặc ghi đè một hay nhiều bản ghi. */
  async put(kind, ...items) {
    const all = load();
    for (const it of items) (all[it.userId] ??= {})[sk(kind, it.id)] = it;
    writeJson('db.json', all);
  },
  async remove(userId, kind, ...ids) {
    const all = load();
    for (const id of ids) delete (all[userId] || {})[sk(kind, id)];
    writeJson('db.json', all);
  },
};
