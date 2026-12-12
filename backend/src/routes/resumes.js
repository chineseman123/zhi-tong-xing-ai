import { asyncRoute } from '../middleware/asyncRoute.js';
import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'url';
import db from '../db.js';
import { authRequired } from '../middleware/auth.js';
import { coachTurn, normalizeCard, openingMessage } from '../services/resumeCoach.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = process.env.DATA_DIR
  ? path.join(path.resolve(process.env.DATA_DIR), 'uploads')
  : path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${uuid()}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['.pdf', '.docx', '.md', '.markdown'].includes(path.extname(file.originalname).toLowerCase());
    cb(ok ? null : new Error('仅支持 PDF / Word / Markdown'), ok);
  },
});

const router = Router();
router.use(authRequired);

function now() {
  return new Date().toISOString();
}

const PROFILE_FIELDS = {
  name: 40,
  phone: 30,
  email: 80,
  city: 40,
  school: 60,
  major: 60,
  degree: 20,
  eduStart: 10,
  eduEnd: 10,
  gpa: 40,
  courses: 300,
  honors: 300,
  skills: 1000,
  targetRole: 80,
  jobDescription: 6000,
  stage: 20,
};

function cleanStr(value, max = 80) {
  const text = String(value ?? '').trim();
  if (text.length > max) {
    throw Object.assign(new Error(`「${text.slice(0, 10)}…」超过 ${max} 字，未保存，请缩短后重试`), { status: 400 });
  }
  return text;
}

/** 教育背景列表：支持本/硕/博多段 */
function normalizeEducations(input) {
  if (input === undefined) return undefined;
  if (!Array.isArray(input) || input.length > 6) {
    throw Object.assign(new Error('请检查教育经历，最多支持 6 段，未保存'), { status: 400 });
  }
  return input
    .map((e) => ({
      school: cleanStr(e?.school, 60),
      major: cleanStr(e?.major, 60),
      degree: cleanStr(e?.degree, 20),
      start: cleanStr(e?.start, 10),
      end: cleanStr(e?.end, 10),
      gpa: cleanStr(e?.gpa, 40),
      courses: cleanStr(e?.courses, 300),
      honors: cleanStr(e?.honors, 300),
    }))
    .filter((e) => {
      if (e.school || e.major || e.degree) return true;
      if (Object.values(e).some(Boolean)) {
        throw Object.assign(new Error('请补充教育经历的学校、专业或学历，未保存'), { status: 400 });
      }
      return false;
    });
}

function normalizeProfile(input = {}, base = {}) {
  const next = { ...base };
  for (const [key, max] of Object.entries(PROFILE_FIELDS)) {
    if (input[key] === undefined) continue;
    next[key] = cleanStr(input[key], max);
  }
  const educations = normalizeEducations(input.educations);
  if (educations !== undefined) next.educations = educations;
  return next;
}

function defaultProfile(userId) {
  const user = db.find('users', (u) => u.id === userId) || {};
  return {
    name: user.name || '',
    email: user.email || '',
    city: user.city || '',
    major: user.major || '',
    degree: user.education || '',
    stage: normalizeStage(user.stage),
  };
}

function normalizeStage(stage) {
  if (['工作后社招', '社招', '已工作', 'experienced'].includes(stage)) return 'experienced';
  if (['在校生校招', '应届', '校招', 'campus'].includes(stage)) return 'campus';
  return '';
}

/** 职业咨询里推荐过、或用户标记“想了解”的方向，用于一键带入目标岗位 */
function suggestedTargets(userId) {
  const sessions = db
    .filter('planning_sessions', (s) => s.user_id === userId)
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  const seen = new Set();
  const out = [];
  const push = (title, source) => {
    const t = String(title || '').trim();
    if (!t || seen.has(t)) return;
    seen.add(t);
    out.push({ title: t, source });
  };
  for (const s of sessions) {
    for (const r of s.report?.recommendations || []) push(r.title, '职业报告推荐');
    for (const p of s.previews || []) if (p.feedback === 'like') push(p.title, '你标记想了解');
    if (out.length >= 6) break;
  }
  return out.slice(0, 6);
}

