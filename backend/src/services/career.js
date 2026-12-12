import { hasLlm } from './ai.js';
import { industryClosedList, industries, resolveMajor } from './catalog.js';
import { buildExploreSystemPrompt, buildRecommendSystemPrompt, NAMING_RULE } from './careerPrompts.js';
import { pickEvidence, toDataBasis } from './knowledge.js';
import {
  emptyCareerState,
  applyStatePatch,
  deriveLegacyAnswers,
} from './careerState.js';

export const CAREER_QUESTIONS = [
  {
    key: 'interests',
    text: '成长过程中，除了娱乐活动外，你对什么活动长期感兴趣？说 2～3 个就行。',
  },
  {
    key: 'persistence',
    text: '上面这些里，有没有你坚持投入过一段时间的？也可以补充其他你自发长期坚持的事。',
  },
  {
    key: 'flow',
    text: '有没有哪件事做的时候很投入、结束后有成就感？举 1～2 件即可。',
  },
  {
    key: 'strengths',
    text: '你觉得自己擅长什么？更喜欢和人交流，还是更喜欢和数字、设备、流程打交道？',
  },
  {
    key: 'values',
    text: '找工作时你最看重哪两到三个？比如薪资、成长空间、稳定、氛围、加班少。',
  },
  {
    key: 'constraints',
    text: '这些里有没有完全不能接受的？可以多选，没有也可以直接说没有。',
    type: 'multi',
    options: ['销售性质', '重复机械', '高压加班', '应酬社交', '户外工作'],
  },
];

export const COLLECT_FIELDS = [
  { key: 'interests', hint: '一件真正愿意长期投入的事（学习、项目、学生工作都可以）' },
  { key: 'strengths', hint: '自己觉得擅长什么，以及更想跟人协作还是跟数字/设备/流程打交道' },
  { key: 'values', hint: '找工作时最看重的两三个点（薪资、成长、稳定、氛围、少加班等）' },
  { key: 'constraints', hint: '绝对不能接受的工作类型；没有就明确说没有' },
];

export const DEFAULT_CONSTRAINT_OPTIONS = ['销售性质', '重复机械', '高压加班', '应酬社交', '户外工作'];

/** 从第几轮起建议收口出画像卡（仅展示用，不再强制） */
export const SOFT_TURN_LIMIT = 6;
/** 已改为时长制：前端在 10 分钟时提示出报告，不再按轮次强制收口 */
export const HARD_TURN_LIMIT = 999;
/** 连续跑题达到该轮数后，由后端直接拉回下一个待收集问题 */
export const OFF_TOPIC_LIMIT = 2;

/** statePatch 原子值可能是 {value,...} 对象，统一取文本 */
function asText(x) {
  if (typeof x === 'string') return x;
  if (x && typeof x === 'object' && 'value' in x) return asText(x.value);
  return '';
}

/** 汇总证据检索关键词：去重、去短词 */
function evidenceTerms(parts) {
  return [
    ...new Set(
      parts
        .map(asText)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2),
    ),
  ];
}

function userCity(profile, state) {
  return profile?.city || state?.background?.targetCities?.[0] || state?.constraints?.targetCities?.[0] || '';
}

export function convergenceInfo(answers = {}, careerState = null) {
  const miss = missingFields(answers);
  const turn = careerState?.turn || 0;
  return {
    turn,
    softLimit: SOFT_TURN_LIMIT,
    hardLimit: HARD_TURN_LIMIT,
    collected: COLLECT_FIELDS.length - miss.length,
    total: COLLECT_FIELDS.length,
    missing: miss.map((f) => f.key),
    offTopicStreak: careerState?.offTopicStreak || 0,
  };
}

const PULL_BACK_QUESTIONS = {
  interests: [
    '说回你自己：有没有哪件事是你做着不觉得累、做完还想接着做的？学习、项目、学生工作都算。',
    '换个角度问：过去一两年里，你主动花时间最多的一件正事是什么？',
  ],
  strengths: [
    '说回你自己：有没有什么事别人觉得麻烦，你反而比较容易做好？',
    '你更享受跟人沟通协作，还是跟数据、代码、设备、流程打交道？',
  ],
  values: [
    '说回找工作：高收入、稳定、成长快、不加班、氛围好，这里面你最想保留哪两个？',
    '如果两份工作只能选一份，一份钱多但累，一份稳定但涨得慢，你会怎么选？',
  ],
  constraints: [
    '这些工作方式里，有没有你完全不能接受的？可以多选，没有也直接说。',
  ],
};

function pullBackQuestion(answers, turn = 0) {
  const next = missingFields(answers)[0];
  if (!next) return '说回你的职业方向：还有什么会明显影响你选工作的事，是我还没问到的？';
  const list = PULL_BACK_QUESTIONS[next.key] || [`说回你的职业规划：${next.hint}，你怎么看？`];
  return list[turn % list.length];
}

