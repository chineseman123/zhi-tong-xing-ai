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
  offer_wait: '等待录取',
  offer: '已录取',
  rejected: '已挂',
  abandoned: '已放弃',
};
const STATUS_KEYS = new Set(Object.keys(STATUS));
// 面试轮次：用户只需选到 HR 面，不论几面都算一次面试邀约
const INTERVIEW_ROUNDS = ['一面', '二面', '三面', 'HR面'];
const FINAL_STATUSES = ['offer', 'rejected', 'abandoned'];

function normalizeRound(value) {
  return INTERVIEW_ROUNDS.includes(value) ? value : '';
}

// 由可叠加的进度阶段 + 最终结果推导"最远进度"状态
function deriveStatus({ stageExam, stageInterview, offerWait, finalStatus }) {
  if (FINAL_STATUSES.includes(finalStatus)) return finalStatus;
  if (offerWait) return 'offer_wait';
  if (stageInterview) return 'interview';
  if (stageExam) return 'exam';
  return 'pending';
}

// 读取请求中的叠加进度字段；未提供的字段回退到当前记录（兼容旧数据）
function readProgress(body, current = null) {
  const curStatus = current?.status;
  const stageExam = body?.stageExam !== undefined
    ? Boolean(body.stageExam)
    : Boolean(current?.stage_exam ?? ['exam', 'interview', 'offer_wait', 'offer'].includes(curStatus));
  const stageInterview = body?.stageInterview !== undefined
    ? Boolean(body.stageInterview)
    : Boolean(current?.stage_interview ?? ['interview', 'offer_wait', 'offer'].includes(curStatus));
  const offerWait = body?.offerWait !== undefined
    ? Boolean(body.offerWait)
    : Boolean(current?.stage_offer_wait ?? curStatus === 'offer_wait');
  const interviewRound = normalizeRound(
    body?.interviewRound !== undefined
      ? String(body.interviewRound || '')
      : (current?.interview_round || ''),
  );
  const finalStatus = body?.finalStatus !== undefined
    ? (FINAL_STATUSES.includes(body.finalStatus) ? body.finalStatus : '')
    : (current?.final_status ?? (FINAL_STATUSES.includes(curStatus) ? curStatus : ''));
  return {
    stageExam,
    stageInterview,
    offerWait,
    interviewRound: stageInterview ? interviewRound : '',
    finalStatus,
  };
}

// 兼容旧数据：子记录或旧状态推导出进度阶段
function stagesOf(row) {
  const hasExamRec = Boolean(db.find('exams', (e) => e.application_id === row.id));
  const hasInterviewRec = Boolean(db.find('interviews', (i) => i.application_id === row.id));
  const legacy = ['exam', 'interview', 'offer_wait', 'offer'].includes(row.status);
  return {
    stageExam: Boolean(row.stage_exam ?? (hasExamRec || legacy)),
    stageInterview: Boolean(row.stage_interview ?? (hasInterviewRec || ['interview', 'offer_wait', 'offer'].includes(row.status))),
    offerWait: Boolean(row.stage_offer_wait ?? row.status === 'offer_wait'),
  };
}

function validateApplicationInput(req, current = null) {
  const status = req.body.status ?? current?.status ?? 'pending';
  if (!STATUS_KEYS.has(status)) return '投递状态不合法';
  const round = req.body.interviewRound ?? current?.interview_round ?? '';
  if (round && !INTERVIEW_ROUNDS.includes(round)) return '面试轮次不合法';
  const resumeId = req.body.resumeId;
  if (resumeId) {
    const resume = db.find('resumes', (row) => row.id === resumeId && row.user_id === req.user.id);
    if (!resume) return '关联简历不存在';
  }
  const link = req.body.link ?? current?.link ?? '';
  if (link) {
    try {
      const parsed = new URL(link);
      if (!['http:', 'https:'].includes(parsed.protocol)) return '投递网址链接仅支持 http 或 https';
    } catch {
      return '投递网址链接格式不正确';
    }
  }
  return '';
}

