import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * 本地证据库（小数据，不做 RAG）。
 * 按城市 / 行业 / 岗位关键词做确定性选取，产出带「来源+页码」的证据卡片，
 * 由 career.js 在 explore / recommend / report 三个环节拼进 prompt。
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const knowledgeDir = path.join(__dirname, '..', '..', '..', 'data', 'knowledge');

const REPORT_FILES = [
  '2025人力资源白皮书.json',
  'AI职业新趋势大数据研究报告.json',
  '十五五规划-16-44.json',
];
const CITY_FILE = '全国主要城市优势产业结构.json';

/** 单条证据正文截断长度，控制 token */
const MAX_TEXT = 320;
/** 泛词命中太多，不作选取依据 */
const STOP_TERMS = new Set(['技术', '服务', '管理', '工程', '科技', '其他', '不限', '互联网']);

let cache = null;

/** 岗位/角色后缀，剥离后取核心词参与匹配 */
const ROLE_SUFFIX = /(工程师|经理|专员|顾问|分析师|设计师|运营|开发|师|员)+$/;

function cleanTerm(t) {
  return String(t || '')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
}

/**
 * 术语归一化 + 扩展：
 * - 去括号注释（「通信服务（产品、运营）」→「通信服务」）
 * - 按分隔符拆分
 * - 剥角色后缀（「大模型应用工程师」→「大模型应用」）
 * - ≥4 字的词再补 3 字滑窗子串（「大模型应用」→「大模型」也能命中报告原文）
 */
function expandTerms(terms) {
  const out = new Set();
  for (const raw of terms || []) {
    const cleaned = cleanTerm(raw);
    if (!cleaned) continue;
    for (let p of cleaned.split(/[、/·\s]+/).filter(Boolean)) {
      const stripped = p.replace(ROLE_SUFFIX, '');
      if (stripped.length >= 2) p = stripped;
      if (p.length < 2 || STOP_TERMS.has(p)) continue;
      out.add(p);
      if (p.length >= 4) {
        for (let i = 0; i + 3 <= p.length; i += 1) out.add(p.slice(i, i + 3));
      }
    }
  }
  return [...out];
}

function loadKnowledge() {
  if (cache) return cache;
  const reports = [];
  for (const file of REPORT_FILES) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(knowledgeDir, file), 'utf-8'));
      const dropped = new Set((raw.droppedPages || []).map((d) => d.page));
      reports.push({
        source: raw.sourceName || file.replace(/\.json$/, ''),
        records: (raw.records || []).filter((r) => !dropped.has(r.page)),
      });
    } catch {
      // 单个资料缺失/损坏不阻塞整体
    }
  }
  let cities = [];
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(knowledgeDir, CITY_FILE), 'utf-8'));
    cities = raw.cities || [];
  } catch {
    // 同上
  }
  cache = { reports, cities };
  return cache;
}

function clip(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}…` : t;
}

function buildCityCard(cityName) {
  const { cities } = loadKnowledge();
  const name = String(cityName || '').trim();
  if (!name) return null;
  const hit = cities.find((c) => name.includes(c.city) || c.city.includes(name));
  if (!hit) return null;
  const parts = (hit.industries || []).map((ind) => {
    const seg = [`${ind.core}（${(ind.sectors || []).join('、')}）`];
    if (ind.hubs?.length) seg.push(`聚集区：${ind.hubs.join('、')}`);
    if (ind.companies?.length) seg.push(`代表企业(示例)：${ind.companies.join('、')}`);
    return seg.join('，');
  });
  return {
    source: '全国主要城市优势产业结构',
    page: null,
    type: 'city',
    title: `${hit.city}优势产业`,
    text: `${hit.city}优势产业：${parts.join('；')}`,
  };
}

function scoreRecord(record, terms) {
  let score = 0;
  const title = record.title || '';
  const text = record.text || '';
  for (const term of terms) {
    if (!term || term.length < 2 || STOP_TERMS.has(term)) continue;
    if (title.includes(term)) score += 3;
    score += Math.min(text.split(term).length - 1, 3);
  }
  return score;
}

/**
 * 选取证据卡片。
 * @param {{city?: string, terms?: string[], limit?: number}} input
 * @returns {Array<{source:string, page:number|null, type:string, title:string, text:string}>}
 */
export function pickEvidence({ city, terms = [], limit = 6 } = {}) {
  const { reports } = loadKnowledge();
  const cards = [];

  const cityEvidence = buildCityCard(city);
  if (cityEvidence) cards.push(cityEvidence);

  const expanded = expandTerms(terms);
  const seen = new Set();
  const scored = [];
  for (const report of reports) {
    for (const record of report.records) {
      const score = scoreRecord(record, expanded);
      if (score <= 0) continue;
      const key = `${report.source}#${record.page}#${record.type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      scored.push({
        source: report.source,
        page: record.page ?? null,
        type: record.type,
        title: record.title || '',
        text: clip(record.text),
        score,
      });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  for (const item of scored.slice(0, Math.max(0, limit - cards.length))) {
    const { score, ...card } = item;
    cards.push(card);
  }
  return cards;
}

/** 报告末尾「数据依据」模块的展示结构（由后端确定性附加，不依赖模型输出） */
export function toDataBasis(cards) {
  return (cards || []).map((c) => ({
    source: c.source,
    page: c.page,
    title: c.title || String(c.text || '').slice(0, 24),
  }));
}

/** 仅供调试：查看当前加载情况 */
export function knowledgeStats() {
  const { reports, cities } = loadKnowledge();
  return {
    reports: reports.map((r) => ({ source: r.source, records: r.records.length })),
    cities: cities.length,
  };
}
