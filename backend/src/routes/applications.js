import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import db from '../db.js';
import { authRequired } from '../middleware/auth.js';

const router = Router();
router.use(authRequired);

function now() {
  return new Date().toISOString();
}

const STATUS = {
  pending: '已投递',
  exam: '笔试',
  interview: '面试',
  offer: '已录取',
  rejected: '已挂',
  abandoned: '已放弃',
};

function bumpStatus(applicationId) {
  const app = db.find('applications', (a) => a.id === applicationId);
  if (!app) return;
  if (['offer', 'rejected', 'abandoned'].includes(app.status)) return;

  const hasInterview = db.find('interviews', (i) => i.application_id === applicationId);
  const hasExam = db.find('exams', (e) => e.application_id === applicationId);
  let status = app.status;
  if (hasInterview) status = 'interview';
  else if (hasExam) status = 'exam';
  db.update('applications', (a) => a.id === applicationId, { status, updated_at: now() });
}

function enrich(row) {
  if (!row) return null;
  const resume = row.resume_id ? db.find('resumes', (r) => r.id === row.resume_id) : null;
  const exams = db
    .filter('exams', (e) => e.application_id === row.id)
    .sort((a, b) => (b.exam_time || '').localeCompare(a.exam_time || ''))
    .map((e) => ({
      id: e.id,
      examTime: e.exam_time,
      result: e.result,
      note: e.note,
      createdAt: e.created_at,
    }));
  const interviews = db
    .filter('interviews', (i) => i.application_id === row.id)
    .sort((a, b) => (b.interview_time || '').localeCompare(a.interview_time || ''))
    .map((i) => ({
      id: i.id,
      interviewTime: i.interview_time,
      round: i.round,
      result: i.result,
      note: i.note,
      createdAt: i.created_at,
    }));
  return {
    id: row.id,
    company: row.company,
    position: row.position,
    city: row.city,
    applyDate: row.apply_date,
    link: row.link,
    resumeId: row.resume_id,
    resumeName: resume?.name || null,
    status: row.status,
    statusLabel: STATUS[row.status] || row.status,
    note: row.note,
    exams,
    interviews,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get('/meta/statuses', (_req, res) => {
  res.json({ statuses: STATUS });
});

router.get('/', (req, res) => {
  const { status, city } = req.query;
  let apps = db.filter('applications', (a) => a.user_id === req.user.id);
  if (status && status !== 'all') apps = apps.filter((a) => a.status === status);
  if (city && city !== 'all') apps = apps.filter((a) => a.city === city);
  apps = apps
    .sort((a, b) => (b.apply_date || '').localeCompare(a.apply_date || ''))
    .map(enrich);
  res.json({ applications: apps });
});

router.get('/stats', (req, res) => {
  const apps = db.filter('applications', (a) => a.user_id === req.user.id);
  const appIds = new Set(apps.map((a) => a.id));
  const exams = db.filter('exams', (e) => appIds.has(e.application_id));
  const interviews = db.filter('interviews', (i) => appIds.has(i.application_id));

  const total = apps.length;
  const inProgress = apps.filter((a) => ['exam', 'interview'].includes(a.status)).length;
  const offers = apps.filter((a) => a.status === 'offer').length;
  const conversion = total ? Number(((offers / total) * 100).toFixed(1)) : 0;

  const funnel = {
    applied: total,
    exam: new Set(exams.map((e) => e.application_id)).size,
    interview: new Set(interviews.map((i) => i.application_id)).size,
    offer: offers,
  };

  const days = [...Array(7)].map((_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return d.toISOString().slice(0, 10);
  });
  const trend = days.map((day) => ({
    date: day,
    count: apps.filter((a) => (a.apply_date || '').slice(0, 10) === day).length,
  }));

  const cityMap = {};
  for (const a of apps) {
    const c = a.city || '未填写';
    cityMap[c] = (cityMap[c] || 0) + 1;
  }
  const cities = Object.entries(cityMap)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const today = new Date().toISOString().slice(0, 10);
  const weekCount = trend.reduce((s, x) => s + x.count, 0);
  const todayCount = trend.find((t) => t.date === today)?.count || 0;

  res.json({
    overview: {
      total,
      inProgress,
      offers,
      conversion,
      examInvites: funnel.exam,
      interviewInvites: funnel.interview,
    },
    funnel,
    trend,
    cities,
    todayCount,
    weekCount,
    cityOptions: [...new Set(apps.map((a) => a.city).filter(Boolean))],
  });
});

router.post('/', (req, res) => {
  const { company, position, city, applyDate, link, resumeId, status, note } = req.body || {};
  if (!company || !position || !applyDate) {
    return res.status(400).json({ error: '公司、岗位、投递日期为必填' });
  }
  const id = uuid();
  const ts = now();
  const row = {
    id,
    user_id: req.user.id,
    company,
    position,
    city: city || '',
    apply_date: applyDate,
    link: link || '',
    resume_id: resumeId || null,
    status: status || 'pending',
    note: note || '',
    created_at: ts,
    updated_at: ts,
  };
  db.insert('applications', row);
  res.json({ application: enrich(row) });
});

router.patch('/:id', (req, res) => {
  const row = db.find('applications', (a) => a.id === req.params.id && a.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '记录不存在' });
  const patch = {
    company: req.body.company ?? row.company,
    position: req.body.position ?? row.position,
    city: req.body.city ?? row.city,
    apply_date: req.body.applyDate ?? row.apply_date,
    link: req.body.link ?? row.link,
    resume_id: req.body.resumeId ?? row.resume_id,
    status: req.body.status ?? row.status,
    note: req.body.note ?? row.note,
    updated_at: now(),
  };
  const updated = db.update('applications', (a) => a.id === row.id, patch);
  res.json({ application: enrich(updated) });
});

router.delete('/:id', (req, res) => {
  const row = db.find('applications', (a) => a.id === req.params.id && a.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '记录不存在' });
  db.remove('exams', (e) => e.application_id === row.id);
  db.remove('interviews', (i) => i.application_id === row.id);
  db.remove('applications', (a) => a.id === row.id);
  res.json({ ok: true });
});

