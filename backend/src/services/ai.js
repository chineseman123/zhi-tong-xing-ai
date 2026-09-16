function apiKey() {
  return process.env.DEEPSEEK_API_KEY || '';
}

export function hasLlm() {
  return Boolean(apiKey());
}

async function chat(messages, { temperature = 0.4, json = false } = {}) {
  if (!apiKey()) {
    throw new Error('DEEPSEEK_API_KEY not configured');
  }
  const base = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-flash';
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey()}`,
    },
    body: JSON.stringify({
      model,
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

function localReport(profile, answers, matches, profileCard) {
  const top = matches.slice(0, 3);
  return {
    generatedBy: 'local-template',
    confidenceNote: '当前未配置大模型 Key，报告由规则匹配 + 本地模板生成，置信度标注仅供参考。',
    profileSummary: {
      title: '用户画像摘要',
      text: `你是一名${profile.education || ''}（${profile.major || '未填专业'}）求职者，意向城市为${profile.city || '不限'}。兴趣线索：${answers.achievement || '未填'}；自发投入：${answers.voluntaryTime || '未填'}；偏好：${answers.peopleOrThing === 'people' ? '与人打交道' : answers.peopleOrThing === 'thing' ? '与事/数据打交道' : '未明确'}。硬约束：${(answers.constraints || []).join('、') || '无'}。期望薪资：${answers.expectedSalary || '未填'}。`,
      tags: profileCard.tags || [],
    },
    recommendations: top.map((j, idx) => ({
      rank: idx + 1,
      title: j.title,
      industry: j.industry,
      matchScore: j.matchScore,
      salaryRange: j.salaryRange,
      outlook: j.outlook,
      confidence: j.confidence,
      reasons: j.reasons,
      entryPath: j.entryPath,
      description: j.description,
    })),
    actionPlan: {
      shortTerm: [
        '完善一版针对 Top1 岗位的简历（突出可迁移技能与量化结果）',
        '每周投递 8-15 份相关岗位，并记录反馈',
        '找 2-3 位目标岗位从业者做信息访谈',
      ],
      midTerm: [
        '补齐岗位要求中的缺口技能（课程/项目/实习）',
        '准备该岗位高频面试题与项目故事（STAR）',
      ],
      longTerm: [
        '在入职 6-12 个月内复盘方向是否匹配兴趣与约束',
        '建立行业信息源（报告、社群、标杆公司动态）',
      ],
    },
    risks: [
      {
        level: '中',
        text: '样本岗位库仅有演示数据，真实市场供需与薪资需以当地招聘信息为准。',
      },
      {
        level: '中',
        text: '跨专业推荐依赖规则映射，个体差异较大，建议结合真人咨询再决策。',
      },
    ],
    alternatives: top.slice(3, 5).map((j) => ({ title: j.title, reason: j.reasons?.[0] || '备选方向' })),
  };
}

export async function generateCareerReport({ profile, answers, matches, profileCard }) {
  if (!hasLlm()) {
    return localReport(profile, answers, matches, profileCard);
  }

  const prompt = {
    profile,
    answers,
    profileCard,
    matches: matches.slice(0, 5).map((m) => ({
      title: m.title,
      industry: m.industry,
      salaryRange: m.salaryRange,
      matchScore: m.matchScore,
      reasons: m.reasons,
      entryPath: m.entryPath,
      outlook: m.outlook,
      description: m.description,
    })),
  };

  try {
    const content = await chat(
      [
        {
          role: 'system',
          content:
            '你是资深职业规划顾问。基于给定用户画像与岗位匹配结果，输出结构化 JSON 报告，不要编造检索不到的精确薪资数字。字段：profileSummary{title,text,tags}, recommendations[{rank,title,industry,matchScore,salaryRange,outlook,confidence,reasons,entryPath,description}], actionPlan{shortTerm[],midTerm[],longTerm[]}, risks[{level,text}], alternatives[{title,reason}], confidenceNote。全部中文。',
        },
        { role: 'user', content: JSON.stringify(prompt) },
      ],
      { json: true },
    );
    const parsed = JSON.parse(content);
    return { ...parsed, generatedBy: 'deepseek' };
  } catch (err) {
    const fallback = localReport(profile, answers, matches, profileCard);
    fallback.generatedBy = 'local-template-fallback';
    fallback.confidenceNote = `大模型调用失败，已回退本地模板。原因：${err.message}`;
    return fallback;
  }
}

const RESUME_QUESTIONS = [
  { key: 'education', question: '请描述你的学校、专业、学历、GPA（如有）和相关课程。' },
  { key: 'internship', question: '你有过哪些实习？公司、岗位、主要职责是什么？' },
  { key: 'project', question: '请描述一个你最有成就感的项目：背景、你负责什么、结果如何？' },
  { key: 'campus', question: '参加过哪些社团、竞赛或志愿活动？（没有可写「无」）' },
  { key: 'skills', question: '你掌握哪些技能？获得过哪些证书？' },
];

function starify(text, key) {
  if (!text || text === '无') return null;
  return {
    situation: `围绕「${key}」经历`,
    task: '明确个人职责与目标',
    action: text.slice(0, 180),
    result: '建议补充可量化结果（如提升 X%、覆盖 N 人、完成 N 个项目）',
    raw: text,
  };
}

export function nextResumePrompt(draft, messages) {
  for (const q of RESUME_QUESTIONS) {
    if (!draft[q.key]) return q;
  }
  return null;
}

export async function polishResumeDraft(draft) {
  const base = {
    name: draft.name || '求职者',
    education: draft.education || '',
    sections: {
      internship: starify(draft.internship, '实习'),
      project: starify(draft.project, '项目'),
      campus: starify(draft.campus, '社团/竞赛'),
      skills: draft.skills || '',
    },
    summary: '具备学习与执行能力的求职者，正在寻找与自身兴趣匹配的岗位机会。',
  };

  if (!hasLlm()) {
    return { ...base, generatedBy: 'local-template' };
  }

  try {
    const content = await chat(
      [
        {
          role: 'system',
          content:
            '你是简历优化专家，用 STAR 法则改写用户经历，输出 JSON：name, summary, education, experience[{title,company,period,bullets[]}], projects[{name,bullets[]}], skills[], generatedNote。bullets 要专业、尽量量化，勿虚构公司名。中文。',
        },
        { role: 'user', content: JSON.stringify(draft) },
      ],
      { json: true },
    );
    return { ...JSON.parse(content), generatedBy: 'deepseek' };
  } catch (err) {
    return { ...base, generatedBy: 'local-template-fallback', error: err.message };
  }
}

export { RESUME_QUESTIONS };