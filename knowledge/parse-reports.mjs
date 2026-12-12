/**
 * 把十五五规划摘录和 AI 职业报告收成可引用的正文 JSON。
 * 结果放在资料库，和源 PDF 放在一起。不进向量库，也不进咨询请求。
 */
import { spawnSync } from 'child_process';
import { existsSync } from 'fs';
import { readFile, writeFile } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const corpus = path.join(repoRoot, '资料库');

const PLAN_PDF = path.join(corpus, '十五五规划-16-44.pdf');
const AI_PDF = path.join(corpus, 'AI职业新趋势大数据研究报告.pdf');

export async function loadPages(pdfPath) {
  const data = new Uint8Array(await readFile(pdfPath));
  const doc = await getDocument({ data, disableWorker: true, useSystemFonts: true }).promise;
  const pages = [];
  for (let number = 1; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = content.items
      .filter((item) => item.str && item.str.trim())
      .map((item) => ({
        x: item.transform[4],
        y: item.transform[5],
        text: item.str,
        font: item.fontName || '',
      }));
    pages.push({ number, height: viewport.height, items });
  }
  return pages;
}

function linesOf(items, yTolerance = 3) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const item of sorted) {
    const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= yTolerance);
    if (line) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  return lines
    .map((line) => {
      const parts = [...line.items].sort((a, b) => a.x - b.x);
      return { y: line.y, text: parts.map((part) => part.text).join('').replace(/\s+/g, '') };
    })
    .filter((line) => line.text);
}

function isPlanHeading(text) {
  return /^第[一二三四五六七八九十百零]+[篇章节]/.test(text)
    || /^专栏\d*/.test(text)
    || /^\d{2}[\u4e00-\u9fff]/.test(text);
}

export function parsePlan(pages) {
  const records = [];
  let current = null;
  const flush = () => {
    if (!current || !current.lines.length) return;
    records.push({
      page: current.page,
      printedPage: current.printedPage,
      type: 'prose',
      title: current.title,
      text: current.lines.join(''),
    });
  };

  for (const page of pages) {
    const body = linesOf(page.items.filter((item) => item.y > 90 && item.y < page.height - 40));
    const printed = page.items.find((item) => item.y < 90 && /^\d{1,3}$/.test(item.text.trim()));
    const printedPage = printed ? printed.text.trim() : '';
    for (const line of body) {
      if (isPlanHeading(line.text)) {
        flush();
        current = { page: page.number, printedPage, title: line.text, lines: [] };
        continue;
      }
      if (!current || current.page !== page.number) {
        flush();
        current = { page: page.number, printedPage, title: current?.title || '', lines: [] };
      }
      current.printedPage = printedPage;
      current.lines.push(line.text);
    }
  }
  flush();
  return records.filter((record) => record.text.length >= 12);
}

function isReadable(text) {
  const compact = text.replace(/\s/g, '');
  if (!compact) return false;
  if (/^(摘要|导论|主要发现|结构性变化启示|政策建议|参考文献|附录)$/.test(compact)) return true;
  const bad = compact.match(/[^\u4e00-\u9fffa-zA-Z0-9，。、；：？！（）()《》“”‘’%％.，:;\-—–+/[\]【】·．~～@#&*]/g) || [];
  if (bad.length / compact.length > 0.04) return false;
  if (compact.length < 12) return false;
  return true;
}

export function parseAiReport(pages) {
  const records = [];
  for (const page of pages) {
    if (page.number <= 4) continue;
    const kept = linesOf(page.items.filter((item) => item.y > 90 && item.y < page.height - 36))
      .filter((line) => isReadable(line.text));
    const blocks = [];
    let current = null;
    for (const line of kept) {
      const gap = current ? current.y - line.y : 0;
      if (!current || gap > 28) {
        current = { y: line.y, lines: [line.text] };
        blocks.push(current);
      } else {
        current.y = line.y;
        current.lines.push(line.text);
      }
    }
    for (const block of blocks) {
      const text = block.lines.join('');
      if (text.length < 12 || isChartDebris(text)) continue;
      records.push({
        page: page.number,
        type: 'prose',
        title: headingOf(text),
        text,
      });
    }
  }
  return records;
}

function isChartDebris(text) {
  if (/^（数据来源[:：]/.test(text)) return true;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  if (cjk < 8) return true;
  const digits = (text.match(/[0-9]/g) || []).length;
  if (digits > cjk * 2) return true;
  return text.length < 24 && !/[。，；：？！]/.test(text);
}

function headingOf(text) {
  const match = text.match(/^(摘要|导论|主要发现|参考文献|附录)/);
  return match ? match[1] : '';
}

async function writePack(pdfPath, sourceName, records, note) {
  const file = path.basename(pdfPath);
  const outPath = path.join(corpus, `${path.basename(file, '.pdf')}.json`);
  const pack = { sourceName, sourceFile: file, note, records };
  await writeFile(outPath, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
  const pages = new Set(records.map((record) => record.page));
  console.log(`${sourceName}: ${pages.size} 页, ${records.length} 段 -> ${outPath}`);
}

async function main() {
  const planPages = await loadPages(PLAN_PDF);
  const planRecords = parsePlan(planPages);
  await writePack(
    PLAN_PDF,
    '十五五规划纲要摘录',
    planRecords,
    '摘自《中华人民共和国国民经济和社会发展第十五个五年规划纲要》产业相关章节。正文按章节标题切开。页码 page 是本 PDF 的页序，printedPage 是纲要原书页码。',
  );

  const aiPages = await loadPages(AI_PDF);
  const aiRecords = parseAiReport(aiPages);
  await writePack(
    AI_PDF,
    'AI职业新趋势大数据研究报告',
    aiRecords,
    '正文来自文字层。图表由 ocr-ai-charts.py 接着写入；若说明里没有提到 OCR，表示图表这一步没有跑完。',
  );
  const python = path.join(here, '.venv', 'Scripts', 'python.exe');
  const script = path.join(here, 'ocr-ai-charts.py');
  if (!existsSync(python)) {
    console.log('未找到 knowledge/.venv，图表没有写入。先按 requirements.txt 装好 OCR 环境。');
    return;
  }
  const result = spawnSync(python, [script], { cwd: here, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
