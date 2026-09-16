import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import db from '../db.js';
import { authRequired } from '../middleware/auth.js';
import { nextResumePrompt, polishResumeDraft, RESUME_QUESTIONS } from '../services/ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.join(__dirname, '..', '..', 'uploads');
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
  res.json({ id, name, format: ext, filename: req.file.filename });
});

// AI routes MUST be before /:id
router.post('/ai/sessions', (req, res) => {
  const id = uuid();
  const ts = now();
  const first = RESUME_QUESTIONS[0];
  const messages = [
    { role: 'assistant', content: '你好，我是职同行简历助手。我们会用几轮对话收集经历，再用 STAR 法则帮你整理成专业表达。' },
    { role: 'assistant', content: first.question },
  ];
  db.insert('resume_chats', {
    id,
    user_id: req.user.id,
    messages,
    draft: {},
    status: 'collecting',
    created_at: ts,
    updated_at: ts,
  });
  res.json({ id, messages });
});

router.get('/ai/sessions/latest', (req, res) => {
  const rows = db
    .filter('resume_chats', (s) => s.user_id === req.user.id)
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  const row = rows[0];
  if (!row) return res.json({ session: null });
  res.json({
    session: {
      id: row.id,
      messages: row.messages || [],
      draft: row.draft || {},
      status: row.status,
    },
  });
});

router.post('/ai/sessions/:id/message', async (req, res) => {
  const row = db.find('resume_chats', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });

  const content = (req.body.content || '').trim();
  if (!content) return res.status(400).json({ error: '消息不能为空' });

  const messages = [...(row.messages || [])];
  const draft = { ...(row.draft || {}) };
  messages.push({ role: 'user', content });

  const pending = nextResumePrompt(draft, messages);
  if (pending) draft[pending.key] = content;

  const next = nextResumePrompt(draft, messages);
  let status = row.status;
  let polished = null;

  if (next) {
    messages.push({ role: 'assistant', content: next.question });
  } else {
    messages.push({ role: 'assistant', content: '信息已收集完毕，正在按 STAR 法则整理简历……' });
    polished = await polishResumeDraft(draft);
    status = 'generated';
    messages.push({
      role: 'assistant',
      content: '已生成简历草稿。你可以在右侧预览，也可以到简历库查看。',
    });

    const resumeId = uuid();
    const ts = now();
    db.insert('resumes', {
      id: resumeId,
      user_id: req.user.id,
      name: `AI生成简历-${ts.slice(0, 10)}`,
      format: 'json',
      filename: null,
      note: 'AI对话生成',
      content: polished,
      created_at: ts,
      updated_at: ts,
    });
    polished.savedResumeId = resumeId;
  }

  db.update('resume_chats', (s) => s.id === row.id, {
    messages,
    draft,
    status,
    updated_at: now(),
  });

  res.json({ messages, draft, status, polished });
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
      previewUrl: row.filename ? `/uploads/${row.filename}` : null,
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
  if (row.filename) {
    const fp = path.join(uploadDir, row.filename);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
  }
  db.remove('resumes', (r) => r.id === row.id);
  res.json({ ok: true });
});

export default router;
