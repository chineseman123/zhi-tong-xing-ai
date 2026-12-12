import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import './db.js';
import authRoutes from './routes/auth.js';
import planningRoutes from './routes/planning.js';
import resumeRoutes from './routes/resumes.js';
import applicationRoutes from './routes/applications.js';
import catalogRoutes from './routes/catalog.js';
import resumeDiagnoseRoutes from './routes/resumeDiagnose.js';
import { hasLlm } from './services/ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3001;

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  }),
);
app.use(express.json({ limit: '2mb' }));
// 部署时上传文件放持久磁盘 DATA_DIR 下，本地开发用 backend/uploads
const uploadDir = process.env.DATA_DIR
  ? path.join(path.resolve(process.env.DATA_DIR), 'uploads')
  : path.join(__dirname, '..', 'uploads');
app.use('/uploads', express.static(uploadDir));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'zhiyin-backend',
    llmConfigured: hasLlm(),
    time: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/planning', planningRoutes);
app.use('/api/resumes', resumeRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/resume-diagnose', resumeDiagnoseRoutes);

// 生产同域部署：前端构建产物在 backend/public，非 API 请求回 SPA 页面
const webDir = path.join(__dirname, '..', 'public');
if (fs.existsSync(path.join(webDir, 'index.html'))) {
  app.use(express.static(webDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(webDir, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || '服务器错误' });
});

app.listen(PORT, () => {
  console.log(`职同行AI 后端已启动: http://localhost:${PORT}`);
  console.log(`DeepSeek LLM: ${hasLlm() ? '已配置' : '未配置（使用本地模板）'}`);
});
