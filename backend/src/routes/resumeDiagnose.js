import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { authRequired } from '../middleware/auth.js';
import { runResumeDiagnosis } from '../services/resumeDiagnose.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = process.env.DATA_DIR
  ? path.join(path.resolve(process.env.DATA_DIR), 'uploads')
  : path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['.pdf', '.docx', '.md', '.markdown', '.txt'].includes(
      path.extname(file.originalname).toLowerCase(),
    );
    cb(ok ? null : Object.assign(new Error('仅支持 PDF、DOCX、Markdown 和 TXT，旧版 DOC 请先另存为 DOCX'), { status: 400 }), ok);
  },
});

const router = Router();
router.use(authRequired);

/** 解析上传文件为纯文本 */
async function parseFile(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf') {
    // 动态 import，避免顶层加载失败
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: await fs.promises.readFile(filePath) });
    try {
      const result = await parser.getText({ pageJoiner: '' });
      return result.text || '';
    } finally {
      await parser.destroy();
    }
  }
  if (ext === '.docx') {
    const { default: mammoth } = await import('mammoth');
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value || '';
  }
  if (ext === '.md' || ext === '.markdown' || ext === '.txt') {
    return fs.readFileSync(filePath, 'utf-8');
  }
  throw new Error('不支持的文件格式');
}

/** 上传简历并解析为文本 */
router.post('/parse', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: '请上传文件' });
    const text = await parseFile(req.file.path, req.file.originalname);
    if (!text.trim()) return res.status(422).json({ error: '未识别到文字，请粘贴简历正文或上传文字版文件' });
    if (text.length > 50000) return res.status(400).json({ error: '简历超过 50000 字，请精简后重新导入' });
    res.json({ text });
  } catch (err) {
    next(err);
  } finally {
    if (req.file) fs.unlink(req.file.path, (err) => {
      if (err) console.error('简历临时文件清理失败', err);
    });
  }
});

/** 提交 JD + 简历文本，返回诊断报告 */
router.post('/diagnose', async (req, res, next) => {
  try {
    const { jobName, jd, resumeText } = req.body || {};
    if (!resumeText || !resumeText.trim()) {
      return res.status(400).json({ error: '请提供简历内容' });
    }
    if (!jd || !jd.trim()) {
      return res.status(400).json({ error: '请提供目标岗位 JD' });
    }
    if (String(jobName || '').length > 100 || jd.length > 20000 || resumeText.length > 50000) {
      return res.status(400).json({ error: '岗位名称限 100 字，JD 限 20000 字，简历限 50000 字，请精简后重试' });
    }
    const report = await runResumeDiagnosis({ jobName: String(jobName || ''), jd, resumeText });
    res.json(report);
  } catch (err) {
    next(err);
  }
});

export default router;
