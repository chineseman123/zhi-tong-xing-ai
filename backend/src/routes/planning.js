import { asyncRoute } from '../middleware/asyncRoute.js';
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
  emptyCareerState,
  convergenceInfo,
  replaceOnePreview,
  answerJobQuestion,
  answerReportQuestion,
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
  const careerState = row.careerState || null;
  return {
    id: row.id,
    phase: row.phase || (row.messages ? 'ask' : 'legacy'),
    questionIndex: qIndex,
    currentQuestion: CAREER_QUESTIONS[qIndex] || null,
    missing: missingFields(row.answers || []).map((f) => f.key),
    collectFields: COLLECT_FIELDS.map((f) => f.key),
    profile: row.profile || {},
    answers: row.answers || {},
    careerState,
    messages: row.messages || [],
    profileCard: row.profileCard || null,
    previews: row.previews || [],
    report: row.report || null,
    /** 仅本轮点选；用户发送后清除，避免选项悬挂 */
    quickOptions: row.quickOptions || null,
    convergence: convergenceInfo(row.answers || {}, careerState),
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

/** 汇总用户历史咨询：聊过什么、走到哪一步、已收集哪些信息，供开场问候与继承使用 */
function historyDigest(userId, excludeId) {
  const rows = db
    .filter('planning_sessions', (s) => s.user_id === userId && isChatSession(s) && s.id !== excludeId && (s.messages || []).some((m) => m.role === 'user'))
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))
    .slice(0, 6);
  if (!rows.length) return null;
  const mergedAnswers = {};
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.answers || {})) {
      if (k === 'constraintsConfirmed' || v === '' || v === undefined || v === null) continue;
      if (Array.isArray(v) && !v.length) continue;
      if (mergedAnswers[k] === undefined) mergedAnswers[k] = v;
    }
  }
  return {
    sessions: rows.map((r) => ({
      阶段: r.phase === 'report' ? '已出报告' : r.phase === 'preview' ? '方向推荐' : r.phase === 'confirm_profile' ? '画像确认' : '咨询中',
      首条话题: String((r.messages.find((m) => m.role === 'user')?.content) || '').slice(0, 50),
      最近话题: String((r.messages.filter((m) => m.role === 'user').slice(-1)[0]?.content) || '').slice(0, 50),
    })),
    已收集信息: Object.keys(mergedAnswers),
    mergedAnswers,
  };
}

router.get('/questions', (_req, res) => {
  res.json({ questions: CAREER_QUESTIONS });
});

router.post('/sessions', asyncRoute(async (req, res) => {
  const profile = userBaseProfile(req, req.body.profile || {});
  const id = uuid();
  const ts = now();
  const ready = Boolean(profile.education && profile.major);
  const history = historyDigest(req.user.id, id);
  const messages = ready ? await openingMessages(profile, history) : [];
  // 新建对话继承历史会话已收集的信息，避免把聊过的话题再问一遍
  const answers = history ? { ...history.mergedAnswers } : {};
  const careerState = emptyCareerState(profile);
  if (ready) careerState.phase = 'explore';
  const row = {
    id,
    user_id: req.user.id,
    phase: ready ? 'ask' : 'gate',
    questionIndex: 0,
    profile,
    answers,
    careerState,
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
}));

router.get('/sessions/latest', (req, res) => {
  const rows = db
    .filter('planning_sessions', (s) => s.user_id === req.user.id && isChatSession(s))
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  res.json({ session: rows[0] ? serialize(rows[0]) : null });
});

router.get('/sessions', (req, res) => {
  const rows = db
    .filter('planning_sessions', (s) => s.user_id === req.user.id && isChatSession(s))
    .filter((s) => (s.messages || []).some((m) => m.role === 'user'))
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  const list = rows.map((r) => {
    const firstUser = (r.messages || []).find((m) => m.role === 'user');
    const preview = firstUser?.content?.slice(0, 30) || '未开始';
    const phase = r.phase === 'report' ? '已出报告' : r.phase === 'preview' ? '方向推荐' : r.phase === 'confirm_profile' ? '画像确认' : '咨询中';
    return {
      id: r.id,
      phase: r.phase,
      phaseLabel: phase,
      preview,
      updatedAt: r.updated_at,
      createdAt: r.created_at,
    };
  });
  res.json({ sessions: list });
});

router.get('/sessions/:id', (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  res.json({ session: serialize(row) });
});

// 删除历史咨询：报告内嵌在会话中，随会话一并删除
router.delete('/sessions/:id', (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  db.remove('planning_sessions', (s) => s.id === row.id);
  res.json({ ok: true });
});

// 回访换问候：会话还没被用户回复过时，重新生成一句基于历史咨询的开场
router.post('/sessions/:id/regreet', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  if (row.phase !== 'ask' || (row.messages || []).some((m) => m.role === 'user')) {
    return res.json({ session: serialize(row) });
  }
  const messages = await openingMessages(row.profile, historyDigest(req.user.id, row.id));
  const latest = db.find('planning_sessions', (s) => s.id === row.id);
  if (!latest) return res.status(404).json({ error: '会话不存在' });
  if (latest !== row) return res.json({ session: serialize(latest) });
  const updated = db.updateCurrent('planning_sessions', row, { messages });
  res.json({ session: serialize(updated) });
}));

