/**
 * 把《2025人力资源白皮书》整理成可引用的记录。
 *
 * 这是离线版面解析，不进入咨询 Agent，也不做向量检索。
 * PDF 文字层里每个字都有坐标，但保存顺序是绘制顺序。
 * 这里按坐标恢复阅读顺序：页眉页脚丢掉，长句收成正文，
 * 柱状图按「类别轴 + 左右系列」收成表。同一页的正文和表用 page 对齐。
 */
import { readFile, writeFile } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

const DEFAULT_PDF = path.join(repoRoot, '资料库', '2025人力资源白皮书.pdf');
const DEFAULT_OUT = path.join(repoRoot, '资料库', '2025人力资源白皮书.json');

const SOURCE_NAME = '2025人力资源白皮书';

/** 这些页没有研究结论，整页不入库。 */
const DROPPED_PAGES = [
  { page: 1, reason: '封面' },
  { page: 2, reason: '薪酬报告广告' },
  { page: 3, reason: '目录' },
  { page: 4, reason: '篇章扉页' },
  { page: 10, reason: '篇章扉页' },
  { page: 20, reason: '篇章扉页' },
  { page: 23, reason: '篇章扉页' },
  { page: 28, reason: '篇章扉页' },
  { page: 32, reason: '篇章扉页' },
  { page: 36, reason: '更多调研报告' },
  { page: 37, reason: '关于我们与法律声明' },
];

const HEADER_Y = 645;
const FOOTER_Y = 52;

export async function parseWhitepaper(pdfPath) {
  const data = new Uint8Array(await readFile(pdfPath));
  const doc = await getDocument({ data, disableWorker: true, useSystemFonts: true }).promise;
  const dropped = new Set(DROPPED_PAGES.map((item) => item.page));
  const records = [];

  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    if (dropped.has(pageNumber)) continue;
    const page = await doc.getPage(pageNumber);
    records.push(...parsePage(pageNumber, await loadItems(page)));
  }

  return {
    sourceName: SOURCE_NAME,
    sourceFile: path.basename(pdfPath),
    note: '同一 page 上的 prose 与 chart 互为对照。叙述引用 prose，数字引用 chart；两者冲突时不引用。',
    droppedPages: DROPPED_PAGES,
    records,
  };
}

async function loadItems(page) {
  const content = await page.getTextContent();
  return content.items
    .filter((item) => item.str && item.str.trim())
    .map((item) => ({
      x: item.transform[4],
      y: item.transform[5],
      w: item.width || item.str.length * 8,
      text: item.str.trim(),
    }))
    .filter((item) => item.y > FOOTER_Y && item.y < HEADER_Y);
}

function parsePage(pageNumber, items) {
  const parts = buildParts(items);
  const consumed = new Set();
  const charts = [
    ...findVerticalBarCharts(parts, consumed),
    ...findHorizontalBarCharts(parts, consumed),
  ];
  const titles = findTitles(parts, consumed);
  const proseBlocks = findProse(parts, consumed);

  const blocks = [
    ...charts.filter(isReliableChart).map((chart) => ({ ...chart, kind: 'chart', y: chart.y })),
    ...proseBlocks.map((block) => ({ ...block, kind: 'prose', y: block.y })),
  ].sort((a, b) => b.y - a.y);

  return blocks.map((block) => {
    const title = nearestTitle(titles, block.y);
    if (block.kind === 'chart') {
      return {
        page: pageNumber,
        type: 'chart',
        title: title || block.title || '',
        headers: block.headers,
        rows: block.rows,
        text: chartToText(title || block.title || '', block.headers, block.rows),
      };
    }
    return {
      page: pageNumber,
      type: 'prose',
      title: title || '',
      text: block.text,
    };
  }).filter((record) => record.type === 'chart' || record.text.length >= 12);
}

