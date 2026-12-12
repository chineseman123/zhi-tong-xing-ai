function apiKey() {
  return process.env.DEEPSEEK_API_KEY || '';
}

export function hasLlm() {
  return Boolean(apiKey());
}

async function chat(messages, { temperature = 0.4, json = false, thinking = true } = {}) {
  if (!apiKey()) throw new Error('DEEPSEEK_API_KEY not configured');
  const base = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
  const body = {
    model,
    messages,
    ...(json ? { response_format: { type: 'json_object' } } : {}),
  };
  // 思考模式：DeepSeek 默认开启，但明确传参确保行为一致
  if (thinking) {
    body.thinking = { type: 'enabled' };
    body.reasoning_effort = 'medium';
    // 思考模式忽略 temperature，显式不传以避免误解
  } else {
    body.temperature = temperature;
  }
  const response = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey()}`,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`DeepSeek API error ${response.status}: ${text}`);
  }
  const data = await response.json();
  const msg = data.choices?.[0]?.message || {};
  return {
    content: msg.content || '',
    reasoning: msg.reasoning_content || '',
  };
}

/** 通用大模型对话，供各 service 复用 */
export async function llmChat(messages, options) {
  return chat(messages, options);
}

function localReport(profile, answers, matches, profileCard) {
  const top = matches.slice(0, 3);
  return {
    generatedBy: 'local-template',
    confidenceNote: '当前未配置大模型 Key，报告由规则匹配和本地模板生成，置信度标注仅供参考。',
    profileSummary: {
      title: '用户画像摘要',
      text: `你是一名${profile.education || ''}（${profile.major || '未填专业'}）求职者，意向城市为${profile.city || '不限'}。兴趣线索：${answers.achievement || '未填'}；自发投入：${answers.voluntaryTime || '未填'}；偏好：${answers.peopleOrThing === 'people' ? '与人打交道' : answers.peopleOrThing === 'thing' ? '与事或数据打交道' : '未明确'}。硬约束：${(answers.constraints || []).join('、') || '无'}。期望薪资：${answers.expectedSalary || '未填'}。`,
      tags: profileCard.tags || [],
    },
    recommendations: top.map((job, index) => ({
      rank: index + 1,
      title: job.title,
      industry: job.industry,
      matchScore: job.matchScore,
      salaryRange: job.salaryRange,
      outlook: job.outlook,
      confidence: job.confidence,
      reasons: job.reasons,
      entryPath: job.entryPath,
      description: job.description,
    })),
    actionPlan: {
      shortTerm: [
        '完善一版针对首选岗位的简历，突出可迁移技能与可验证结果',
        '每周投递 8—15 份相关岗位，并记录反馈',
        '找 2—3 位目标岗位从业者做信息访谈',
      ],
      midTerm: [
        '补齐岗位要求中的缺口技能（课程、项目或实习）',
        '准备该岗位高频面试题与项目故事（STAR）',
      ],
      longTerm: [
        '在入职 6—12 个月内复盘方向是否匹配兴趣与约束',
        '建立行业信息源（报告、社群、标杆公司动态）',
      ],
    },
    risks: [
      { level: '中', text: '样本岗位库仅有演示数据，真实市场供需与薪资需以当地招聘信息为准。' },
      { level: '中', text: '跨专业推荐依赖规则映射，个体差异较大，建议结合真人咨询再决策。' },
    ],
    alternatives: top.slice(3, 5).map((job) => ({
      title: job.title,
      reason: job.reasons?.[0] || '备选方向',
    })),
  };
}

export async function generateCareerReport({ profile, answers, matches, profileCard }) {
  if (!hasLlm()) return localReport(profile, answers, matches, profileCard);

  const payload = {
    profile,
    answers,
    profileCard,
    matches: matches.slice(0, 5).map((item) => ({
      title: item.title,
      industry: item.industry,
      salaryRange: item.salaryRange,
      matchScore: item.matchScore,
      reasons: item.reasons,
      entryPath: item.entryPath,
      outlook: item.outlook,
      description: item.description,
    })),
  };

  try {
    const { content, reasoning } = await chat(
      [
        {
          role: 'system',
          content:
            '你是资深职业规划顾问。基于给定用户画像与岗位匹配结果，输出结构化 JSON 报告，不要编造检索不到的精确薪资数字。字段：profileSummary{title,text,tags}, recommendations[{rank,title,industry,matchScore,salaryRange,outlook,confidence,reasons,entryPath,description}], actionPlan{shortTerm[],midTerm[],longTerm[]}, risks[{level,text}], alternatives[{title,reason}], confidenceNote。全部中文。',
        },
        { role: 'user', content: JSON.stringify(payload) },
      ],
      { json: true },
    );
    return { ...JSON.parse(content), generatedBy: 'deepseek', reasoning };
  } catch (error) {
    const fallback = localReport(profile, answers, matches, profileCard);
    fallback.generatedBy = 'local-template-fallback';
    fallback.confidenceNote = `大模型调用失败，已回退本地模板。原因：${error.message}`;
    return fallback;
  }
}
