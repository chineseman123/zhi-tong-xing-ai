import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const { default: app } = await import('./server.js');
const port = process.env.PORT || 3001;
app.listen(port, () => {
  console.log(`职同行AI 后端已启动: http://localhost:${port}`);
  console.log(`DeepSeek LLM: ${process.env.DEEPSEEK_API_KEY ? '已配置' : '未配置（使用本地模板）'}`);
});