function workspaceProfile(row) {
  const stage = normalizeStage(row.profile?.stage) || normalizeStage(db.find('users', (u) => u.id === row.user_id)?.stage);
  return { ...row.profile, stage };
}

function serializeWorkspace(row) {
  return {
    id: row.id,
    profile: workspaceProfile(row),
    messages: row.messages || [],
    cards: row.cards || [],
    segmentTurns: row.segmentTurns || 0,
    savedResumeId: row.savedResumeId || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    suggestedTargets: suggestedTargets(row.user_id),
  };
}

function createWorkspace(userId, profile) {
  const ts = now();
  const row = {
    id: uuid(),
    user_id: userId,
    profile,
    messages: [{ role: 'assistant', content: openingMessage(profile) }],
    cards: [],
    segmentTurns: 0,
    savedResumeId: null,
    created_at: ts,
    updated_at: ts,
  };
  db.insert('resume_workspaces', row);
  return row;
}

function findWorkspace(req) {
  return db.find('resume_workspaces', (w) => w.id === req.params.id && w.user_id === req.user.id);
}

function resumeTitle(profile) {
  return [profile.name, profile.targetRole].filter(Boolean).join('-') || '我的简历';
}

router.get('/', (req, res) => {
  const rows = db
    .filter('resumes', (r) => r.user_id === req.user.id)
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))
    .map((r) => ({
      id: r.id,
      name: r.name,
      format: r.format,
      filename: r.filename,
      note: r.note,
      hasContent: Boolean(r.content),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  res.json({ resumes: rows });
});

router.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '请上传文件' });
  const ext = path.extname(req.file.originalname).toLowerCase().replace('.', '');
  const id = uuid();
  const ts = now();
  const name = req.body.name || req.file.originalname.replace(/\.[^.]+$/, '');
  try {
    db.insert('resumes', {
      id,
      user_id: req.user.id,
      name,
      format: ext === 'markdown' ? 'md' : ext,
      filename: req.file.filename,
      note: req.body.note || '',
      content: null,
      created_at: ts,
      updated_at: ts,
    });
  } catch (err) {
    fs.rmSync(req.file.path, { force: true });
    throw err;
  }
  res.json({ id, name, format: ext, filename: req.file.filename });
});

// Coach routes MUST be before /:id
router.get('/coach/current', (req, res) => {
  const rows = db
    .filter('resume_workspaces', (w) => w.user_id === req.user.id)
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  const row = rows[0] || createWorkspace(req.user.id, defaultProfile(req.user.id));
  res.json({ workspace: serializeWorkspace(row) });
});

router.post('/coach', (req, res) => {
  const latest = db
    .filter('resume_workspaces', (w) => w.user_id === req.user.id)
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))[0];
  const keepProfile = req.body?.keepProfile !== false && latest?.profile;
  const row = createWorkspace(req.user.id, keepProfile ? latest.profile : defaultProfile(req.user.id));
  res.json({ workspace: serializeWorkspace(row) });
});

router.put('/coach/:id/profile', (req, res) => {
  const row = findWorkspace(req);
  if (!row) return res.status(404).json({ error: '简历工作台不存在' });
  if (req.body?.updatedAt && req.body.updatedAt !== row.updated_at) {
    return res.status(409).json({ error: '简历已更新，请重新打开后再试' });
  }
  const profile = normalizeProfile(req.body || {}, row.profile || {});
  const updated = db.update('resume_workspaces', (w) => w.id === row.id, { profile, updated_at: now() });
  res.json({ workspace: serializeWorkspace(updated) });
});

