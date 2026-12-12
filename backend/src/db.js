import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { hashPassword, isPasswordHash } from './services/password.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 部署时通过 DATA_DIR 指向持久磁盘（如 Railway Volume 挂载的 /data），本地开发不设置则用 backend/data
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
const dbPath = path.join(dataDir, 'store.json');

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const empty = {
  users: [],
  planning_sessions: [],
  resumes: [],
  resume_chats: [],
  resume_workspaces: [],
  applications: [],
  exams: [],
  interviews: [],
};

function load() {
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify(empty, null, 2), 'utf-8');
    return structuredClone(empty);
  }
  try {
    return { ...structuredClone(empty), ...JSON.parse(fs.readFileSync(dbPath, 'utf-8')) };
  } catch {
    return structuredClone(empty);
  }
}

function save(data) {
  fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf-8');
}

let state = load();

function persist() {
  save(state);
}

const legacyUsers = state.users.filter((user) => user.password && !isPasswordHash(user.password));
if (legacyUsers.length) {
  for (const user of legacyUsers) user.password = hashPassword(user.password);
  persist();
  console.log(`已迁移 ${legacyUsers.length} 个旧账号的密码存储格式。`);
}

export const db = {
  getAll(table) {
    return state[table] || [];
  },
  find(table, predicate) {
    return (state[table] || []).find(predicate) || null;
  },
  filter(table, predicate) {
    return (state[table] || []).filter(predicate);
  },
  insert(table, row) {
    if (!state[table]) state[table] = [];
    state[table].push(row);
    persist();
    return row;
  },
  update(table, predicate, patch) {
    const list = state[table] || [];
    const idx = list.findIndex(predicate);
    if (idx < 0) return null;
    list[idx] = { ...list[idx], ...patch };
    persist();
    return list[idx];
  },
  remove(table, predicate) {
    const before = (state[table] || []).length;
    state[table] = (state[table] || []).filter((row) => !predicate(row));
    persist();
    return before - state[table].length;
  },
  reload() {
    state = load();
  },
};

export default db;