function buildParts(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const item of sorted) {
    const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= 2.5);
    if (line) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }

  const parts = [];
  for (const line of lines) {
    const spans = [...line.items].sort((a, b) => a.x - b.x);
    let current = null;
    for (const item of spans) {
      const gap = current ? item.x - (current.x + current.w) : 0;
      if (!current || gap > 8) {
        current = { x: item.x, y: line.y, w: item.w, text: item.text, items: [item] };
        parts.push(current);
      } else {
        current.text += item.text;
        current.w = item.x + item.w - current.x;
        current.items.push(item);
      }
    }
  }
  return parts;
}

function findVerticalBarCharts(parts, consumed) {
  const charts = [];
  for (const lineParts of groupByLine(parts)) {
    const labels = lineParts.filter((part) => isCategoryLabel(part.text));
    if (labels.length < 3) continue;
    if (labels[labels.length - 1].x - labels[0].x < 120) continue;

    const axisY = lineParts[0].y;
    const minGap = minimumGap(labels.map((label) => label.x));
    const maxDx = Math.min(36, minGap * 0.48);
    const band = parts.filter((part) => part.y > axisY + 6 && part.y < axisY + 150);
    const years = band.filter((part) => isYear(part.text)).sort((a, b) => a.x - b.x);
    const numbers = band.filter((part) => isNumber(part.text) && !isYear(part.text));

    const rows = [];
    for (const label of labels) {
      const values = numbers
        .filter((number) => Math.abs(number.x - label.x) <= maxDx)
        .sort((a, b) => a.x - b.x);
      if (!values.length) continue;
      rows.push({ label: label.text, values });
    }
    if (rows.length < 3) continue;

    const width = rows[0].values.length;
    if (rows.some((row) => row.values.length !== width)) continue;

    markConsumed(consumed, labels);
    markConsumed(consumed, years);
    for (const row of rows) markConsumed(consumed, row.values);

    const headers = ['类别', ...seriesHeaders(years, width)];
    charts.push({
      y: Math.max(axisY, ...band.map((part) => part.y)),
      title: '',
      headers,
      rows: rows.map((row) => [row.label, ...row.values.map((value) => value.text)]),
    });
  }
  return charts;
}

function findHorizontalBarCharts(parts, consumed) {
  const labels = parts.filter((part) => !consumed.has(part) && isCategoryLabel(part.text));
  const groups = [];
  for (const label of labels) {
    const group = groups.find((candidate) => Math.abs(candidate.x - label.x) <= 16);
    if (group) group.labels.push(label);
    else groups.push({ x: label.x, labels: [label] });
  }

  const charts = [];
  for (const group of groups) {
    if (group.labels.length < 3) continue;
    const ys = group.labels.map((label) => label.y);
    if (Math.max(...ys) - Math.min(...ys) < 36) continue;

    const assigned = new Map();
    for (const number of parts) {
      if (consumed.has(number) || !isNumber(number.text) || isYear(number.text)) continue;
      let best = null;
      let bestDy = 18;
      for (const label of group.labels) {
        const dy = Math.abs(number.y - label.y);
        const onRight = number.x > label.x + 16 && number.x < label.x + 320;
        if (onRight && dy < bestDy) {
          best = label;
          bestDy = dy;
        }
      }
      if (!best) continue;
      if (!assigned.has(best)) assigned.set(best, []);
      assigned.get(best).push(number);
    }

    const rows = group.labels
      .filter((label) => assigned.has(label))
      .map((label) => ({
        label,
        values: assigned.get(label).sort((a, b) => a.x - b.x),
      }));
    if (rows.length < 3) continue;

    const width = rows[0].values.length;
    if (rows.some((row) => row.values.length !== width)) continue;

    const top = Math.max(...group.labels.map((label) => label.y));
    const years = parts
      .filter((part) => isYear(part.text) && part.y > top && part.y < top + 50 && part.x > group.x)
      .sort((a, b) => a.x - b.x);

    markConsumed(consumed, rows.map((row) => row.label));
    markConsumed(consumed, years);
    for (const row of rows) markConsumed(consumed, row.values);

    rows.sort((a, b) => b.label.y - a.label.y);
    charts.push({
      y: top,
      title: '',
      headers: ['类别', ...seriesHeaders(years, width)],
      rows: rows.map((row) => [row.label.text, ...row.values.map((value) => value.text)]),
    });
  }
  return charts;
}

