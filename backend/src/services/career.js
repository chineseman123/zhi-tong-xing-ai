import { hasLlm } from './ai.js';
import { industryClosedList, industries, resolveMajor } from './catalog.js';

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

function envKey() {
  return process.env.DEEPSEEK_API_KEY || '';
}

function envBase() {
  return (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
}

function envModel() {
  return process.env.DEEPSEEK_MODEL || 'deepseek-flash';
}

async function llmChat(messages, { temperature = 0.5, json = false } = {}) {
  if (!envKey()) throw new Error('DEEPSEEK_API_KEY not configured');
  const res = await fetch(`${envBase()}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${envKey()}`,
    },
    body: JSON.stringify({
      model: envModel(),
      messages,
      temperature,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`DeepSeek API error ${res.status}: ${text}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

function parseJson(text) {
  const trimmed = String(text || '').trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fence ? fence[1] : trimmed;
  return JSON.parse(raw);
}

function bansSales(answers) {
  const list = answers.constraints || [];
  return list.some((c) => String(c).includes('销售') || String(c).includes('应酬'));
}

function filterPreviews(items, answers) {
  const salesBan = bansSales(answers);
  return (items || []).filter((item) => {
    const blob = `${item.family || ''}${item.title || ''}${item.industry || ''}`;
    if (salesBan && /销售|客户成功|商务|BD|营销/.test(blob)) return false;
    return true;
  });
}

export const COLLECT_FIELDS = [
  { key: 'interests', hint: '一件真正愿意长期投入的事（学习、项目、学生工作都可以）' },
  { key: 'strengths', hint: '自己觉得擅长什么，以及更想跟人协作还是跟数字/设备/流程打交道' },
  { key: 'values', hint: '找工作时最看重的两三个点（薪资、成长、稳定、氛围、少加班等）' },
  { key: 'constraints', hint: '绝对不能接受的工作类型；没有就明确说没有' },
];

export function missingFields(answers = {}) {
  return COLLECT_FIELDS.filter((f) => {
    const v = answers[f.key];
    if (Array.isArray(v)) return v.length === 0 && answers.constraintsConfirmed !== true;
    return !String(v || '').trim();
  });
}

function fallbackOpening(profile) {
  const name = profile.name || '你';
  const bits = [profile.education, profile.major, profile.city, profile.stage].filter(Boolean).join(' · ');
  return `${name}你好。我看到你登记的是：${bits || '信息还比较少'}。先不用填表，我们像聊天一样把方向聊清楚。你现在最卡的是「不知道适合干什么」，还是「有方向但不知道怎么进去」？`;
}

export async function openingMessages(profile) {
  if (hasLlm() && envKey()) {
    try {
      const content = await llmChat(
        [
          {
            role: 'system',
            content:
              '你是对面坐着的职业顾问，不是客服机器人。开场 2～4 句中文：点一下对方的专业或城市即可，不要报完整档案。问他此刻最卡的一件事。不要自我介绍，不要说流程，不要荐岗。只输出正文。',
          },
          { role: 'user', content: JSON.stringify({ 登记信息: profile }) },
        ],
        { temperature: 0.7 },
      );
      if (content.trim()) return [{ role: 'assistant', content: content.trim() }];
    } catch {
      /* fallback below */
    }
  }
  return [{ role: 'assistant', content: fallbackOpening(profile) }];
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
        if (/没有|无|都能接受/.test(raw)) {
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

function fallbackReply(userText, answers) {
  const miss = missingFields(answers);
  if (!miss.length) {
    return '这些我先记下来了。接下来我会把对你的理解汇总成一段话，请你看准不准。';
  }
  return `嗯，${userText.slice(0, 40)}${userText.length > 40 ? '…' : ''} 我记下了。想再问得更具体一点：${miss[0].hint}？`;
}

export async function converseTurn({ profile, answers, messages, userText }) {
  let nextAnswers = mergeAnswers(answers, {});
  const guessed = {};
  const missBefore = missingFields(answers);
  if (missBefore[0]) guessed[missBefore[0].key] = userText;
  if (missBefore[0]?.key === 'constraints') {
    nextAnswers = mergeAnswers(answers, { constraints: userText });
  } else if (missBefore[0]) {
    nextAnswers = mergeAnswers(answers, guessed);
  }

  if (!hasLlm() || !envKey()) {
    const ready = missingFields(nextAnswers).length === 0;
    return {
      reply: fallbackReply(userText, nextAnswers),
      answers: nextAnswers,
      ready,
    };
  }

  try {
    const history = (messages || [])
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-10)
      .map((m) => `${m.role === 'user' ? '用户' : '顾问'}：${m.content}`)
      .join('\n');

    const content = await llmChat(
      [
        {
          role: 'system',
          content: `你是职业规划顾问，在做第一阶段「认识这个人」，还不是出报告。
要求：
1. 只输出 JSON：{"reply":"对用户说的话","extract":{"interests":"","strengths":"","values":"","constraints":[]},"ready":false}
2. reply 像对面坐着的学长/顾问，2～4 句中文就够。先接住对方这句话，再只问一个具体问题。禁止排比、禁止“首先其次”、禁止自我介绍、禁止说“作为AI”、禁止推荐岗位。
3. extract 只填你从这轮或上文已经能确定的字段，吃不准就别填。constraints 用短标签数组，没有禁忌则 [] 且可以 ready 前仍要确认过。
4. 必须收集齐：interests, strengths, values, constraints。齐了才 ready=true，并在 reply 里说你要汇总理解请对方确认。
5. 用户跑题时简短接住，再领回当前缺口。`,
        },
        {
          role: 'user',
          content: JSON.stringify({
            登记信息: profile,
            已收集: answers,
            仍缺: missingFields(answers).map((f) => f.key + '：' + f.hint),
            最近对话: history,
            用户本轮: userText,
          }),
        },
      ],
      { json: true, temperature: 0.65 },
    );
    const parsed = parseJson(content);
    nextAnswers = mergeAnswers(answers, parsed.extract || {});
    const ready = Boolean(parsed.ready) && missingFields(nextAnswers).length === 0;
    return {
      reply: String(parsed.reply || '').trim() || fallbackReply(userText, nextAnswers),
      answers: nextAnswers,
      ready,
    };
  } catch (err) {
    return {
      reply: `${fallbackReply(userText, nextAnswers)}（模型暂不可用：${err.message}）`,
      answers: nextAnswers,
      ready: missingFields(nextAnswers).length === 0,
    };
  }
}

export async function buildProfileCard({ profile, answers }) {
  const fallback = {
    text: `${profile.name || '你'}：${profile.education || ''} ${profile.major || ''}，意向${profile.city || '城市不限'}，阶段为${profile.stage || '未填'}。兴趣/投入：${answers.interests || '未填'}。擅长与工作对象：${answers.strengths || '未填'}。看重：${answers.values || '未填'}。不接受：${(answers.constraints || []).join('、') || '无'}。`,
    tags: [
      profile.major,
      answers.strengths ? '已收集擅长' : null,
      (answers.constraints || []).length ? `禁忌:${(answers.constraints || []).join('/')}` : null,
    ].filter(Boolean),
  };

  if (!hasLlm() || !envKey()) return fallback;

  try {
    const content = await llmChat(
      [
        {
          role: 'system',
          content:
            '根据用户登记信息和对话回答，写一段中文画像摘要（80～140字），并给3～6个短标签。输出JSON：{"text":"...","tags":["..."]}',
        },
        { role: 'user', content: JSON.stringify({ profile, answers }) },
      ],
      { json: true },
    );
    const parsed = parseJson(content);
    return {
      text: parsed.text || fallback.text,
      tags: Array.isArray(parsed.tags) ? parsed.tags : fallback.tags,
    };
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
  const picked = industries.filter((i) => {
    const blob = `${i.l1}${i.l2}${major?.l1 || ''}${major?.l2 || ''}${profile.major || ''}`;
    return /电子|机械|电气|汽车|通信|计算机|材料|医药|化工/.test(blob);
  }).slice(0, 3);
  const list = (picked.length ? picked : industries.slice(16, 19)).map((ind) => {
    const job = defaultJobsForIndustry(ind);
    return {
      industryL1: ind.l1,
      industryL2: ind.l2,
      industry: `${ind.l1} / ${ind.l2}`,
      family: job.family,
      title: job.title,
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
    if (!closed.has(`${l1}||${l2}`)) {
      const hit = industries.find((i) => i.l2 === l2 || `${i.l1} / ${i.l2}` === item.industry);
      if (!hit) continue;
      l1 = hit.l1;
      l2 = hit.l2;
    }
    out.push({
      ...item,
      industryL1: l1,
      industryL2: l2,
      industry: `${l1} / ${l2}`,
    });
  }
  return out;
}

export async function generatePreviews({ profile, answers, profileCard }) {
  const closed = industryClosedList();
  const major = resolveMajor(profile.major);
  const rules = `
推荐分两步，且必须遵守：
1) 先从「申万二级行业闭集」里选出 3～4 个二级行业。industryL1、industryL2 必须与闭集逐字一致，禁止自造行业名。
2) 再为每个已选二级行业，由你根据常识给出 1 个具体岗位名（title）。不需要岗位大全。
3) 用户禁忌含「销售性质」或「应酬社交」时，禁止销售/商务/客户成功/提成营销岗。
4) 律师、医师、建造师等强资质岗，仅当专业明显对口才可出现。
5) 理工（工学/理学）默认优先技术或生产族；文史经管默认职能或对口营销，除非用户明确想做技术。
6) 不要编造精确月薪。reasons 至少一句对得上用户专业或原话。
`;

  if (!hasLlm() || !envKey()) return fallbackPreviews(profile, answers);

  try {
    const content = await llmChat(
      [
        {
          role: 'system',
          content: `你是职业规划顾问。${rules}
