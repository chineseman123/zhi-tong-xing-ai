import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadJson(name) {
  const p = path.join(__dirname, '..', '..', '..', 'data', name);
  return JSON.parse(fs.readFileSync(p, 'utf-8'));
}

const majorsPack = loadJson('majors.json');
const industriesPack = loadJson('industries.json');
const eastMoneyPack = loadJson('eastmoney-industry-map.json');

export const majors = majorsPack.items;
export const industries = industriesPack.items;

const eastMoneyByPath = new Map(eastMoneyPack.items.map((item) => [item.eastmoney, item]));

export function mapEastMoneyIndustry(name) {
  return eastMoneyByPath.get(String(name || '').trim()) || null;
}

export function searchMajors(q, limit = 12) {
  const query = String(q || '').trim();
  if (!query) return majors.slice(0, limit);
  return majors
    .filter((m) => `${m.l1}${m.l2}`.includes(query) || query.includes(m.l2.replace(/类$/, '')))
    .slice(0, limit);
}

export function resolveMajor(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  const exact = majors.find((m) => m.l2 === text || `${m.l1}/${m.l2}` === text);
  if (exact) return exact;
  const fuzzy = majors.find((m) => text.includes(m.l2.replace(/类$/, '')) || m.l2.includes(text));
  return fuzzy || { l1: '', l2: text, unofficial: true };
}

export function industryClosedList() {
  return industries.map((i) => `${i.l1} / ${i.l2}`);
}

export function findIndustry(l1, l2) {
  return industries.find((i) => i.l1 === l1 && i.l2 === l2) || null;
}

export function catalogMeta() {
  return {
    majors: { source: majorsPack.source, count: majors.length },
    industries: { source: industriesPack.source, count: industries.length },
  };
}
