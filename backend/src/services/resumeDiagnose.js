import { hasLlm, llmChat } from './ai.js';

/** 容错 JSON 解析：处理模型常见的输出问题（代码块包裹、真实换行、尾逗号等） */
function safeJsonParse(text) {
  if (!text) throw new Error('模型返回为空');
  let str = String(text).trim();
  // 去掉 ```json ... ``` 代码块包裹
  const fenced = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) str = fenced[1].trim();
  // 尝试直接解析
  try {
    return JSON.parse(str);
  } catch (_) {
    // 修复：把字符串值内部的真实换行转成 \n（粗粒度修复）
    const fixed = str
      .replace(/,\s*([}\]])/g, '$1') // 去掉尾逗号
      .replace(/\n/g, (match, offset) => {
        // 简单判断：如果在引号内，替换为 \n
        // 统计当前位置之前的引号数量（不处理转义，够用）
        const before = str.slice(0, offset);
        const quotes = (before.match(/"/g) || []).length;
        return quotes % 2 === 1 ? '\\n' : match;
      });
    try {
      return JSON.parse(fixed);
    } catch (e) {
      throw new Error(`JSON 解析失败：${e.message}`);
    }
  }
}

/**
 * 简历诊断 service：基于 JD + 简历文本，输出诊断报告
 * 借鉴 coinluu/resume-jd-optimizer-cn 的思路，但只输出诊断+重写片段，不生成完整新简历
 */

const SYSTEM_PROMPT = `你是资深简历诊断顾问，擅长中国大陆求职场景（校招/社招/转行）。
你的任务是基于目标 JD 和用户简历，输出结构化 JSON 诊断报告。核心原则：

【硬规则】
1. 只使用用户简历里的真实信息，绝不编造公司、项目、数据、工具、证书。
2. 不把"参与"改成"主导"，不把团队成果写成个人成果，不补造数字。
3. 重写只针对"弱覆盖/未覆盖/有问题"的段落，保留用户原排版和未改动内容。
4. 重写时用 ** ** 包裹新增/强化的内容（前端会渲染成加粗），方便用户识别改了哪里。
5. 评分是当前材料质量诊断，不代表 ATS 通过概率、面试概率或录用概率。
6. JD 要求只从用户提供的 JD 原文提取，不凭岗位名称脑补。

【贡献动词门槛】（不满足就降级）
支持/协助 < 参与 < 负责 < 推动 < 主导
- 支持：完成分配任务，无模块所有权
- 参与：承担部分动作，不负责整体结果
- 负责：对明确模块/交付物有所有权，能说明从开始到交付
- 推动：主动协调关键方解决阻碍
- 主导：对目标、方案、决策、节奏、结果承担主要责任

【重写原则】
每条重写优先呈现：业务背景 + 个人动作 + 方法/工具 + 可验证结果 + 自然关键词。
有准确数据写数据；只有估算时用"约、近、超过、区间"限定。
删除空话（"热爱学习""沟通能力强""结果导向"）和 AI 模板腔。
同一关键词只在最有证据的位置重点出现，不堆砌。
转行用户标"可迁移经验"，不冒充直接经验。

【输出 JSON 结构】
{
  "summary": "一句话总结这份简历针对该 JD 的整体情况",
  "scores": {
    "jdMatch": { "score": 0-100, "reasons": ["扣分原因1","..."] },
    "ats": { "score": 0-100, "reasons": ["..."], "note": "机筛评分说明：招聘系统(ATS)能否读懂你的简历" },
    "credibility": { "score": 0-100, "reasons": ["..."] }
  },
  "evidenceMap": [
    { "jdReq": "JD原文要求", "weight": "高/中/低", "resumeEvidence": "简历里的证据", "status": "已覆盖/弱覆盖/未覆盖/不建议硬凑", "suggestion": "建议" }
  ],
  "rewrites": [
    {
      "location": "位置描述，如'项目经历「订单系统」第2条'",
      "original": "原文",
      "rewritten": "重写后的文本，新增/强化部分用**包裹",
      "changeReason": "改动说明：补了什么、对应哪条 JD",
      "matchedJd": "对应 JD 要求"
    }
  ],
  "strengths": ["前3项优势"],
  "gaps": ["前3项关键缺口"],
  "risks": [
    { "content": "风险内容", "level": "高/中/低", "reason": "原因", "fix": "修正建议" }
  ],
  "nextSteps": ["下一步建议1","..."]
}
`;

export async function runResumeDiagnosis({ jobName, jd, resumeText }) {
  if (!hasLlm()) {
    return {
      generatedBy: 'no-llm',
      summary: '当前未配置大模型 Key，无法生成诊断报告。请在后端 .env 中配置 DEEPSEEK_API_KEY。',
      scores: null,
      evidenceMap: [],
      rewrites: [],
      strengths: [],
      gaps: [],
      risks: [],
      nextSteps: ['配置 DEEPSEEK_API_KEY 后重新诊断'],
    };
  }

  const userContent = `目标岗位：${jobName || '未填写'}

目标 JD：
"""
${jd || '（用户未提供 JD）'}
"""

用户简历：
"""
${resumeText || '（用户未提供简历）'}
"""

请按 system 要求输出 JSON 诊断报告。注意：
- 只重写需要修改的段落，不要输出完整新简历
- 重写的新增内容用 **加粗标记**
- 所有内容中文`;

  try {
    const { content, reasoning } = await llmChat(
      [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userContent },
      ],
      { json: true, temperature: 0.5 },
    );
    const parsed = safeJsonParse(content);
    return { ...parsed, generatedBy: 'deepseek', reasoning };
  } catch (err) {
    return {
      generatedBy: 'error',
      summary: `诊断失败：${err.message}`,
      scores: null,
      evidenceMap: [],
      rewrites: [],
      strengths: [],
      gaps: [],
      risks: [],
      nextSteps: ['请重试，或检查简历/JD 是否为空'],
    };
  }
}
