import fs from 'fs';
import { randomUUID } from 'node:crypto';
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

function load(initialize = false) {
  let text;
  try {
    text = fs.readFileSync(dbPath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT' || !initialize) throw error;
    const initial = structuredClone(empty);
    fs.writeFileSync(dbPath, JSON.stringify(initial, null, 2), { flag: 'wx', mode: 0o600, flush: true });
    return initial;
  }
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed?.users) || Object.keys(empty).some(
      (key) => Object.hasOwn(parsed, key) && !Array.isArray(parsed[key]),
    )) throw new Error('数据表格式不正确');
    return { ...structuredClone(empty), ...parsed };
  } catch (cause) {
    throw new Error('store.json 无法解析，已停止加载并保留原文件。请检查数据或恢复备份。', { cause });
  }
}

function save(data) {
  // 同目录写完再替换。写入失败时保留上一份完整数据。
  const tmp = path.join(dataDir, `store-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(tmp, dbPath);
  } catch (cause) {
    try { fs.unlinkSync(tmp); } catch { /* 可能尚未创建 */ }
    throw new Error('数据保存失败，原记录已保留，请稍后重试。', { cause });
  }
}

let state = load(true);
let batching = false;

function replaceTable(table, rows) {
  const next = { ...state, [table]: rows };
  if (!batching) save(next);
  state = next;
}

const legacyUsers = state.users.filter((user) => user.password && !isPasswordHash(user.password));
if (legacyUsers.length) {
  for (const user of legacyUsers) user.password = hashPassword(user.password);
  save(state);
  console.log(`已迁移 ${legacyUsers.length} 个旧账号的密码存储格式。`);
}

export const db = {
  // 只在同步代码内执行，相关表一起保存。写入失败时内存和磁盘保持一致。
  transaction(fn) {
    if (batching) throw new Error('不能嵌套保存操作');
    const before = state;
    batching = true;
    try {
      const result = fn();
      if (result?.then) throw new Error('保存操作必须同步完成');
      if (state !== before) save(state);
      return result;
    } catch (error) {
      state = before;
      throw error;
    } finally {
      batching = false;
    }
  },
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
    replaceTable(table, [...(state[table] || []), row]);
    return row;
  },
  update(table, predicate, patch) {
    const list = state[table] || [];
    const idx = list.findIndex(predicate);
    if (idx < 0) return null;
    const next = [...list];
    next[idx] = { ...list[idx], ...patch };
    replaceTable(table, next);
    return next[idx];
  },
  // update 总是替换行对象。等待模型期间若这行被编辑或删除，拒绝旧结果。
  updateCurrent(table, original, patch) {
    const result = this.update(table, (row) => row === original, patch);
    if (!result) {
      const error = new Error('内容已被更新或删除，请重新打开后再试。');
      error.status = 409;
      throw error;
    }
    return result;
  },
  remove(table, predicate) {
    const list = state[table] || [];
    const kept = list.filter((row) => !predicate(row));
    if (kept.length !== list.length) replaceTable(table, kept);
    return list.length - kept.length;
  },
  reload() {
    state = load();
  },
};

export default db;
