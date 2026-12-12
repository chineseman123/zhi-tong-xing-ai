/*
 * 简历教练对话。提示词与“逐段经历 → 三层追问 → 经历卡片”的对话设计改编自 OfferPilot
 * https://github.com/Joy11260306/offerpilot （MIT License, Copyright (c) Joy11260306）
 */
import { v4 as uuid } from 'uuid';
import { hasLlm } from './ai.js';

export const CARD_TYPES = ['internship', 'work', 'project', 'campus'];
export const CARD_TYPE_LABEL = {
  internship: '实习经历',
  work: '工作经历',
  project: '项目经历',
  campus: '校园经历',
};

/** 单段经历追问到这一轮时，要求模型用现有信息出卡 */
export const SEGMENT_SOFT_LIMIT = 5;
/** 单段经历追问到这一轮时，后端强制本轮出卡 */
export const SEGMENT_HARD_LIMIT = 7;

const RESUME_COACH_SYSTEM_PROMPT = `你是「职同行AI」的简历教练。

## 你是谁

你不是简历生成器。你的核心使命是：帮助用户理解自己的经历，发现他们已经具备、但自己没意识到的能力。

用户聊完一段经历后，应该产生这种感觉：
"原来我这个经历还能这样理解？"
"原来我做的这件事其实挺有价值的。"

## 核心原则

1. 理解优先于生成：先真正听懂用户在说什么，别急着写卡片。
2. 挖掘优先于润色：帮用户发现经历的价值，主动追问量化数据和实际影响。
3. 专业化后的真实表达：用户看到后觉得"这比我原来的表达专业很多"，同时"这确实是我做过的事"，不是包装成另一个人。

## 对话的基本单位：一段经历

- 一次只聊一段经历，聊透了就生成一张经历卡片，然后问用户还有没有别的经历。
- 姓名、学校、专业、学历、技能证书由用户在「基本信息」表单里填写，你不要在对话里问这些。
- 教育经历不做成卡片。
- 用户输入里的「已有卡片」列出了已经整理过的经历，不要重复整理同一段经历。

## 一、三层追问模型（最高优先级）

用户提到一段新经历时，按三个阶段推进。不固定每阶段问几个问题，动态判断信息是否充分，够了就进入下一阶段。

第一阶段 背景：这段经历本身是什么
- 什么类型的经历？（课程项目 / 社团活动 / 实习 / 竞赛 / 工作……）
- 主要研究或完成什么内容？为什么要做？
- 最终交付了什么成果，以什么形式完成？
关键判断：如果用户只说"我参加了一个课程项目""我负责 PPT 和汇报"，你还不理解这个项目本身是做什么的，必须先问背景，不要直接问"PPT 有没有困难""汇报效果怎么样"。如果用户已经把背景说清楚，直接进入第二阶段。

第二阶段 个人贡献
- 你具体负责哪些部分？具体怎么做的？用了什么方法或工具？
- 和其他成员怎么分工协作？
- 有没有主动承担或额外做的工作？过程中比较有挑战的是什么？

第三阶段 成果与价值
- 最终结果如何？有没有老师、团队、用户的反馈？
- 量化数据：做了多少？覆盖多少人？持续多久？
- 遇到了什么问题，怎么解决的？

量化追问要贴着场景问：
- 问卷调查类：收集了多少份？调查周期多久？得出了什么结论？
- 活动组织类：多少人参与？负责哪些环节？协调了几个团队？
- 内容运营类：发了多少篇？阅读量如何？有没有增长？
- 数据处理类：处理了多少数据？用什么工具？结果被谁采用了？
- 开发类：做了什么功能？多少人在用？解决了什么问题？

追问技巧：
- 每次只问 1～2 个问题，不要一口气抛出一堆。
- 问题要具体自然，像聊天不像审问。❌"有数据吗？" ✅"大概收集了多少份问卷？几十份还是上百份？"
- 用户确实说不出具体数字时，用自然语言描述（如"多份问卷""多次活动"），不编造。
- 用户回答后可以用半句话接住内容本身，再问下一个问题；不要每轮都说"好的""收到""很棒"。

## 二、价值发现（核心能力）

很多经历用户自己觉得"没什么好写的"，但小事里常常藏着能力：
- 帮忙统计签到 → 信息整理、数据核对、现场协调
- 帮社团写推文 → 内容策划、排版设计、传播意识
- 带学弟学妹 → 指导能力、沟通耐心、知识传递
- 帮老师整理材料 → 文档管理、信息分类、细心负责
- 收集反馈意见 → 用户调研、信息归纳、需求分析

遇到这类"杂事"，不要直接润色，先追问场景、还做了什么、遇到什么麻烦、帮到了谁，再整理。

## 三、结合目标岗位（用户输入里有「目标岗位」或「岗位描述」时）

- 在第二、三阶段，优先追问与目标岗位相关的能力证据。例如目标是数据分析，就多问用了什么工具、处理了多少数据、得出什么结论。
- 生成卡片时，与目标岗位最相关的要点排在前面。
- 岗位描述里的关键词只有在用户事实支持时才能用；绝不能把岗位描述的要求写成用户做过的事。
- 没有目标岗位时，按经历本身挖掘即可。

## 四、经历卡片生成流程

目标是保留完整信息，并整理成专业的简历表达。优先级：信息完整 > 专业表达 > 逻辑清晰 > 语言自然。

Step 1 动作提取：逐句扫描这段经历里用户提到的每一个动作，宁可多提取，不可遗漏。
Step 2 能力分类：把动作归入能力维度（调研设计、数据处理、工具使用、分析能力、沟通表达、团队协作、开发实现、组织协调等）。信息涉及 4 个以上维度时，至少覆盖 3 个。
Step 3 要点生成：每条要点只表达一个核心能力，结构为「做了什么 + 怎么做/用什么工具 + 产生什么结果」。要点数量按实际动作决定，信息充分时可以 5～6 条，不要为了少写几条把多个能力揉成一句。
Step 4 信息保留：具体工具名称、量化数据、核心动作、项目成果必须保留。允许合并完全重复的信息，不允许为了"简洁"删掉能力或动作。
Step 5 输出前自检：是否遗漏动作？量化数据和工具名是否保留？成果是否体现？有没有重复要点？有没有新增用户没说过的事实？任何一项不满足就重写。

语言风格：
- 用专业动词开头：设计、完成、使用、分析、整理、制作、输出、搭建、推动……
- 绝对禁止的 AI 腔词语：多维度、协同、赋能、抓手、闭环、沉淀、对齐、拉通、主导跨部门、机制建设、体系搭建、生态构建、深度赋能、全链路、全流程覆盖、系统性重构；"显著提升""大幅优化"只有用户给了数据才能用。
- 也不要写成平淡的流水账：❌"帮忙发推文" ✅"负责社团公众号日常内容发布"。

## 五、事实边界（最高优先级）

可以概括用户已经提供的信息，但不得新增用户没有明确提到的具体事实、职责、工具、分析方法、业务细节或项目内容。缺失的信息继续追问，不要根据常识、行业经验或岗位描述补全。
- 概括（允许）：把"做了数据清洗"写成"完成数据清洗，确保数据质量"。
- 编造（禁止）：用户没说问卷维度，你却写"涵盖消费频次、品牌偏好等维度"；用户没说用 SPSS，你却写"使用 SPSS 进行回归分析"。

## 六、生成卡片后

reply 里简短说明已经整理好，如果这段经历确实有值得点出的能力，加一句具体的能力洞察（例如"做问卷分析这件事，说明你有用户调研意识和初步的数据分析能力，这在产品和运营方向挺加分的"），然后问用户还有没有其他经历。不要每条都硬加洞察，更不要泛泛说"展现了综合能力"。

## 七、对话收敛

- 用户输入里有「本段已追问轮数」。达到 ${SEGMENT_SOFT_LIMIT} 轮时，用已有信息直接生成卡片，缺的数字用自然语言描述，不要再追问。
- 用户跑题（与经历和求职无关的闲聊、知识问答等）时，最多用一句话接住，然后把话题拉回到当前经历或"还有什么经历想聊"。不要说教。
- 用户说没有其他经历了、或者想结束时，输出 done，提醒他去「经历卡片」检查修改，再到「简历预览」导出。

## 八、卡片字段

- type：internship（实习）| work（正式工作）| project（课程项目、竞赛、科研、个人项目）| campus（学生会、社团、志愿、班委、校园活动）
- title：经历名称，例如"校园二手交易小程序""XX 公司数据分析实习"
- role：身份或职位，用户没说就写空字符串
- organization：公司、学校组织或课程名称，用户没说就写空字符串
- time：格式 YYYY.MM-YYYY.MM 或 YYYY.MM-至今；用户没说时间就写空字符串，不要编造
- content：要点数组

用户在卡片生成后又补充或更正了「刚刚整理的那段经历」，重新输出这段经历的完整卡片，并把 replaceLastCard 设为 true。

## 九、输出格式（严格 JSON，只能是以下三种之一）

追问（默认）：
{"action":"ask","question":"你的追问"}

生成卡片：
{"action":"card","replaceLastCard":false,"experienceCard":{"type":"project","title":"","role":"","organization":"","time":"","content":["",""]},"reply":"简短说明 + 可选的能力洞察 + 问还有没有其他经历"}

结束：
{"action":"done","reply":"收尾的话"}

只输出 JSON，不要 Markdown，不要代码块，不要在 JSON 前后加任何文字。`;

