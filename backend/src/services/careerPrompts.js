import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const docsDir = path.join(__dirname, '..', '..', '..', 'docs', 'career-agent');

const cache = new Map();

function readDoc(name) {
  if (cache.has(name)) return cache.get(name);
  const full = path.join(docsDir, name);
  const text = fs.readFileSync(full, 'utf-8');
  cache.set(name, text);
  return text;
}

export function loadCorePolicy() {
  return readDoc('career-core-policy.md');
}

export function loadStage1Playbook() {
  return readDoc('career-stage-1-playbook.md');
}

export function loadStage2Playbook() {
  return readDoc('career-stage-2-playbook.md');
}

export function loadOutputSchema() {
  return readDoc('career-output-schema.md');
}

export function loadExamples() {
  return readDoc('career-examples.md');
}

export function loadEvidenceRules() {
  return readDoc('career-evidence-rules.md');
}

/** 统一称呼规则：有名字只叫全名，没名字叫同学 */
export const NAMING_RULE = '【称呼规则】称呼用户时：登记信息里有名字就一律叫全名（如「张小明」），严禁「张老师」「小张」「小明」「张先生/女士」等任何变体；没有名字就统一称「同学」。该规则适用于所有回复、画像卡与报告。';

/** System prompt for explore / confirm turns. */
export function buildExploreSystemPrompt() {
  // docs 常改：每次重建时清缓存，避免「记下了」等旧文案继续生效
  cache.clear();
  return [
    loadCorePolicy(),
    '',
    '---',
    '',
    loadStage1Playbook(),
    '',
    '---',
    '',
    loadOutputSchema(),
    '',
    '---',
    '',
    loadEvidenceRules(),
    '',
    '---',
    '',
    '参考示例（学习判断方式，输出仍须完整 JSON 外壳）：',
    '',
    loadExamples(),
    '',
    NAMING_RULE,
  ].join('\n');
}

/** System prompt for recommendation map. */
export function buildRecommendSystemPrompt() {
  return [
    loadCorePolicy(),
    '',
    '---',
    '',
    loadStage2Playbook(),
    '',
    '---',
    '',
    loadOutputSchema(),
    '',
    '---',
    '',
    loadEvidenceRules(),
    '',
    '当前任务：action 必须为 map_directions，输出 directionMap，总计 3～5 个方向。',
    '无市场检索：salaryEvidence 必须为 []，禁止编造精确薪资。',
    NAMING_RULE,
  ].join('\n');
}