router.patch('/sessions/:id/gate', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  const profile = { ...(row.profile || {}), ...(req.body || {}) };
  if (!profile.education || !profile.major) {
    return res.status(400).json({ error: '请至少填写学历和专业' });
  }
  const messages = await openingMessages(profile);
  const careerState = emptyCareerState(profile);
  careerState.phase = 'explore';
  const updated = db.transaction(() => {
    db.update('users', (u) => u.id === req.user.id, {
      education: profile.education,
      major: profile.major,
      city: profile.city || '',
      stage: profile.stage || '',
      name: profile.name || row.profile?.name,
    });
    return db.updateCurrent('planning_sessions', row, {
      profile,
      phase: 'ask',
      messages,
      careerState,
      answers: {},
      profileCard: null,
      previews: [],
      report: null,
      quickOptions: null,
      updated_at: now(),
    });
  });
  res.json({ session: serialize(updated) });
}));

router.post('/sessions/:id/message', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  if (!isChatSession(row) || row.phase === 'legacy') {
    return res.status(409).json({ error: '这是旧版问卷会话，请点「重新开始一轮」' });
  }
  if (row.phase === 'gate') {
    return res.status(400).json({ error: '请先补全学历和专业' });
  }
  // 报告已生成：允许围绕报告继续对话，不改变 phase
  if (row.phase === 'report') {
    const question = String(req.body.content || '').trim();
    if (!question) return res.status(400).json({ error: '请先说点什么' });
    const { content: answer, reasoning: reportReasoning } = await answerReportQuestion({
      profile: row.profile,
      answers: row.answers,
      report: row.report,
      history: row.messages || [],
      question,
    });
    const updated = db.updateCurrent('planning_sessions', row, {
      messages: [
        ...(row.messages || []),
        { role: 'user', content: question },
        { role: 'assistant', content: answer, reasoning: reportReasoning },
      ],
      updated_at: now(),
    });
    return res.json({ session: serialize(updated) });
  }
  if (row.phase !== 'ask') {
    return res.status(400).json({ error: `当前在「${row.phase}」阶段，还不能用输入框提问` });
  }

  const picked = Array.isArray(req.body.constraints) ? req.body.constraints : [];
  const pickedOptions = Array.isArray(req.body.pickedOptions) ? req.body.pickedOptions : picked;
  let userText = String(req.body.content || '').trim();
  if (!userText && pickedOptions.length) {
    const looksConstraint = pickedOptions.some((x) =>
      /销售|重复机械|高压加班|应酬|户外/.test(String(x)),
    );
    if (row.quickOptions?.multi === false) userText = pickedOptions[0];
    else if (looksConstraint) userText = `我不能接受：${pickedOptions.join('、')}`;
    else userText = pickedOptions.join('、');
  }
  if (!userText) return res.status(400).json({ error: '请先说点什么' });

  let answers = { ...(row.answers || {}) };
  // 点选禁忌类选项时立刻写入，避免旧 missing.constraints 长期不清
  if (
    pickedOptions.length &&
    /不能接受|禁忌|销售性质|高压加班|应酬|重复机械|户外/.test(userText + pickedOptions.join(''))
  ) {
    answers.constraints = [...new Set([...(answers.constraints || []), ...pickedOptions])];
    answers.constraintsConfirmed = true;
  }

  const messages = [...(row.messages || []), { role: 'user', content: userText }];
  const turn = await converseTurn({
    profile: row.profile,
    answers,
    careerState: row.careerState || emptyCareerState(row.profile),
    messages: row.messages || [],
    userText,
  });

  messages.push({ role: 'assistant', content: turn.reply, reasoning: turn.reasoning || '' });

  let phase = 'ask';
  let profileCard = row.profileCard;
  let careerState = turn.careerState;
  // 仅挂载本轮新选项；用户已答完上一题，旧选项必须清空
  let quickOptions = turn.ready ? null : turn.quickOptions || null;

  if (turn.ready) {
    profileCard =
      turn.profileCard ||
      (await buildProfileCard({
        profile: row.profile,
        answers: turn.answers,
        careerState: turn.careerState,
      }));
    careerState = {
      ...careerState,
      profileCard,
      phase: 'confirm_profile',
      readyForRecommendation: true,
    };
    // Avoid double-dumping the full card into chat; short pointer only if reply didn't already mention it
    if (!/画像|准不准|确认/.test(turn.reply)) {
      messages.push({
        role: 'assistant',
        content: `画像卡摘要：\n\n${profileCard.text}\n\n对的话说「准确」或点按钮；要改直接打字。`,
      });
    } else if (profileCard.text && !turn.reply.includes(profileCard.text.slice(0, 20))) {
      messages.push({
        role: 'assistant',
        content: `${profileCard.text}\n\n${profileCard.confirmPrompt || '以上理解和你的实际情况一致吗？哪些地方需要修改？'}`,
      });
    }
    phase = 'confirm_profile';
    quickOptions = null;
  }

  // 回访问候先返回时，仅替换开场白，不应阻止用户保存首条回答。
  const current = db.find('planning_sessions', (s) => s.id === row.id);
  const onlyGreetingChanged = current && current.phase === 'ask' && current.answers === row.answers &&
    !current.messages.some((m) => m.role === 'user');
  if (onlyGreetingChanged && current !== row) messages[0] = current.messages[0];
  const updated = db.updateCurrent('planning_sessions', onlyGreetingChanged ? current : row, {
    answers: turn.answers,
    careerState,
    messages,
    questionIndex: Math.max(0, 4 - missingFields(turn.answers).length),
    phase,
    profileCard,
    quickOptions,
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
}));