router.post('/coach/:id/message', asyncRoute(async (req, res) => {
  const row = findWorkspace(req);
  if (!row) return res.status(404).json({ error: '简历工作台不存在' });
  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: '消息不能为空' });
  if (content.length > 3000) return res.status(400).json({ error: '每条消息最多 3000 字，请分段发送' });

  const messages = [...(row.messages || []), { role: 'user', content }];
  const cards = [...(row.cards || [])];
  const turn = await coachTurn({
    profile: workspaceProfile(row),
    cards,
    messages,
    segmentTurns: row.segmentTurns || 0,
    userText: content,
  });

  let newCardId = null;
  if (turn.card) {
    if (turn.replaceLastCard && cards.length) cards[cards.length - 1] = turn.card;
    else cards.push(turn.card);
    newCardId = turn.card.id;
  }
  messages.push({ role: 'assistant', content: turn.reply, ...(newCardId ? { cardId: newCardId } : {}) });

  const updated = db.updateCurrent('resume_workspaces', row, {
    messages,
    cards,
    segmentTurns: turn.segmentTurns,
    updated_at: now(),
  });
  res.json({ workspace: serializeWorkspace(updated), newCardId, done: turn.done });
}));

router.put('/coach/:id/cards/:cardId', (req, res) => {
  const row = findWorkspace(req);
  if (!row) return res.status(404).json({ error: '简历工作台不存在' });
  const cards = [...(row.cards || [])];
  const idx = cards.findIndex((c) => c.id === req.params.cardId);
  if (idx < 0) return res.status(404).json({ error: '经历卡片不存在' });
  const card = normalizeCard({ ...cards[idx], ...(req.body || {}) }, cards[idx]);
  if (!card) return res.status(400).json({ error: '经历名称和内容不能都为空' });
  cards[idx] = card;
  const updated = db.update('resume_workspaces', (w) => w.id === row.id, { cards, updated_at: now() });
  res.json({ workspace: serializeWorkspace(updated) });
});

router.delete('/coach/:id/cards/:cardId', (req, res) => {
  const row = findWorkspace(req);
  if (!row) return res.status(404).json({ error: '简历工作台不存在' });
  const cards = (row.cards || []).filter((c) => c.id !== req.params.cardId);
  const updated = db.update('resume_workspaces', (w) => w.id === row.id, { cards, updated_at: now() });
  res.json({ workspace: serializeWorkspace(updated) });
});

router.put('/coach/:id/cards-order', (req, res) => {
  const row = findWorkspace(req);
  if (!row) return res.status(404).json({ error: '简历工作台不存在' });
  const order = Array.isArray(req.body?.order) ? req.body.order : [];
  const byId = new Map((row.cards || []).map((c) => [c.id, c]));
  const cards = order.map((id) => byId.get(id)).filter(Boolean);
  for (const c of row.cards || []) if (!order.includes(c.id)) cards.push(c);
  const updated = db.update('resume_workspaces', (w) => w.id === row.id, { cards, updated_at: now() });
  res.json({ workspace: serializeWorkspace(updated) });
});

/** 批量替换经历卡片（编辑简历信息弹窗用：手动增删改所有经历） */
router.put('/coach/:id/cards-all', (req, res) => {
  const row = findWorkspace(req);
  if (!row) return res.status(404).json({ error: '简历工作台不存在' });
  if (!Array.isArray(req.body?.cards)) return res.status(400).json({ error: '经历数据不完整，未保存' });
  const list = req.body.cards;
  if (list.length > 30) return res.status(400).json({ error: '最多支持 30 段经历，未保存' });
  if (req.body.updatedAt && req.body.updatedAt !== row.updated_at) {
    return res.status(409).json({ error: '简历已更新，请先保留当前修改，重新打开后再试' });
  }
  const existing = new Map((row.cards || []).map((c) => [c.id, c]));
  const cards = [];
  for (const raw of list) {
    const previous = existing.get(raw?.id);
    const card = normalizeCard(raw, previous || {});
    if (!card) return res.status(400).json({ error: '请填写经历名称或内容，或删除空白经历' });
    if (previous && isDeepStrictEqual(previous, { ...card, updatedAt: previous.updatedAt })) {
      card.updatedAt = previous.updatedAt;
    }
    cards.push(card);
  }
  const profile = normalizeProfile(req.body.profile || {}, row.profile || {});
  const updated = db.updateCurrent('resume_workspaces', row, { profile, cards, updated_at: now() });
  res.json({ workspace: serializeWorkspace(updated) });
});