function normalizeQuickOptions(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const options = Array.isArray(raw.options)
    ? raw.options.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
    : [];
  if (!options.length) return null;
  return {
    options,
    multi: Boolean(raw.multi),
    allowOther: raw.allowOther !== false,
  };
}

/** 顾问明确在问「硬禁忌」时才允许挂出禁忌选项 */
const CONSTRAINT_ASK = /不能接受|完全不接受|工作禁忌|绝对不想|无法接受|排斥|不接受|不能忍受/;

/** If the advisor is clearly asking about hard rejects, attach chip options for this turn only. */
function maybeConstraintQuickOptions(reply, answers) {
  if (answers?.constraintsConfirmed || (answers?.constraints || []).length) return null;
  if (!CONSTRAINT_ASK.test(String(reply || ''))) {
    return null;
  }
  return {
    options: [...DEFAULT_CONSTRAINT_OPTIONS],
    multi: true,
    allowOther: true,
  };
}

/** 模型给的选项若与本轮问题语义不符（问的是擅长/兴趣，却给禁忌选项），直接丢弃 */
function sanitizeQuickOptions(reply, qo) {
  if (!qo) return null;
  const isConstraintSet = qo.options.some((o) => DEFAULT_CONSTRAINT_OPTIONS.includes(o));
  if (isConstraintSet && !CONSTRAINT_ASK.test(String(reply || ''))) return null;
  return qo;
}

function envKey() {
  return process.env.DEEPSEEK_API_KEY || '';
}