router.post('/sessions/:id/wrap-up', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  if (row.phase !== 'ask') {
    return res.status(400).json({ error: `当前在「${row.phase}」阶段，不需要再收口` });
  }
  if (!(row.messages || []).some((m) => m.role === 'user')) {
    return res.status(400).json({ error: '先随便聊一两句你的情况，我才有东西可以整理' });
  }

  const baseState = row.careerState || emptyCareerState(row.profile);
  const profileCard = await buildProfileCard({
    profile: row.profile,
    answers: row.answers || {},
    careerState: { ...baseState, profileCard: null },
  });
  const careerState = {
    ...baseState,
    profileCard,
    phase: 'confirm_profile',
    readyForRecommendation: true,
    offTopicStreak: 0,
  };
  const messages = [
    ...(row.messages || []),
    {
      role: 'assistant',
      content: `好，先按目前聊到的整理一版画像，没聊到的标成「待补充」：\n\n${profileCard.text}\n\n${profileCard.confirmPrompt || '以上理解和你的实际情况一致吗？哪些地方需要修改？'}`,
    },
  ];
  const updated = db.updateCurrent('planning_sessions', row, {
    careerState,
    messages,
    phase: 'confirm_profile',
    profileCard,
    quickOptions: null,
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
}));

router.post('/sessions/:id/confirm-profile', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });

  const action = req.body.action || 'ok';
  const messages = [...(row.messages || [])];
  let careerState = row.careerState || emptyCareerState(row.profile);

  if (action === 'edit') {
    const note = String(req.body.content || '').trim();
    if (!note) return res.status(400).json({ error: '请写出要修改的内容' });
    const profile = { ...row.profile };
    const answers = {
      ...row.answers,
      profileCorrection: [row.answers?.profileCorrection, note].filter(Boolean).join('\n'),
    };
    // 仅同步明确的城市修改。自由文本保留原话，供画像重建和后续确认。
    const city = note.match(/^(?:请)?(?:把|将)?(?:我的)?(?:意向|目标|求职)城市\s*(?:改成|改为|换成|换为|是|[:：])\s*([\p{L}·]{2,12})[。！!]?$/u)?.[1];
    if (city) {
      profile.city = city;
      careerState = {
        ...careerState,
        background: { ...careerState.background, targetCities: [city] },
        constraints: { ...careerState.constraints, targetCities: [city] },
      };
    }
    messages.push({ role: 'user', content: `画像要改：${note}` });
    careerState = {
      ...careerState,
      profileConfirmed: false,
      profileCard: null,
      phase: 'explore',
      uncertainties: {
        ...(careerState.uncertainties || {}),
        highImpactUnknowns: [
          ...(careerState.uncertainties?.highImpactUnknowns || []),
          `用户要求修改画像：${note}`,
        ],
      },
    };
    const profileCard = await buildProfileCard({
      profile,
      answers,
      careerState,
    });
    careerState.profileCard = profileCard;
    careerState.phase = 'confirm_profile';
    messages.push({
      role: 'assistant',
      content: `已记录你的修改，请核对画像：\n\n${profileCard.text}\n\n这次对了吗？对就点「准确」。`,
    });
    const updated = db.updateCurrent('planning_sessions', row, {
      profile,
      answers,
      profileCard,
      careerState,
      messages,
      phase: 'confirm_profile',
      updated_at: now(),
    });
    return res.json({ session: serialize(updated) });
  }

  messages.push({ role: 'user', content: '画像准确' });
  messages.push({
    role: 'assistant',
    content:
      '好。下面是第一轮方向地图：优先对口，必要时相邻转行，并可能有一个你未必想到的隐藏机会。请标记感兴趣或不感兴趣；薪资请以当地招聘为准（当前未做实时核验）。',
  });

  careerState = {
    ...careerState,
    profileConfirmed: true,
    phase: 'recommend',
  };

  const previews = (
    await generatePreviews({
      profile: row.profile,
      answers: row.answers,
      profileCard: row.profileCard,
      careerState,
    })
  ).map((p, i) => ({ id: p.id || `${i}-${p.title}`, ...p, feedback: p.feedback ?? null, intro: p.intro ?? null }));

  careerState.recommendation = {
    ...(careerState.recommendation || {}),
    directions: previews,
  };

  const updated = db.updateCurrent('planning_sessions', row, {
    phase: 'preview',
    previews,
    careerState,
    messages,
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
}));