router.post('/:id/exams', (req, res) => {
  const row = db.find('applications', (a) => a.id === req.params.id && a.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '投递不存在' });
  const id = uuid();
  const exam = {
    id,
    application_id: row.id,
    exam_time: req.body.examTime || now(),
    result: req.body.result || 'pending',
    note: req.body.note || '',
    created_at: now(),
  };
  db.insert('exams', exam);
  bumpStatus(row.id);
  if (req.body.result === 'fail') {
    db.update('applications', (a) => a.id === row.id, { status: 'rejected', updated_at: now() });
  }
  res.json({
    exam: { id: exam.id, examTime: exam.exam_time, result: exam.result, note: exam.note, createdAt: exam.created_at },
    application: enrich(db.find('applications', (a) => a.id === row.id)),
  });
});

router.post('/:id/interviews', (req, res) => {
  const row = db.find('applications', (a) => a.id === req.params.id && a.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '投递不存在' });
  const id = uuid();
  const interview = {
    id,
    application_id: row.id,
    interview_time: req.body.interviewTime || now(),
    round: req.body.round || '一面',
    result: req.body.result || 'pending',
    note: req.body.note || '',
    created_at: now(),
  };
  db.insert('interviews', interview);
  bumpStatus(row.id);
  if (req.body.result === 'fail') {
    db.update('applications', (a) => a.id === row.id, { status: 'rejected', updated_at: now() });
  }
  res.json({
    interview: {
      id: interview.id,
      interviewTime: interview.interview_time,
      round: interview.round,
      result: interview.result,
      note: interview.note,
      createdAt: interview.created_at,
    },
    application: enrich(db.find('applications', (a) => a.id === row.id)),
  });
});

export default router;