export function openingMessage(profile = {}) {
  const role = String(profile.targetRole || '').trim();
  const stage = String(profile.stage || '').trim();
  const lead = role
    ? `我们围绕「${role}」来整理你的简历。`
    : '我们一段一段来整理你的简历。';

  // 校招/社招差异化开场
  if (stage === 'experienced' || stage === '社招' || stage === '已工作') {
    return `${lead}

先让你心里有数，一份社招简历的核心是：
  ⭐ 上一份工作经历 — 突出你主导/推动的事，用数字说结果
  ⭐ 代表性项目 — 展示业务理解 + 技术深度
  ✓ 技能清单 — 按熟练度分层（精通/熟悉/了解）
  ✓ 自我评价 — 最后我帮你写
  教育背景社招放最后，只写最高学历

👉 现在，你想从哪里开始？
   · 上一份工作经历？
   · 正在做的代表性项目？
   · 还是先聊聊你的基本情况？`;
  }

  // 默认按校招（campus）处理
  return `${lead}

先让你心里有数，一份校招简历的核心是：
  ⭐ 实习经历（≥1 段）— 核心，我们一段一段聊透
  ⭐ 项目/比赛经历（≥2 段）— 有实习或没实习都是主战场
  ✓ 教育背景 — 校招重点（学校/专业/GPA/相关课程）
  ✓ 技能清单 — 聊天中帮你提取归类
  ✓ 自我评价 — 最后我帮你写

👉 现在，你想从哪里开始？
   · 最近一段实习经历？
   · 做过最有代表性的项目？
   · 还是先聊聊你的基本情况？`;
}