router.post('/sessions/:id/preview-feedback', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  const { previewId, feedback } = req.body || {};
  const previews = (row.previews || []).map((p) =>
    p.id === previewId && feedback !== 'ask' ? { ...p, feedback } : p,
  );

  let intro = null;
  if (feedback === 'ask') {
    const item = previews.find((p) => p.id === previewId);
    if (item) {
      intro = await explainPreview({
        profile: row.profile,
        answers: row.answers,
        item,
        careerState: row.careerState,
      });
      const idx = previews.findIndex((p) => p.id === previewId);
      if (idx >= 0) previews[idx] = { ...previews[idx], intro: intro.content, introReasoning: intro.reasoning };
    }
  }

  const careerState = {
    ...(row.careerState || emptyCareerState(row.profile)),
    recommendation: {
      directions: previews,
      userFeedback: [
        ...((row.careerState?.recommendation?.userFeedback || [])),
        { previewId, feedback, at: now() },
      ],
      confirmedDirections: previews.filter((p) => p.feedback === 'like').map((p) => p.id),
      rejectedDirections: previews.filter((p) => p.feedback === 'dislike').map((p) => p.id),
    },
  };

  const updated = db.updateCurrent('planning_sessions', row, {
    previews,
    careerState,
    updated_at: now(),
  });
  res.json({ session: serialize(updated), intro });
}));