function bumpStatus(applicationId) {
  const app = db.find('applications', (a) => a.id === applicationId);
  if (!app) return;
  const latestInterview = db
    .filter('interviews', (i) => i.application_id === applicationId)
    .sort((a, b) => (b.interview_time || '').localeCompare(a.interview_time || ''))[0];
  const hasExam = db.find('exams', (e) => e.application_id === applicationId);
  const progress = readProgress({}, app);
  if (hasExam) progress.stageExam = true;
  if (latestInterview) {
    progress.stageInterview = true;
    progress.interviewRound = latestInterview.round || progress.interviewRound;
  }
  db.update('applications', (a) => a.id === applicationId, {
    stage_exam: progress.stageExam,
    stage_interview: progress.stageInterview,
    stage_offer_wait: progress.offerWait,
    interview_round: progress.interviewRound,
    final_status: progress.finalStatus,
    status: deriveStatus(progress),
    updated_at: now(),
  });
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
    resumeId: resume?.id || null,
    resumeName: resume?.name || null,
    status: row.status,
    statusLabel: STATUS[row.status] || row.status,
    ...stagesOf(row),
    interviewRound: row.interview_round ?? interviews[0]?.round ?? '',
    finalStatus: row.final_status ?? (FINAL_STATUSES.includes(row.status) ? row.status : ''),
    note: row.note,
    exams,
    interviews,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get('/meta/statuses', (_req, res) => {
  res.json({ statuses: STATUS, interviewRounds: INTERVIEW_ROUNDS });
});

router.get('/', (req, res) => {
  const { status, city, stage } = req.query;
  let apps = db.filter('applications', (a) => a.user_id === req.user.id);
  if (status && status !== 'all') apps = apps.filter((a) => a.status === status);
  if (city && city !== 'all') apps = apps.filter((a) => a.city === city);
  if (stage && stage !== 'all') {
    apps = apps.filter((a) => {
      const s = stagesOf(a);
      if (stage === 'exam') return s.stageExam;
      if (stage === 'interview') return s.stageInterview;
      if (stage === 'offer') return a.status === 'offer';
      return true;
    });
  }
  apps = apps
    .sort((a, b) => (b.apply_date || '').localeCompare(a.apply_date || ''))
    .map(enrich);
  res.json({ applications: apps });
});

router.get('/stats', (req, res) => {
  const apps = db.filter('applications', (a) => a.user_id === req.user.id);

  const total = apps.length;
  // 一个投递岗位：笔试算 1 次、面试算 1 次（不论几面），不再按子记录累加
  const examInvites = apps.filter((a) => stagesOf(a).stageExam).length;
  const interviewInvites = apps.filter((a) => stagesOf(a).stageInterview).length;
  const offers = apps.filter((a) => a.status === 'offer').length;

  const funnel = {
    applied: total,
    exam: examInvites,
    interview: interviewInvites,
    offer: offers,
  };

  const beijingTime = Date.now() + 8 * 3600000;
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(beijingTime - (6 - i) * 86400000).toISOString().slice(0, 10),
  );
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

  const today = days[6];
  const weekCount = trend.reduce((s, x) => s + x.count, 0);
  const todayCount = trend.find((t) => t.date === today)?.count || 0;

  res.json({
    overview: {
      total,
      examInvites,
      interviewInvites,
      offers,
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
  const { company, position, city, applyDate, link, resumeId, note } = req.body || {};
  if (!company || !position || !applyDate) {
    return res.status(400).json({ error: '公司、岗位、投递日期为必填' });
  }
  const invalid = validateApplicationInput(req);
  if (invalid) return res.status(400).json({ error: invalid });
  const progress = readProgress(req.body, null);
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
    status: deriveStatus(progress),
    stage_exam: progress.stageExam,
    stage_interview: progress.stageInterview,
    stage_offer_wait: progress.offerWait,
    interview_round: progress.interviewRound,
    final_status: progress.finalStatus,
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
  const invalid = validateApplicationInput(req, row);
  if (invalid) return res.status(400).json({ error: invalid });
  const progress = readProgress(req.body, row);
  const patch = {
    company: req.body.company ?? row.company,
    position: req.body.position ?? row.position,
    city: req.body.city ?? row.city,
    apply_date: req.body.applyDate ?? row.apply_date,
    link: req.body.link ?? row.link,
    resume_id: req.body.resumeId === undefined ? row.resume_id : req.body.resumeId || null,
    note: req.body.note ?? row.note,
    status: deriveStatus(progress),
    stage_exam: progress.stageExam,
    stage_interview: progress.stageInterview,
    stage_offer_wait: progress.offerWait,
    interview_round: progress.interviewRound,
    final_status: progress.finalStatus,
    updated_at: now(),
  };
  const updated = db.update('applications', (a) => a.id === row.id, patch);
  res.json({ application: enrich(updated) });
});

router.delete('/:id', (req, res) => {
  const row = db.find('applications', (a) => a.id === req.params.id && a.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '记录不存在' });
  db.transaction(() => {
    db.remove('exams', (e) => e.application_id === row.id);
    db.remove('interviews', (i) => i.application_id === row.id);
    db.remove('applications', (a) => a.id === row.id);
  });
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
  db.transaction(() => {
    db.insert('exams', exam);
    if (req.body.result === 'fail') {
      db.update('applications', (a) => a.id === row.id, { final_status: 'rejected' });
    }
    bumpStatus(row.id);
  });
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
  db.transaction(() => {
    db.insert('interviews', interview);
    if (req.body.result === 'fail') {
      db.update('applications', (a) => a.id === row.id, { final_status: 'rejected' });
    }
    bumpStatus(row.id);
  });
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