router.post('/coach/:id/save', (req, res) => {
  const row = findWorkspace(req);
  if (!row) return res.status(404).json({ error: '简历工作台不存在' });
  if (!(row.cards || []).length) return res.status(400).json({ error: '还没有经历卡片，先聊一段经历吧' });
  const ts = now();
  const content = { kind: 'coach-v1', profile: workspaceProfile(row), cards: row.cards || [] };
  const existing = row.savedResumeId
    ? db.find('resumes', (r) => r.id === row.savedResumeId && r.user_id === req.user.id)
    : null;
  // 关联过投递的简历保留原版。未变更的重复保存不创建副本。
  const keepOriginal = Boolean(existing && !isDeepStrictEqual(existing.content, content) &&
    db.find('applications', (a) => a.resume_id === existing.id && a.user_id === req.user.id));
  const resumeId = existing && !keepOriginal ? existing.id : uuid();
  const updated = db.transaction(() => {
    const fields = { content, name: resumeTitle(content.profile), updated_at: ts };
    if (existing && !keepOriginal) {
      db.update('resumes', (r) => r.id === existing.id, fields);
    } else {
      db.insert('resumes', {
        ...fields, id: resumeId, user_id: req.user.id, format: 'json', filename: null,
        note: 'AI 简历教练生成', created_at: ts,
      });
    }
    return db.updateCurrent('resume_workspaces', row, { savedResumeId: resumeId, updated_at: ts });
  });
  res.json({ workspace: serializeWorkspace(updated), resumeId, keepOriginal });
});

router.get('/:id/file', (req, res) => {
  const row = db.find('resumes', (r) => r.id === req.params.id && r.user_id === req.user.id);
  if (!row?.filename) return res.status(404).json({ error: '简历文件不存在' });
  res.set('Cache-Control', 'private, no-store');
  res.download(path.join(uploadDir, path.basename(row.filename)), row.filename);
});

router.get('/:id', (req, res) => {
  const row = db.find('resumes', (r) => r.id === req.params.id && r.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '简历不存在' });
  res.json({
    resume: {
      id: row.id,
      name: row.name,
      format: row.format,
      filename: row.filename,
      note: row.note,
      content: row.content || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      previewUrl: row.filename ? `/api/resumes/${row.id}/file` : null,
    },
  });
});

router.patch('/:id', (req, res) => {
  const row = db.find('resumes', (r) => r.id === req.params.id && r.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '简历不存在' });
  const name = req.body.name ?? row.name;
  const note = req.body.note ?? row.note;
  db.update('resumes', (r) => r.id === row.id, { name, note, updated_at: now() });
  res.json({ ok: true, name, note });
});

router.delete('/:id', (req, res) => {
  const row = db.find('resumes', (r) => r.id === req.params.id && r.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '简历不存在' });
  db.transaction(() => {
    for (const app of db.filter('applications', (a) => a.resume_id === row.id && a.user_id === req.user.id)) {
      db.update('applications', (a) => a.id === app.id, { resume_id: null });
    }
    for (const ws of db.filter('resume_workspaces', (w) => w.savedResumeId === row.id && w.user_id === req.user.id)) {
      db.update('resume_workspaces', (w) => w.id === ws.id, { savedResumeId: null });
    }
    db.remove('resumes', (r) => r.id === row.id);
  });
  if (row.filename) {
    try {
      fs.rmSync(path.join(uploadDir, path.basename(row.filename)), { force: true });
    } catch (error) {
      console.error('简历记录已删除，原文件清理失败', error);
      return res.json({ ok: true, warning: '记录已移除，服务器原文件清理失败，请联系管理员处理' });
    }
  }
  res.json({ ok: true });
});

export default router;