输出JSON：{"items":[{"industryL1":"一级","industryL2":"二级","family":"技术|生产|营销|职能","title":"具体岗位名","reasons":["依据"],"outlook":"高|中高|中","entryPath":"一句话"}]}`,
        },
        {
          role: 'user',
          content: JSON.stringify({
            profile: { ...profile, majorCatalog: major },
            answers,
            profileCard,
            申万行业闭集: closed,
          }),
        },
      ],
      { json: true, temperature: 0.4 },
    );
    const parsed = parseJson(content);
    const items = filterPreviews(normalizeIndustryItems(parsed.items || []), answers);
    return items.length ? items.slice(0, 5) : fallbackPreviews(profile, answers);
  } catch (err) {
    return fallbackPreviews(profile, answers).map((x) => ({
      ...x,
      reasons: [...(x.reasons || []), `模型推荐暂不可用：${err.message}`],
    }));
  }
}

export async function explainPreview({ profile, answers, item }) {
  if (!hasLlm() || !envKey()) {
    return `${item.industry} × ${item.title}：这是根据你已填信息给出的方向。配置 API 后可以讲得更具体。`;
  }
  try {
    return await llmChat(
      [
        {
          role: 'system',
          content:
            '用中文 6～10 句介绍这个「行业×岗位」：日常干什么、为什么和该用户有关、入行要补什么、有什么风险。不要编造精确薪资。不要推荐新岗位。',
        },
        { role: 'user', content: JSON.stringify({ profile, answers, item }) },
      ],
      { temperature: 0.5 },
    );
  } catch (err) {
    return `介绍暂时失败：${err.message}`;
  }
}

export async function generateCareerReport({ profile, answers, profileCard, previews }) {
  const liked = (previews || []).filter((p) => p.feedback === 'like');
  const pool = liked.length ? liked : previews || [];

  const fallback = {
    generatedBy: hasLlm() && envKey() ? 'deepseek' : 'local-template',
    confidenceNote: liked.length ? '你已确认部分方向，报告据此整理。' : '你未点「感兴趣」，报告按当前预推荐整理，请审慎参考。',
    profileSummary: {
      title: '用户画像摘要',
      text: profileCard?.text || '',
      tags: profileCard?.tags || [],
    },
    recommendations: pool.slice(0, 3).map((j, idx) => ({
      rank: idx + 1,
      title: j.title,
      industry: j.industry,
      family: j.family,
      matchScore: null,
      salaryRange: '以当地招聘信息为准',
      outlook: j.outlook,
      confidence: liked.length ? '中高' : '中',
      reasons: j.reasons || [],
      entryPath: j.entryPath,
      description: `${j.industry}方向的${j.title}`,
    })),
    actionPlan: {
      shortTerm: ['针对最感兴趣的方向改一版简历', '本周投递并记录反馈', '找 1 位从业者做信息访谈'],
      midTerm: ['补齐该岗位最常见的缺口技能', '准备 2 个 STAR 项目故事'],
      longTerm: ['入职或实习 3～6 个月后复盘是否匹配价值观与禁忌'],
    },
    risks: [{ level: '中', text: '具体公司和薪资请以当地招聘信息为准，本报告不编造数字。' }],
    alternatives: (previews || [])
      .filter((p) => p.feedback === 'dislike')
      .map((p) => ({ title: `${p.industry} × ${p.title}`, reason: '你标记为不感兴趣' })),
  };

  if (!hasLlm() || !envKey()) return fallback;

  try {
    const content = await llmChat(
      [
        {
          role: 'system',
          content:
            '生成中文职业规划报告JSON。不要编造精确薪资。字段：profileSummary{title,text,tags}, recommendations[{rank,title,industry,family,outlook,confidence,reasons,entryPath,description}], actionPlan{shortTerm[],midTerm[],longTerm[]}, risks[{level,text}], alternatives[{title,reason}], confidenceNote。行动清单要区分校招/社招。',
        },
        {
          role: 'user',
          content: JSON.stringify({ profile, answers, profileCard, previews: pool, liked }),
        },
      ],
      { json: true, temperature: 0.4 },
    );
    return { ...parseJson(content), generatedBy: 'deepseek' };
  } catch (err) {
    return { ...fallback, generatedBy: 'local-template-fallback', confidenceNote: `报告生成回退模板：${err.message}` };
  }
}