function envBase() {
  return (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
}

function envModel() {
  return process.env.DEEPSEEK_MODEL || 'deepseek-chat';
}

async function llmChat(messages, { temperature = 0.5, json = false, thinking = true } = {}) {
  if (!envKey()) throw new Error('DEEPSEEK_API_KEY not configured');
  const body = {
    model: envModel(),
    messages,
    ...(json ? { response_format: { type: 'json_object' } } : {}),
  };
  if (thinking) {
    body.thinking = { type: 'enabled' };
    body.reasoning_effort = 'medium';
  } else {
    body.temperature = temperature;
  }
  const res = await fetch(`${envBase()}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${envKey()}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`DeepSeek API error ${res.status}: ${text}`);
  }
  const data = await res.json();
  const msg = data.choices?.[0]?.message || {};
  return {
    content: msg.content || '',
    reasoning: msg.reasoning_content || '',
  };
}

function parseJson(text) {
  const trimmed = String(text || '').trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fence ? fence[1] : trimmed;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  const body = start >= 0 && end > start ? raw.slice(start, end + 1) : raw;
  return JSON.parse(body);
}

export function missingFields(answers = {}) {
  return COLLECT_FIELDS.filter((f) => {
    const v = answers[f.key];
    if (Array.isArray(v)) return v.length === 0 && answers.constraintsConfirmed !== true;
    return !String(v || '').trim();
  });
}

function bansSales(answers, careerState) {
  const list = [
    ...(answers?.constraints || []),
    ...(careerState?.constraints?.absoluteRejects || []).map((x) => (x?.value != null ? x.value : x)),
  ];
  return list.some((c) => String(c).includes('销售') || String(c).includes('应酬'));
}

function filterPreviews(items, answers, careerState) {
  const salesBan = bansSales(answers, careerState);
  return (items || []).filter((item) => {
    const blob = `${item.family || ''}${item.roleFamily || ''}${item.title || ''}${item.industry || ''}`;
    if (salesBan && /销售|客户成功|商务|BD|营销/.test(blob)) return false;
    return true;
  });
}

function mergeAnswers(prev, patch) {
  const next = { ...prev };
  if (!patch || typeof patch !== 'object') return next;
  for (const f of COLLECT_FIELDS) {
    if (patch[f.key] === undefined || patch[f.key] === null || patch[f.key] === '') continue;
    if (f.key === 'constraints') {
      const raw = patch.constraints;
      if (Array.isArray(raw)) next.constraints = raw;
      else if (typeof raw === 'string') {
        if (/^(?:没有|无|都能接受|都可以|没有禁忌|没有不能接受的)[。！! ]*$/.test(raw.trim())) {
          next.constraints = [];
          next.constraintsConfirmed = true;
        } else next.constraints = raw.split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
      }
    } else {
      next[f.key] = String(patch[f.key]).trim();
    }
  }
  return next;
}

function fallbackOpening(profile) {
  const name = profile.name || '你';
  const major = profile.major || '你的专业';
  const city = profile.city ? `、在${profile.city}` : '';
  return `${name}你好，看到你是${major}${city}，我们先花几分钟把方向聊清楚，再给你几条可讨论的岗位。你现在最卡的是「不知道适合干什么」，还是「有方向但不知道怎么进去」？`;
}

// 开场白控制在 100 字左右，超出时按句子截断，避免用户没耐心看完
function shortenOpening(text, max = 130) {
  const t = String(text || '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const idx = Math.max(cut.lastIndexOf('？'), cut.lastIndexOf('。'), cut.lastIndexOf('！'));
  return idx >= 50 ? cut.slice(0, idx + 1) : `${cut}…`;
}

export async function openingMessages(profile, history = null) {
  if (hasLlm() && envKey()) {
    try {
      const context = { 登记信息: profile };
      if (history && history.sessions?.length) context.历史咨询 = history;
      const { content, reasoning } = await llmChat(
        [
          {
            role: 'system',
            content: (history && history.sessions?.length
              ? '你是对面坐着的职业顾问，用户回访。开场控制在 100 字左右（最多 120 字、2～3 句）：结合历史咨询摘要，用自己的话点出你对他的了解和上次聊到哪儿，再问他这次最想推进的一件事。每次措辞都要不一样。历史里已经聊过的话题（兴趣、能力、禁忌、目标等已收集信息）绝不能再当新问题重复问。不要报完整档案、不要长篇自我介绍、不要荐岗。只输出正文。'
              : '你是对面坐着的职业顾问。开场控制在 100 字左右（最多 120 字、2～3 句）：点一下专业或城市即可，不要报完整档案。简短说明会先画像再给方向。问他此刻最卡的一件事。不要自我介绍长篇、不要荐岗。只输出正文。') + NAMING_RULE,
          },
          { role: 'user', content: JSON.stringify(context) },
        ],
        { temperature: history && history.sessions?.length ? 0.95 : 0.7 },
      );
      if (content.trim()) return [{ role: 'assistant', content: shortenOpening(content), reasoning }];
    } catch {
      /* fallback */
    }
  }
  return [{ role: 'assistant', content: fallbackOpening(profile) }];
}

function fallbackExplore(userText, careerState, answers) {
  const miss = missingFields(answers);
  const ready = miss.length === 0 && (careerState?.uncertainties?.highImpactUnknowns || []).length === 0;
  if (ready) {
    return {
      reply: '信息差不多够了。我整理一张画像卡，请你确认准不准。',
      ready: true,
      action: 'emit_profile_card',
      quickOptions: null,
    };
  }
  const next = miss[0];
  const hint = next?.hint || '对工作内容或环境，有没有你明确不能接受的？';
  const reply = next?.key === 'constraints'
    ? '这些工作方式里，有没有你完全不能接受的？可以多选，没有也直接说。'
    : `想再确认一件事：${hint}`;
  return {
    reply,
    ready: false,
    action: 'probe',
    quickOptions:
      next?.key === 'constraints'
        ? { options: [...DEFAULT_CONSTRAINT_OPTIONS], multi: true, allowOther: true }
        : null,
  };
}

function profileCardFromState(profile, careerState, parsedCard) {
  if (parsedCard && (parsedCard.text || parsedCard.confirmedFacts)) {
    const text =
      parsedCard.text ||
      [
        ...(parsedCard.confirmedFacts || []),
        ...(parsedCard.workPreferences?.likes || []).map((x) => `喜欢：${x}`),
        ...(parsedCard.hardConstraints || []).map((x) => `约束：${x}`),
      ]
        .filter(Boolean)
        .join('。');
    return {
      ...parsedCard,
      text: text || '画像卡',
      tags: Array.isArray(parsedCard.tags) ? parsedCard.tags : [],
    };
  }

  const a = deriveLegacyAnswers(careerState, {});
  return {
    text: `${profile.name || '你'}：${profile.education || ''} ${profile.major || ''}，意向${profile.city || '城市不限'}，阶段为${profile.stage || '未填'}。兴趣/投入：${a.interests || '待补充'}。擅长：${a.strengths || '待补充'}。看重：${a.values || '待补充'}。不接受：${(a.constraints || []).join('、') || '暂无'}。`,
    tags: [profile.major, profile.stage, a.constraints?.length ? '有硬约束' : null].filter(Boolean),
    confirmPrompt: '以上理解和你的实际情况一致吗？哪些地方需要修改？',
  };
}

/**
 * Stage-1 conversational turn with CareerState + protocol docs.
 */
export async function converseTurn({
  profile,
  answers = {},
  careerState,
  messages = [],
  userText,
}) {
  let state = careerState && careerState.schemaVersion ? structuredClone(careerState) : emptyCareerState(profile);
  state.background = {
    ...state.background,
    name: profile.name || state.background.name,
    education: profile.education || state.background.education,
    major: profile.major || state.background.major,
    jobSeekerStage: profile.stage || state.background.jobSeekerStage,
    targetCities: profile.city ? [profile.city] : state.background.targetCities,
  };
  state.turn = (state.turn || 0) + 1;

  // No-LLM heuristic: fill the next missing field with the raw reply (LLM path extracts properly instead)
  const heuristicAnswers = () => {
    const missBefore = missingFields(answers);
    if (missBefore[0]?.key === 'constraints') return mergeAnswers(answers, { constraints: userText });
    if (missBefore[0]) return mergeAnswers(answers, { [missBefore[0].key]: userText });
    return { ...answers };
  };

  if (!hasLlm() || !envKey()) {
    const nextAnswers = heuristicAnswers();
    const fb = fallbackExplore(userText, state, nextAnswers);
    if (!fb.ready && state.turn >= HARD_TURN_LIMIT) {
      fb.ready = true;
      fb.action = 'emit_profile_card';
      fb.reply = '我们已经聊了不少，先把目前了解到的整理成画像卡，没聊到的标成「待补充」，你看看准不准。';
      fb.quickOptions = null;
    }
    state.legacyAnswers = { ...state.legacyAnswers, ...nextAnswers };
    state.readyForRecommendation = fb.ready;
    let profileCard = null;
    if (fb.ready) {
      profileCard = profileCardFromState(profile, state, null);
      state.profileCard = profileCard;
      state.phase = 'confirm_profile';
    }
    return {
      reply: fb.reply,
      answers: nextAnswers,
      careerState: state,
      ready: fb.ready,
      action: fb.action,
      profileCard,
      quickOptions: fb.quickOptions || null,
    };
  }

  let nextAnswers = { ...answers };
  try {
    const conv = convergenceInfo(answers, state);
    const history = (messages || [])
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-8)
      .map((m) => `${m.role === 'user' ? '用户' : '顾问'}：${m.content}`)
      .join('\n');

    const { content, reasoning } = await llmChat(
      [
        { role: 'system', content: buildExploreSystemPrompt() },
        {
          role: 'user',
          content: JSON.stringify({
            当前阶段: 'explore',
            登记信息: profile,
            CareerState: state,
            兼容旧答案字段: answers,
            最近对话: history,
            用户本轮: userText,
            可引用证据: pickEvidence({
              city: userCity(profile, state),
              terms: evidenceTerms([
                ...(state.careerIntent?.clearTargets || []),
                ...(state.careerIntent?.considering || []),
                profile.major,
              ]),
              limit: 3,
            }),
            收敛状态: {
              当前轮次: conv.turn,
              建议收口轮次: conv.softLimit,
              强制收口轮次: conv.hardLimit,
              画像必需项已覆盖: `${conv.collected}/${conv.total}`,
              尚缺: conv.missing,
              连续跑题轮数: conv.offTopicStreak,
            },
            要求:
              '只输出一个 JSON。userVisible.reply 一轮一事，禁止复述完整档案，禁止用「记下了」作每轮承接。statePatch 只含有证据更新。封闭多选题可填 userVisible.quickOptions，否则为 null。信息足够则 action=emit_profile_card 并给 profileCard。必须在 decision.onTopic 填布尔值：用户本轮是否在谈与求职/职业选择相关的信息。收敛规则见系统提示「对话收敛」一节，当前轮次≥建议收口轮次时优先 emit_profile_card。',
          }),
        },
      ],
      { json: true, temperature: 0.65 },
    );

    const parsed = parseJson(content);
    if (parsed.decision?.onTopic !== false) nextAnswers = heuristicAnswers();
    state = applyStatePatch(state, parsed.statePatch || {});
    if (parsed.decision?.readyForRecommendation) state.readyForRecommendation = true;

    // Sync legacy extract if model still returns old-style extract
    if (parsed.extract) nextAnswers = mergeAnswers(nextAnswers, parsed.extract);
    if (parsed.statePatch?.legacyAnswers) {
      nextAnswers = mergeAnswers(nextAnswers, parsed.statePatch.legacyAnswers);
    }
    nextAnswers = deriveLegacyAnswers(state, nextAnswers);
    state.legacyAnswers = { ...state.legacyAnswers, ...nextAnswers };

    let reply = String(parsed.userVisible?.reply || parsed.reply || '').trim();
    let profileCard = null;
    let action = parsed.action || 'probe';
    let ready =
      action === 'emit_profile_card' ||
      Boolean(parsed.decision?.readyForRecommendation) ||
      Boolean(parsed.userVisible?.profileCard);

    const offTopic = parsed.decision?.onTopic === false;
    state.offTopicStreak = offTopic ? (state.offTopicStreak || 0) + 1 : 0;

    if (!ready && state.turn >= HARD_TURN_LIMIT) {
      ready = true;
      action = 'emit_profile_card';
      reply = '我们已经聊了不少，先把目前了解到的整理成画像卡，没聊到的标成「待补充」，你看看准不准。';
    } else if (!ready && state.offTopicStreak >= OFF_TOPIC_LIMIT) {
      const pullBack = pullBackQuestion(nextAnswers, state.turn);
      const reaction = reply.split(/(?<=[。！？!?])/)[0] || '';
      reply = reaction && !/[？?]/.test(reaction) ? `${reaction}${pullBack}` : pullBack;
      state.offTopicStreak = 0;
    }

    let quickOptions = null;
    if (ready) {
      const parsedCard = parsed.userVisible?.profileCard || parsed.profileCard;
      profileCard = parsedCard
        ? profileCardFromState(profile, state, parsedCard)
        : await buildProfileCard({ profile, answers: nextAnswers, careerState: { ...state, profileCard: null } });
      state.profileCard = profileCard;
      state.phase = 'confirm_profile';
      state.readyForRecommendation = true;
      if (!reply) reply = '信息差不多够了。我整理了一张画像卡，请你看准不准。';
    } else if (!reply) {
      const fb = fallbackExplore(userText, state, nextAnswers);
      reply = fb.reply;
      quickOptions = fb.quickOptions || null;
    } else {
      quickOptions =
        sanitizeQuickOptions(reply, normalizeQuickOptions(parsed.userVisible?.quickOptions)) ||
        maybeConstraintQuickOptions(reply, nextAnswers);
    }

    return {
      reply,
      answers: nextAnswers,
      careerState: state,
      ready: Boolean(ready),
      action,
      profileCard,
      quickOptions,
      selfReview: parsed.selfReview || null,
      reasoning,
    };
  } catch (err) {
    nextAnswers = heuristicAnswers();
    const fb = fallbackExplore(userText, state, nextAnswers);
    state.legacyAnswers = { ...state.legacyAnswers, ...nextAnswers };
    return {
      reply: `${fb.reply}（模型暂不可用：${err.message}）`,
      answers: nextAnswers,
      careerState: state,
      ready: fb.ready,
      action: fb.action,
      profileCard: null,
      quickOptions: fb.quickOptions || null,
    };
  }
}

export async function buildProfileCard({ profile, answers, careerState }) {
  if (careerState?.profileCard?.text) return careerState.profileCard;
  const state = careerState || emptyCareerState(profile);
  const fallback = profileCardFromState(profile, { ...state, legacyAnswers: answers }, null);
  if (answers?.profileCorrection) fallback.text += `\n用户修正（以最新为准）：${answers.profileCorrection}`;

  if (!hasLlm() || !envKey()) return fallback;

  try {
    const { content, reasoning } = await llmChat(
      [
        {
          role: 'system',
          content:
            '根据 CareerState/答案写职业探索画像卡 JSON：text(80～160字中文摘要), tags[3～6], confirmedFacts[], workPreferences{likes,dislikes}, hardConstraints[], openQuestions[], confirmPrompt。不要人格标签，不要荐岗。' + NAMING_RULE,
        },
        { role: 'user', content: JSON.stringify({ profile, answers, careerState: state }) },
      ],
      { json: true },
    );
    const parsed = parseJson(content);
    return { ...profileCardFromState(profile, state, parsed), reasoning };
  } catch {
    return fallback;
  }
}

function defaultJobsForIndustry(ind) {
  const key = `${ind.l1}${ind.l2}`;
  if (/电子|通信|半导体|计算机|自动化/.test(key)) {
    return { family: '技术', title: '硬件/嵌入式/测试工程师', entryPath: '对口实习或项目作品' };
  }
  if (/医药|医疗|生物/.test(key)) {
    return { family: '技术', title: '研发/注册/临床支持', entryPath: '实验室或医院实习' };
  }
  if (/金融|银行|证券/.test(key)) {
    return { family: '职能', title: '分析/运营岗', entryPath: '证书+实习' };
  }
  if (/法律|咨询|人力|公务员/.test(key)) {
    return { family: '职能', title: '助理/顾问/基层岗', entryPath: '对口实习或考试' };
  }
  return { family: '技术', title: '工艺/质量/产品工程师', entryPath: '对口实习' };
}

function fallbackPreviews(profile, answers) {
  const major = resolveMajor(profile.major);
  const picked = industries
    .filter((i) => {
      const blob = `${i.l1}${i.l2}${major?.l1 || ''}${major?.l2 || ''}${profile.major || ''}`;
      return /电子|机械|电气|汽车|通信|计算机|材料|医药|化工/.test(blob);
    })
    .slice(0, 3);
  const list = (picked.length ? picked : industries.slice(16, 19)).map((ind) => {
    const job = defaultJobsForIndustry(ind);
    return {
      industryL1: ind.l1,
      industryL2: ind.l2,
      industry: `${ind.l1} / ${ind.l2}`,
      family: job.family,
      roleFamily: job.family,
      title: job.title,
      level: 'primary',
      reasons: ['未配置模型时的规则兜底，仅保证流程可跑'],
      outlook: '中',
      entryPath: job.entryPath,
    };
  });
  return filterPreviews(list, answers);
}

function normalizeIndustryItems(rawItems) {
  const closed = new Set(industries.map((i) => `${i.l1}||${i.l2}`));
  const out = [];
  for (const item of rawItems || []) {
    let l1 = item.industryL1 || '';
    let l2 = item.industryL2 || '';
    let source = item.industrySource || 'catalog';
    if (!closed.has(`${l1}||${l2}`)) {
      const hit = industries.find((i) => i.l2 === l2 || `${i.l1} / ${i.l2}` === item.industry);
      if (!hit) {
        if (item.industryL2 || item.title) {
          out.push({
            ...item,
            industryL1: l1 || '表外',
            industryL2: l2 || item.title,
            industry: `【表外补充】${l1 ? `${l1} / ` : ''}${l2 || item.title}`,
            industrySource: 'external',
          });
        }
        continue;
      }
      l1 = hit.l1;
      l2 = hit.l2;
      source = 'catalog';
    }
    out.push({
      ...item,
      industryL1: l1,
      industryL2: l2,
      industry: `${l1} / ${l2}`,
      industrySource: source,
    });
  }
  return out;
}

function directionsToPreviews(directions) {
  return (directions || []).map((d, i) => ({
    id: d.id || `${i}-${d.title}`,
    level: d.level || 'primary',
    title: d.title,
    industryL1: d.industryL1,
    industryL2: d.industryL2,
    industry: d.industry || `${d.industryL1 || ''} / ${d.industryL2 || ''}`.trim(),
    industrySource: d.industrySource || 'catalog',
    family: d.roleFamily || d.family || '技术',
    roleFamily: d.roleFamily || d.family,
    reasons: d.reasons || d.whyRelated || [],
    whyRelated: d.whyRelated || [],
    actualWork: d.actualWork || [],
    gaps: d.gaps || [],
    entryBarriers: d.entryBarriers || [],
    costsAndRisks: d.costsAndRisks || [],
    outlook: d.outlook || '中',
    entryPath: d.entryPath || (d.developmentPath && d.developmentPath[0]) || '',
    cityAnalysis: d.cityAnalysis || null,
    salaryEvidence: Array.isArray(d.salaryEvidence) ? d.salaryEvidence : [],
  }));
}

export async function generatePreviews({ profile, answers, profileCard, careerState, exclude = [] }) {
  const closed = industryClosedList();
  const major = resolveMajor(profile.major);
  const state = careerState || emptyCareerState(profile);
  const excludeTitles = new Set((exclude || []).map((t) => String(t)));

  if (!hasLlm() || !envKey()) return fallbackPreviews(profile, answers);

  try {
    const evidence = pickEvidence({
      city: userCity(profile, state),
      terms: evidenceTerms([
        ...(state.careerIntent?.clearTargets || []),
        ...(state.careerIntent?.considering || []),
        profile.major,
        major?.l2,
      ]),
      limit: 4,
    });
    const { content, reasoning } = await llmChat(
      [
        { role: 'system', content: buildRecommendSystemPrompt() },
        {
          role: 'user',
          content: JSON.stringify({
            当前阶段: 'recommend',
            profile: { ...profile, majorCatalog: major },
            CareerState: state,
            answers,
            profileCard,
            可引用证据: evidence,
            申万行业闭集抽样: closed.slice(0, 80),
            申万行业闭集全部: closed,
            已推荐过不要重复: [...excludeTitles],
            要求:
              'action=map_directions。对口优先，相邻视转行意愿，隐藏机会≤1且必须可解释。industryL1/L2 优先闭集。「已推荐过不要重复」里列出的岗位名称禁止再次出现，要给出新的方向。禁止编造精确薪资；outlook 判断可参考「可引用证据」卡片，证据没有支撑的趋势不要写死。',
          }),
        },
      ],
      { json: true, temperature: 0.6 },
    );
    const parsed = parseJson(content);
    const map = parsed.userVisible?.directionMap || parsed.directionMap;
    let items = [];
    if (map?.directions?.length) {
      items = directionsToPreviews(map.directions);
    } else if (parsed.items?.length) {
      items = normalizeIndustryItems(parsed.items);
    }
    items = filterPreviews(normalizeIndustryItems(items), answers, state);
    if (excludeTitles.size) items = items.filter((x) => !excludeTitles.has(x.title));
    if (!items.length) return fallbackPreviews(profile, answers);

    // Enforce soft counts: max 5, prefer primary first
    const primary = items.filter((x) => x.level === 'primary');
    const adjacent = items.filter((x) => x.level === 'adjacent');
    const hidden = items.filter((x) => x.level === 'hidden');
    const rest = items.filter((x) => !['primary', 'adjacent', 'hidden'].includes(x.level));
    const ordered = [...primary, ...adjacent, ...hidden.slice(0, 1), ...rest].slice(0, 5);
    return ordered.map((p, i) => ({ ...p, id: p.id || `${i}-${p.title}`, feedback: null, intro: null, rankingLogic: map?.rankingLogic || '', nextFeedbackQuestion: map?.nextFeedbackQuestion || '' }));
  } catch (err) {
    return fallbackPreviews(profile, answers).map((x) => ({
      ...x,
      reasons: [...(x.reasons || []), `模型推荐暂不可用：${err.message}`],
    }));
  }
}

export async function explainPreview({ profile, answers, item, careerState }) {
  if (!hasLlm() || !envKey()) {
    return { content: `${item.industry} × ${item.title}：这是根据你已确认画像给出的方向。配置 API 后可以讲得更具体。具体薪资请以当地招聘为准。`, reasoning: '' };
  }
  try {
    const { content, reasoning } = await llmChat(
      [
        {
          role: 'system',
          content:
            '用中文 6～10 句介绍这个方向：日常干什么、为何和该用户有关、已有优势、缺口、代价/风险。不要编造精确薪资。不要推荐新岗位。可引用用户画像原话。' + NAMING_RULE,
        },
        {
          role: 'user',
          content: JSON.stringify({ profile, answers, careerState: careerState || null, item }),
        },
      ],
      { temperature: 0.5 },
    );
    return { content, reasoning };
  } catch (err) {
    return { content: `介绍暂时失败：${err.message}`, reasoning: '' };
  }
}

export async function generateCareerReport({ profile, answers, profileCard, previews, careerState }) {
  const liked = (previews || []).filter((p) => p.feedback === 'like');
  const pool = liked.length ? liked : previews || [];

  const evidence = pickEvidence({
    city: userCity(profile, careerState),
    terms: evidenceTerms(pool.flatMap((p) => [p.industryL1, p.industryL2, p.title])),
    limit: 8,
  });
  const dataBasis = toDataBasis(evidence);

  const fallback = {
    generatedBy: hasLlm() && envKey() ? 'deepseek' : 'local-template',
    confidenceNote: liked.length
      ? '你已确认部分方向，报告据此整理。薪资未做实时核验。'
      : '你未点「感兴趣」，报告按当前预推荐整理，请审慎参考。薪资未做实时核验。',
    profileSummary: {
      title: '用户画像摘要',
      text: profileCard?.text || '',
      tags: profileCard?.tags || [],
    },
    recommendations: pool.slice(0, 3).map((j, idx) => ({
      rank: idx + 1,
      title: j.title,
      industry: j.industry,
      family: j.family || j.roleFamily,
      level: j.level || 'primary',
      matchScore: null,
      salaryRange: '以当地招聘信息为准（未实时核验）',
      outlook: j.outlook,
      confidence: liked.length ? '中高' : '中',
      reasons: j.reasons || j.whyRelated || [],
      entryPath: j.entryPath,
      description: j.actualWork?.length ? j.actualWork.join('；') : `${j.industry}方向的${j.title}`,
      gaps: j.gaps || [],
      costsAndRisks: j.costsAndRisks || [],
    })),
    actionPlan: {
      shortTerm: ['针对最感兴趣的方向改一版简历', '本周投递并记录反馈', '找 1 位从业者做信息访谈'],
      midTerm: ['补齐该岗位最常见的缺口技能', '准备 2 个 STAR 项目故事'],
      longTerm: ['入职或实习 3～6 个月后复盘是否匹配价值观与约束'],
    },
    risks: [{ level: '中', text: '具体公司和薪资请以当地招聘信息为准，本报告不编造数字。' }],
    alternatives: (previews || [])
      .filter((p) => p.feedback === 'dislike')
      .map((p) => ({ title: `${p.industry} × ${p.title}`, reason: '你标记为不感兴趣' })),
    dataBasis,
    generatedFormat: 'web',
  };

  if (!hasLlm() || !envKey()) return fallback;

  try {
    const { content, reasoning } = await llmChat(
      [
        {
          role: 'system',
          content:
            '生成中文职业规划报告JSON。不要编造精确薪资。字段：profileSummary{title,text,tags}, recommendations[{rank,title,industry,family,level,outlook,confidence,reasons,entryPath,description,gaps,costsAndRisks}], actionPlan{shortTerm[],midTerm[],longTerm[]}, risks[{level,text}], alternatives[{title,reason}], confidenceNote, generatedFormat="web"。行动清单区分校招/社招。用户消息中的「可引用证据」是本地知识库卡片：报告中的市场类数字、比例、趋势判断只能来自这些卡片，卡片没有支撑的数据不要写；使用卡片数字时在句内标注《来源》P页码。' + NAMING_RULE,
        },
        {
          role: 'user',
          content: JSON.stringify({
            profile,
            answers,
            profileCard,
            careerState: careerState || null,
            previews: pool,
            liked,
            可引用证据: evidence,
          }),
        },
      ],
      { json: true, temperature: 0.4 },
    );
    return { ...parseJson(content), dataBasis, generatedBy: 'deepseek', generatedFormat: 'web', reasoning };
  } catch (err) {
    return {
      ...fallback,
      generatedBy: 'local-template-fallback',
      confidenceNote: `报告生成回退模板：${err.message}`,
    };
  }
}

export { emptyCareerState, heardTagsFromState } from './careerState.js';

/** 单个替换：用户对某一个方向不满意时，只重推一个新方向（排除现有全部标题） */
export async function replaceOnePreview({ profile, answers, profileCard, careerState, exclude }) {
  const list = await generatePreviews({ profile, answers, profileCard, careerState, exclude });
  const fresh = (list || []).find((p) => !(exclude || []).includes(p.title));
  return fresh || null;
}

/** 岗位详情页内的追问对话 */
export async function answerJobQuestion({ profile, answers, careerState, item, history = [], question }) {
  if (!hasLlm() || !envKey()) {
    return '本地演示模式暂不支持岗位追问，配置 DEEPSEEK_API_KEY 后可用。';
  }
  try {
    const msgs = [
      {
        role: 'system',
        content: `你是职业顾问，正和用户深入聊「${item.industry || ''} × ${item.title}」这一个方向。结合用户画像与已确认信息回答，口语化、一次不超过 6 句；不要编造精确薪资；不要顺带推荐其他岗位。该方向已知信息：${JSON.stringify({
          推荐理由: item.reasons || item.whyRelated || [],
          工作内容: item.actualWork || [],
          能力缺口: item.gaps || [],
          代价与风险: item.costsAndRisks || [],
          进入路径: item.entryPath || '',
        })}${NAMING_RULE}`,
      },
      ...history.slice(-8).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content) })),
      { role: 'user', content: question },
    ];
    // 携带画像摘要，让回答针对这个人
    msgs.splice(1, 0, {
      role: 'user',
      content: `用户背景：${JSON.stringify({ profile, answers })}。记住这些，回答时对着这个人说。`,
    });
    msgs.splice(2, 0, { role: 'assistant', content: '好的，我会结合你的情况来聊这个方向。' });
    return await llmChat(msgs, { temperature: 0.6 });
  } catch (err) {
    return `回答暂时失败：${err.message}`;
  }
}

// 报告已生成后，用户继续围绕报告追问
export async function answerReportQuestion({ profile, answers, report, history = [], question }) {
  if (!hasLlm() || !envKey()) {
    return '本地演示模式暂不支持继续追问，配置 DEEPSEEK_API_KEY 后可用。';
  }
  const digest = {
    画像: report?.profileSummary?.text || '',
    推荐方向: (report?.recommendations || []).map((j) => ({
      方向: `${j.industry || ''} × ${j.title || ''}`,
      理由: j.reasons || [],
      缺口: j.gaps || [],
      进入路径: j.entryPath || '',
    })),
    近期行动: report?.actionPlan?.shortTerm || [],
    风险: (report?.risks || []).map((r) => r.text || String(r)),
  };
  try {
    const msgs = [
      {
        role: 'system',
        content: `你是职业顾问。用户的职业方向报告已经生成，现在他围绕这份报告继续追问。请紧扣报告结论回答，口语化、一次不超过 6 句；可以展开报告里的某条建议、给出更具体的做法或时间安排；不要编造精确薪资，不要重复整段报告。报告要点：${JSON.stringify(digest)}${NAMING_RULE}`,
      },
      {
        role: 'user',
        content: `用户背景：${JSON.stringify({ profile, answers })}。记住这些，回答时对着这个人说。`,
      },
      { role: 'assistant', content: '好的，我记得你的情况，我们接着报告往下聊。' },
      ...history.slice(-8).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content) })),
      { role: 'user', content: question },
    ];
    return await llmChat(msgs, { temperature: 0.6 });
  } catch (err) {
    return `回答暂时失败：${err.message}`;
  }
}
