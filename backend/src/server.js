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

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  }),
);
app.use(express.json({ limit: '2mb' }));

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
  if (res.headersSent) return _next(err);
  const status = err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || '服务器错误' });
});

export default app;