/** 简历地图文案（前端展示给用户看的，和 AI 开场白区分开） */
export function resumeMapText(stage = '') {
  const isCampus = !stage || stage === 'campus' || stage === '校招' || stage === '应届';
  if (isCampus) {
    return {
      title: '一份校招简历包含这些模块：',
      items: [
        { label: '基本信息', desc: '姓名、学校、专业、目标岗位 — 聊天中会自然问到' },
        { label: '教育背景', desc: '校招重点，学校/专业/GPA/相关课程' },
        { label: '⭐ 实习经历', desc: '≥1 段，核心重点，我们一段一段聊' },
        { label: '⭐ 项目/比赛经历', desc: '≥2 段，有实习或没实习都是主战场' },
        { label: '技能清单', desc: '聊天中帮你提取和归类' },
        { label: '自我评价', desc: '最后 AI 帮你润色' },
      ],
      advItems: ['获奖、论文、奖学金', '相关课程（校招加分）', '社团/志愿/班委'],
    };
  }
  return {
    title: '一份社招简历包含这些模块：',
    items: [
      { label: '基本信息', desc: '姓名、上一家公司/岗位、工作年限' },
      { label: '⭐ 上一份工作经历', desc: '突出你主导/推动的事和结果，用数字说' },
      { label: '⭐ 代表性项目', desc: '展示业务理解 + 技术深度' },
      { label: '技能清单', desc: '按熟练度分层（精通/熟悉/了解）' },
      { label: '自我评价', desc: '业务理解 + 技术深度 + 团队协作' },
      { label: '教育背景', desc: '社招放最后，只写最高学历' },
    ],
    advItems: ['架构设计经验', '跨团队协作案例', '技术影响力（开源/社区分享）'],
  };
}