function findTitles(parts, consumed) {
  return groupByLine(parts)
    .filter((line) => line.length === 1 && isHeading(line[0].text) && !consumed.has(line[0]))
    .map((line) => ({ y: line[0].y, text: line[0].text, part: line[0] }));
}

function findProse(parts, consumed) {
  const lines = groupByLine(parts)
    .map((line) => line.filter((part) => !consumed.has(part)))
    .filter((line) => line.length > 0)
    .map((line) => ({
      y: line[0].y,
      x: Math.min(...line.map((part) => part.x)),
      text: joinLine(line),
      parts: line,
    }))
    .filter((line) => isProseText(line.text) && !isHeading(line.text) && !isContaminated(line.text));

  const blocks = [];
  let current = null;
  for (const line of lines) {
    const continues = current
      && current.y - line.y < 22
      && Math.abs(current.x - line.x) < 20;
    if (!continues) {
      current = { y: line.y, x: line.x, lines: [line] };
      blocks.push(current);
    } else {
      current.lines.push(line);
      current.y = line.y;
    }
  }

  return blocks.map((block) => ({
    y: block.lines[0].y,
    text: block.lines.map((line) => line.text).join(''),
  }));
}

function joinLine(parts) {
  const sorted = [...parts].sort((a, b) => a.x - b.x);
  let text = '';
  for (let index = 0; index < sorted.length; index += 1) {
    const part = sorted[index];
    if (index > 0) {
      const previous = sorted[index - 1];
      const gap = part.x - (previous.x + previous.w);
      if (gap > 36 && isNumber(part.text)) continue;
      if (gap > 14) text += ' ';
    }
    text += part.text;
  }
  return text.replace(/\s+/g, '');
}

function nearestTitle(titles, y) {
  const above = titles.filter((title) => title.y >= y - 8);
  if (!above.length) return '';
  above.sort((a, b) => a.y - b.y);
  const nearest = above[0];
  return nearest.y - y < 280 ? nearest.text : '';
}

function seriesHeaders(years, width) {
  const unique = [];
  for (const year of years) {
    const label = year.text.endsWith('年') ? year.text : `${year.text}年`;
    if (!unique.includes(label)) unique.push(label);
  }
  if (unique.length >= width) return unique.slice(0, width);
  return Array.from({ length: width }, (_, index) => unique[index] || `系列${index + 1}`);
}

function isReliableChart(chart) {
  const labels = chart.rows.map((row) => row[0]);
  if (new Set(labels).size !== labels.length) return false;
  if (labels.some((label) => label.length < 2 || cjkCount(label) < 1)) return false;
  if (hasComplementPair(chart.rows)) return false;
  const series = chart.headers.slice(1);
  if (series.length > 1 && series.some((header) => header.startsWith('系列'))) return false;
  if (series.length === 1 && series[0] === '系列1') chart.headers = ['类别', '数值'];
  return true;
}

function hasComplementPair(rows) {
  const values = rows.flatMap((row) => row.slice(1).map(parsePercent)).filter((value) => value != null);
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      const sum = values[i] + values[j];
      if (sum > 99.6 && sum < 100.4) return true;
    }
  }
  return false;
}

function parsePercent(text) {
  if (!text.endsWith('%')) return null;
  const value = Number(text.slice(0, -1));
  return Number.isFinite(value) ? value : null;
}

function isContaminated(text) {
  if (/%\d/.test(text)) return true;
  if (/%(?![的了和与较占至到约在为及或，。；、）)])[\u4e00-\u9fff]/.test(text)) return true;
  if (/[¥￥]\d[\d,]*(?!元|\/|）|，|。)/.test(text)) return true;
  return false;
}