/** 单个方向不满意：只换掉这一个，其他保留 */
router.post('/sessions/:id/previews/:previewId/replace', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  if (row.phase !== 'preview') return res.status(400).json({ error: '当前不在方向推荐阶段' });

  const previews = [...(row.previews || [])];
  const idx = previews.findIndex((p) => p.id === req.params.previewId);
  if (idx < 0) return res.status(404).json({ error: '方向不存在' });

  const exclude = previews.map((p) => p.title);
  const fresh = await replaceOnePreview({
    profile: row.profile,
    answers: row.answers,
    profileCard: row.profileCard,
    careerState: row.careerState,
    exclude,
  });
  if (!fresh) return res.status(502).json({ error: '暂时没有新的方向可换，稍后再试' });

  previews[idx] = {
    ...fresh,
    id: `${Date.now()}-${fresh.title}`,
    feedback: null,
    intro: null,
    chat: [],
  };

  const careerState = {
    ...(row.careerState || emptyCareerState(row.profile)),
    recommendation: {
      ...(row.careerState?.recommendation || {}),
      directions: previews,
    },
  };
  const updated = db.updateCurrent('planning_sessions', row, {
    previews,
    careerState,
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
}));

/** 岗位详情内追问对话 */
router.post('/sessions/:id/previews/:previewId/chat', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });

  const previews = [...(row.previews || [])];
  const idx = previews.findIndex((p) => p.id === req.params.previewId);
  if (idx < 0) return res.status(404).json({ error: '方向不存在' });

  const question = String(req.body.content || '').trim();
  if (!question) return res.status(400).json({ error: '请先输入问题' });

  const item = previews[idx];
  const { content: reply, reasoning: jobReasoning } = await answerJobQuestion({
    profile: row.profile,
    answers: row.answers,
    careerState: row.careerState,
    item,
    history: item.chat || [],
    question,
  });
  previews[idx] = {
    ...item,
    chat: [...(item.chat || []), { role: 'user', content: question }, { role: 'assistant', content: reply, reasoning: jobReasoning }],
  };
  const updated = db.updateCurrent('planning_sessions', row, {
    previews,
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
}));

router.post('/sessions/:id/report', asyncRoute(async (req, res) => {
  const row = db.find('planning_sessions', (s) => s.id === req.params.id && s.user_id === req.user.id);
  if (!row) return res.status(404).json({ error: '会话不存在' });
  const report = await generateCareerReport({
    profile: row.profile,
    answers: row.answers,
    profileCard: row.profileCard,
    previews: row.previews,
    careerState: row.careerState,
  });
  const messages = [
    ...(row.messages || []),
    {
      role: 'assistant',
      content: '已根据你确认过的画像和预推荐，生成规划报告（网页版）。薪资请以当地招聘信息为准。',
    },
  ];
  const careerState = {
    ...(row.careerState || {}),
    phase: 'deepen',
  };
  const updated = db.updateCurrent('planning_sessions', row, {
    report,
    messages,
    careerState,
    phase: 'report',
    status: 'completed',
    updated_at: now(),
  });
  res.json({ session: serialize(updated) });
}));

export default router;