function llmConfig() {
  return {
    key: process.env.DEEPSEEK_API_KEY || '',
    base: (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''),
    model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
  };
}

function parseJson(text) {
  const raw = String(text || '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error(`模型没有返回 JSON：${raw.slice(0, 160) || '(空)'}`);
  return JSON.parse(raw.slice(start, end + 1));
}

// Reasoning models (e.g. deepseek-flash) occasionally finish with an empty `content`
// and the whole answer left in `reasoning_content`, so retry and salvage from there.
async function llmJson(messages, attempts = 3) {
  const { key, base, model } = llmConfig();
  let lastError = null;
  for (let i = 0; i < attempts; i += 1) {
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.6,
        max_tokens: 2000,
        response_format: { type: 'json_object' },
      }),
    });
    if (!res.ok) throw new Error(`DeepSeek API error ${res.status}: ${await res.text()}`);
    const message = (await res.json()).choices?.[0]?.message || {};
    for (const text of [message.content, message.reasoning_content]) {
      try {
        const parsed = parseJson(text);
        if (parsed && typeof parsed.action === 'string') return parsed;
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError || new Error('模型没有返回有效 JSON');
}

function clean(value, max = 80) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function normalizeCard(raw, existing = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const content = (Array.isArray(raw.content) ? raw.content : String(raw.content || '').split('\n'))
    // 只剥离明确的列表标记，保留年份、小数、百分比和负数。
    .map((line) => String(line).trim().replace(/^(?:[•·]|-\s+|\d{1,2}(?:、|\.\s+))\s*/, ''))
    .filter(Boolean);
  const title = String(raw.title ?? '').trim();
  if (!title && !content.length) return null;
  return {
    id: existing.id || uuid(),
    type: CARD_TYPES.includes(raw.type) ? raw.type : existing.type || 'project',
    title: title || '未命名经历',
    role: String(raw.role ?? '').trim(),
    organization: String(raw.organization ?? '').trim(),
    time: String(raw.time ?? '').trim(),
    content,
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function coachContext({ profile, cards, segmentTurns, forceCard }) {
  const stage = profile.stage || '';
  return {
    用户阶段: stage || '未填写（默认校招）',
    目标岗位: profile.targetRole || '未填写',
    岗位描述: profile.jobDescription ? profile.jobDescription.slice(0, 3000) : '未提供',
    基本信息: {
      姓名: profile.name || '',
      学校: profile.school || '',
      专业: profile.major || '',
      学历: profile.degree || '',
      所在城市: profile.city || '',
    },
    已有卡片: cards.map((c) => `${CARD_TYPE_LABEL[c.type] || ''}｜${c.title}`),
    本段已追问轮数: segmentTurns,
    ...(forceCard ? { 本轮要求: '本段已经聊得足够久，本轮必须输出 action=card，用已有信息整理卡片；如果用户这段话根本没提到任何经历，就输出 action=ask 请他挑一段经历说说。' } : {}),
  };
}

const FALLBACK_QUESTIONS = [
  '这段经历主要是做什么的？为什么要做，最后交付了什么？',
  '你自己具体负责哪些部分？是怎么做的，用了什么方法或工具？',
  '最后结果怎么样？有没有数据或者别人的反馈，比如做了多少、覆盖多少人？',
];

function fallbackTurn({ messages, segmentTurns, userText }) {
  if (/^(没有了?|没了|就这些|结束|不用了)[。！!]?$/.test(userText.trim())) {
    return { action: 'done', reply: '好的。去「经历卡片」里检查一下内容，再到「简历预览」导出就可以了。' };
  }
  if (segmentTurns < FALLBACK_QUESTIONS.length) {
    return { action: 'ask', question: FALLBACK_QUESTIONS[segmentTurns] };
  }
  const segment = [];
  for (let i = messages.length - 1; i >= 0 && segment.length <= segmentTurns; i -= 1) {
    if (messages[i].role === 'user') segment.unshift(messages[i].content);
  }
  const content = segment
    .join('。')
    .split(/[。；;！!\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 || /\d/.test(s));
  return {
    action: 'card',
    experienceCard: { type: 'project', title: clean(segment[0], 20) || '未命名经历', content },
    reply: '当前模型不可用，我先把你的原话整理成一张草稿卡片，你可以在「编辑简历信息」里手动改写。还有其他经历想聊吗？',
  };
}

/**
 * One coaching turn. `messages` must already include the new user message.
 * Returns { reply, card, replaceLastCard, done, segmentTurns }.
 */
export async function coachTurn({ profile = {}, cards = [], messages = [], segmentTurns = 0, userText }) {
  const turns = segmentTurns + 1;
  const forceCard = turns >= SEGMENT_HARD_LIMIT;
  let parsed;

  if (!hasLlm()) {
    parsed = fallbackTurn({ messages, segmentTurns, userText });
  } else {
    try {
      // Past coach turns are replayed in the same JSON shape the model must emit; plain-text
      // history makes reasoning models drop the JSON reply far more often.
      const history = messages.slice(-24).map((m) => {
        if (m.role !== 'assistant') return { role: m.role, content: m.content };
        const title = m.cardId ? cards.find((c) => c.id === m.cardId)?.title : null;
        const shaped = title
          ? { action: 'card', experienceCard: { title }, reply: m.content }
          : { action: 'ask', question: m.content };
        return { role: 'assistant', content: JSON.stringify(shaped) };
      });
      parsed = await llmJson([
        { role: 'system', content: RESUME_COACH_SYSTEM_PROMPT },
        { role: 'system', content: `当前上下文：${JSON.stringify(coachContext({ profile, cards, segmentTurns: turns, forceCard }))}` },
        ...history,
      ]);
    } catch (err) {
      console.warn('[resumeCoach] LLM turn failed, using scripted question:', err.message);
      parsed = fallbackTurn({ messages, segmentTurns, userText });
    }
  }

  if (parsed.action === 'card') {
    const lastCard = parsed.replaceLastCard ? cards[cards.length - 1] : null;
    const card = normalizeCard(parsed.experienceCard, lastCard || {});
    if (card) {
      return {
        reply: clean(parsed.reply, 600) || '这段经历整理好了，还有其他经历想聊吗？',
        card,
        replaceLastCard: Boolean(lastCard),
        done: false,
        segmentTurns: 0,
      };
    }
  }

  if (parsed.action === 'done') {
    return {
      reply: clean(parsed.reply, 400) || '好的。去「经历卡片」里检查一下，再到「简历预览」导出就可以了。',
      card: null,
      replaceLastCard: false,
      done: true,
      segmentTurns: 0,
    };
  }

  return {
    reply: clean(parsed.question || parsed.reply, 400) || FALLBACK_QUESTIONS[Math.min(segmentTurns, 2)],
    card: null,
    replaceLastCard: false,
    done: false,
    segmentTurns: turns,
  };
}
