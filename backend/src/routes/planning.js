import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import db from '../db.js';
import { authRequired } from '../middleware/auth.js';
import {
  CAREER_QUESTIONS,
  COLLECT_FIELDS,
  missingFields,
  openingMessages,
  converseTurn,
  buildProfileCard,
  generatePreviews,
  explainPreview,
  generateCareerReport,
} from '../services/career.js';

const router = Router();
router.use(authRequired);

function now() {
  return new Date().toISOString();
}

function isChatSession(row) {
  return Boolean(row && row.phase);
}

function serialize(row) {
  const qIndex = row.questionIndex || 0;
  return {
    id: row.id,
    phase: row.phase || (row.messages ? 'ask' : 'legacy'),
    questionIndex: qIndex,
    currentQuestion: CAREER_QUESTIONS[qIndex] || null,
    missing: missingFields(row.answers || []).map((f) => f.key),
    collectFields: COLLECT_FIELDS.map((f) => f.key),
    profile: row.profile || {},
    answers: row.answers || {},
    messages: row.messages || [],
    profileCard: row.profileCard || null,
    previews: row.previews || [],
    report: row.report || null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function userBaseProfile(req, extra = {}) {
  const user = db.find('users', (u) => u.id === req.user.id) || {};
  return {
    name: extra.name || user.name || req.user.name || '',
    education: extra.education || user.education || '',
    major: extra.major || user.major || '',
    city: extra.city || user.city || '',
    stage: extra.stage || user.stage || '',
  };
}

router.get('/questions', (_req, res) => {
  res.json({ questions: CAREER_QUESTIONS });
});

router.post('/sessions', async (req, res) => {
  const profile = userBaseProfile(req, req.body.profile || {});
  const id = uuid();
  const ts = now();
  const ready = Boolean(profile.education && profile.major);
  const messages = ready ? await openingMessages(profile) : [];
  const row = {
    id,
    user_id: req.user.id,
    phase: ready ? 'ask' : 'gate',
    questionIndex: 0,
    profile,
    answers: {},
    messages,
    profileCard: null,
    previews: [],
    report: null,
    status: 'in_progress',
    created_at: ts,
    updated_at: ts,
  };
  db.insert('planning_sessions', row);
  res.json({ session: serialize(row) });
});

router.get('/sessions/latest', (req, res) => {
  const rows = db
    .filter('planning_sessions', (s) => s.user_id === req.user.id && isChatSession(s))
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  res.json({ session: rows[0] ? serialize(rows[0]) : null });
});

router.get('/sessions/:id', (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  res.json({ session: serialize(row) });
});

router.patch('/sessions/:id/gate', async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  const profile = { ...(row.profile || {}), ...(req.body || {}) };
  if (!profile.education || !profile.major) {
    return res.status(400).json({ error: '请至少填写学历和专业' });
  }
  db.update('users', (u) => u.id === req.user.id, {
    education: profile.education,
    major: profile.major,
    city: profile.city || '',
    stage: profile.stage || '',
    name: profile.name || row.profile?.name,
  });
  const messages = await openingMessages(profile);
  const updated = db.update('planning_sessions', (s) => s.id === row.id, {
    profile,
    phase: 'ask',
    messages,
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
});

router.post('/sessions/:id/message', async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  if (!isChatSession(row) || row.phase === 'legacy') {
    return res.status(409).json({ error: '这是旧版问卷会话，请点「重新开始一轮」' });
  }
  if (row.phase === 'gate') {
    return res.status(400).json({ error: '请先补全学历和专业' });
  }
  if (row.phase !== 'ask') {
    return res.status(400).json({ error: `当前在「${row.phase}」阶段，还不能用输入框提问` });
  }

  const picked = Array.isArray(req.body.constraints) ? req.body.constraints : [];
  let userText = String(req.body.content || '').trim();
  if (!userText && picked.length) userText = `我不能接受：${picked.join('、')}`;
  if (!userText) return res.status(400).json({ error: '请先说点什么' });

  const messages = [...(row.messages || []), { role: 'user', content: userText }];
  const turn = await converseTurn({
    profile: row.profile,
    answers: row.answers || {},
    messages: row.messages || [],
    userText,
  });

  messages.push({ role: 'assistant', content: turn.reply });

  let phase = 'ask';
  let profileCard = row.profileCard;
  if (turn.ready) {
    profileCard = await buildProfileCard({ profile: row.profile, answers: turn.answers });
    messages.push({
      role: 'assistant',
      content: `我把目前的理解收成一段，请你看准不准：\n\n${profileCard.text}\n\n对的话说「准确」或点按钮；要改直接打字。`,
    });
    phase = 'confirm_profile';
  }

  const updated = db.update('planning_sessions', (s) => s.id === row.id, {
    answers: turn.answers,
    messages,
    questionIndex: 4 - missingFields(turn.answers).length,
    phase,
    profileCard,
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
});

router.post('/sessions/:id/confirm-profile', async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });

  const action = req.body.action || 'ok';
  const messages = [...(row.messages || [])];

  if (action === 'edit') {
    const note = String(req.body.content || '').trim();
    if (!note) return res.status(400).json({ error: '请写出要修改的内容' });
    const answers = { ...(row.answers || {}), profileCorrection: note };
    messages.push({ role: 'user', content: `画像要改：${note}` });
    const profileCard = await buildProfileCard({ profile: row.profile, answers });
    messages.push({
      role: 'assistant',
      content: `已按你的修改更新：\n\n${profileCard.text}\n\n这次对了吗？对就点「准确」。`,
    });
    const updated = db.update('planning_sessions', (s) => s.id === row.id, {
      answers,
      profileCard,
      messages,
      updated_at: now(),
    });
    return res.json({ session: serialize(updated) });
  }

  messages.push({ role: 'user', content: '画像准确' });
  messages.push({ role: 'assistant', content: '好。我根据这些信息先给 4 个「行业 × 岗位」方向，请你标记感兴趣或不感兴趣。具体岗位名由模型根据常识给出，不是岗位大全表。' });
  const previews = (await generatePreviews({
    profile: row.profile,
    answers: row.answers,
    profileCard: row.profileCard,
  })).map((p, i) => ({ id: `${i}-${p.title}`, ...p, feedback: null, intro: null }));

  const updated = db.update('planning_sessions', (s) => s.id === row.id, {
    phase: 'preview',
    previews,
    messages,
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
});

router.post('/sessions/:id/preview-feedback', async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  const { previewId, feedback } = req.body || {};
  const previews = (row.previews || []).map((p) => (p.id === previewId ? { ...p, feedback } : p));

  let intro = null;
  if (feedback === 'ask') {
    const item = previews.find((p) => p.id === previewId);
    if (item) {
      intro = await explainPreview({ profile: row.profile, answers: row.answers, item });
      const idx = previews.findIndex((p) => p.id === previewId);
      if (idx >= 0) previews[idx] = { ...previews[idx], intro };
    }
  }

  const updated = db.update('planning_sessions', (s) => s.id === row.id, {
    previews,
    updated_at: now(),
  });
  res.json({ session: serialize(updated), intro });
});

router.post('/sessions/:id/report', async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  const report = await generateCareerReport({
    profile: row.profile,
    answers: row.answers,
    profileCard: row.profileCard,
    previews: row.previews,
  });
  const messages = [
    ...(row.messages || []),
    { role: 'assistant', content: '已根据你确认过的画像和预推荐，生成规划报告。薪资请以当地招聘信息为准。' },
  ];
  const updated = db.update('planning_sessions', (s) => s.id === row.id, {
    report,
    messages,
    phase: 'report',
    status: 'completed',
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
});

export default router;