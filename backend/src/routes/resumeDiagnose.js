import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuid } from 'uuid';
import { fileURLToPath } from 'url';
import { authRequired } from '../middleware/auth.js';
import { runResumeDiagnosis } from '../services/resumeDiagnose.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['.pdf', '.docx', '.doc', '.md', '.markdown', '.txt'].includes(
      path.extname(file.originalname).toLowerCase(),
    );
    cb(ok ? null : new Error('仅支持 PDF / Word / Markdown / TXT'), ok);
  },
});

const router = Router();
router.use(authRequired);

/** 解析上传文件为纯文本 */
async function parseFile(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf') {
    // 动态 import，避免顶层加载失败
    const { default: pdfParse } = await import('pdf-parse');
    const dataBuffer = fs.readFileSync(filePath);
    const data = await pdfParse(dataBuffer);
    return data.text || '';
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
    // 清理临时文件
    try {
      fs.unlinkSync(req.file.path);
    } catch (_) {}
    res.json({ text: text.slice(0, 50000) });
  } catch (err) {
    if (req.file) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
    }
    next(err);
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
    const report = await runResumeDiagnosis({
      jobName: String(jobName || '').slice(0, 100),
      jd: String(jd).slice(0, 20000),
      resumeText: String(resumeText).slice(0, 50000),
    });
    res.json(report);
  } catch (err) {
    next(err);
  }
});

export default router;
