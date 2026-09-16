import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import './db.js';
import authRoutes from './routes/auth.js';
import planningRoutes from './routes/planning.js';
import resumeRoutes from './routes/resumes.js';
import applicationRoutes from './routes/applications.js';
import catalogRoutes from './routes/catalog.js';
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
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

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

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || '服务器错误' });
});

app.listen(PORT, () => {
  console.log(`职同行AI 后端已启动: http://localhost:${PORT}`);
  console.log(`DeepSeek LLM: ${hasLlm() ? '已配置' : '未配置（使用本地模板）'}`);
});