function chartToText(title, headers, rows) {
  const head = `| ${headers.join(' | ')} |`;
  const rule = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.join(' | ')} |`).join('\n');
  return [title, head, rule, body].filter(Boolean).join('\n');
}

function groupByLine(parts) {
  const lines = [];
  const sorted = [...parts].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const part of sorted) {
    const line = lines.find((candidate) => Math.abs(candidate[0].y - part.y) <= 2.5);
    if (line) line.push(part);
    else lines.push([part]);
  }
  return lines;
}

function markConsumed(consumed, parts) {
  for (const part of parts) {
    consumed.add(part);
    for (const item of part.items || []) consumed.add(item);
  }
}

function minimumGap(values) {
  const sorted = [...values].sort((a, b) => a - b);
  let gap = Infinity;
  for (let index = 1; index < sorted.length; index += 1) {
    gap = Math.min(gap, sorted[index] - sorted[index - 1]);
  }
  return gap;
}

function cjkCount(text) {
  return (text.match(/[\u4e00-\u9fff]/g) || []).length;
}

function isYear(text) {
  return /^20\d{2}年?$/.test(text);
}

function isNumber(text) {
  return /^[¥￥]?\d{1,3}(,\d{3})*(\.\d+)?%?$/.test(text) || /^\d+(\.\d+)?%?$/.test(text);
}

function isCategoryLabel(text) {
  const compact = text.replace(/\s/g, '');
  return cjkCount(compact) >= 1
    && cjkCount(compact) <= 8
    && compact.length <= 8
    && !isNumber(compact)
    && !isYear(compact)
    && !/[。，、；：]/.test(compact);
}

function isHeading(text) {
  return cjkCount(text) >= 4
    && cjkCount(text) <= 22
    && text.length <= 24
    && !/[。，、；]/.test(text)
    && !isNumber(text);
}

function isProseText(text) {
  return cjkCount(text) >= 10 || (cjkCount(text) >= 6 && /[。，、；]/.test(text));
}

function chartByLabel(pack, page, label) {
  return pack.records.find((record) => record.page === page && record.type === 'chart' && record.rows.some((row) => row[0] === label));
}

function assertKnownCharts(pack) {
  const city = chartByLabel(pack, 9, '北京');
  const expectedCity = [
    ['北京', '15.2%', '14.7%'],
    ['上海', '15.4%', '15.1%'],
    ['深圳', '15.6%', '15.0%'],
    ['广州', '15.3%', '14.9%'],
    ['新一线', '15.3%', '14.9%'],
    ['其他', '14.9%', '14.5%'],
  ];
  assertRows('第9页城市离职率', city, expectedCity);

  const role = chartByLabel(pack, 6, '经理');
  assertRows('第6页招聘周期', role, [
    ['经理', '59', '61'],
    ['主管', '39', '40'],
    ['员工', '21', '22'],
  ]);

  const firm = chartByLabel(pack, 9, '民营企业');
  assertRows('第9页企业性质离职率', firm, [
    ['外资欧美', '12.9%', '12.7%'],
    ['外资非欧美', '13.5%', '13.2%'],
    ['合资合作', '15.5%', '15.2%'],
    ['国有企业', '11.0%', '10.8%'],
    ['民营企业', '17.0%', '16.6%'],
  ]);
}

function assertRows(name, chart, expected) {
  const actual = chart ? chart.rows.map((row) => row.join(' ')).join(' / ') : '缺失';
  const wanted = expected.map((row) => row.join(' ')).join(' / ');
  if (actual !== wanted) {
    throw new Error(`${name} 对不上\n得到：${actual}\n期望：${wanted}`);
  }
}

async function main() {
  const pdfPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_PDF;
  const outPath = process.argv[3] ? path.resolve(process.argv[3]) : DEFAULT_OUT;
  const pack = await parseWhitepaper(pdfPath);
  assertKnownCharts(pack);
  await writeFile(outPath, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');

  const prose = pack.records.filter((record) => record.type === 'prose').length;
  const charts = pack.records.filter((record) => record.type === 'chart').length;
  const pages = new Set(pack.records.map((record) => record.page));
  console.log(`写入 ${outPath}`);
  console.log(`保留 ${pages.size} 页，正文 ${prose} 段，图表 ${charts} 张`);
  console.log('已核对：第6页招聘周期，第9页城市离职率、企业性质离职率');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
