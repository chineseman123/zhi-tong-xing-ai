# 职同行AI · MVP 实现说明

基于《职同行AI_商业化需求文档_V.3.0.docx》（文档内部版本标注为 V1.0）落地的 **可运行 Web MVP**。

## 快速启动

```bash
# 终端 1：后端
cd backend
npm install
npm run dev

# 终端 2：前端
cd frontend
npm install
npm run dev
```

浏览器打开：http://localhost:5173

可选：复制 `.env.example` 为 `.env`，填入 `DEEPSEEK_API_KEY` 后重启后端，报告/简历会走大模型；不填也能用本地规则+模板完整跑通。

## 实现过程（做了什么）

1. **读 PRD**：明确 MVP 优先做「职业规划三阶段 + AI 简历 + 求职工作台」，商业化/社区/微服务等放到后续。
2. **定技术栈**（对齐你之前的目标 + PRD 可落地部分）：
   - 前端：React + Vite + React Router + Recharts
   - 后端：Node.js + Express
   - 数据：JSON 文件存储（本机无 VS C++，`better-sqlite3` 编译失败，故改用纯 JS 存储）
   - AI：DeepSeek API（可选）+ 本地规则匹配/模板兜底
3. **搭目录骨架**，写入岗位样本库 `data/jobs.json`（15 个演示岗位）。
4. **实现后端 API**：注册登录、规划会话、简历库/AI 对话、投递/笔试/面试、统计看板。
5. **实现前端页面**：首页、登录注册、规划问卷与报告、AI 简历、工作台、看板。
6. **本地验证**：依赖安装、后端启动、API 健康检查。

## 项目结构

```text
职同行AI-求职咨询助手/
├── frontend/                 # React 前端
│   └── src/
│       ├── pages/            # Home / Auth / Planning / Resume / Workbench / Dashboard
│       ├── components/       # Layout
│       ├── api.js
│       └── index.css
├── backend/                  # Express 后端
│   └── src/
│       ├── routes/           # auth / planning / resumes / applications
│       ├── services/         # matcher.js（规则匹配）/ ai.js（LLM+模板）
│       ├── middleware/auth.js
│       ├── db.js             # JSON 存储
│       ├── index.js / server.js
│       └── uploads/          # 简历文件
├── data/jobs.json            # 岗位样本（技能/专业/城市映射）
├── ai/                       # Python RAG/PDF 扩展占位（未实现）
├── .env.example
└── README.md
```

## 已实现（对照 PRD）

| 模块 | 状态 | 说明 |
|------|------|------|
| 注册/登录 | ✅ MVP | JWT；密码明文（仅本地演示） |
| 规划前置信息 | ✅ | 性别/学历/专业/城市 |
| 三屏认知探索 | ✅ | 热爱、约束、意向岗位 |
| 初期画像卡 | ✅ | 标签与约束展示 |
| 跨岗位匹配 | ✅ 简化 | 规则引擎 + 15 岗位样本，非完整 Excel 映射表 |
| 报告生成 | ✅ 简化 | 有 Key 走 DeepSeek；无 Key 本地模板；**无 PDF 导出** |
| AI 简历教练 | ✅ | 逐段经历对话 + 三层追问 + 经历卡片（对话设计改编自 [OfferPilot](https://github.com/Joy11260306/offerpilot)，MIT）；可结合目标岗位/JD，可从职业咨询带入方向 |
| 简历库上传/删/下载 | ✅ | PDF/Word/MD；Word 在线预览未做（按 PRD） |
| 投递 CRUD + 笔试/面试 | ✅ | 状态流转、筛选 |
| 数据看板 | ✅ | 漏斗、7 日趋势、城市分布 |

## 无法一步到位 / 明确未做（请勿当作已完成）

### 产品功能缺口

1. **真实 RAG**：Chroma + 本地 Embedding + 50–80 份行业 PDF 向量库 —— 未做（`ai/` 仅占位）。
2. **技能→岗位 Excel 映射表 / 城市-产业分布表 / 行业薪资排名表**：PRD 依赖的数据资产未采购/整理，现用 `jobs.json` 演示样本。
3. **教育部专业目录自动补全**：未接官方目录，专业为普通输入框。
4. **规划报告 PDF 导出**（python-docx / reportlab + 模板引擎）：未做，仅网页展示 JSON 报告。
5. **简历多种 PDF 模板 / 按 JD 定向优化**：未做。
6. **PDF.js 在线预览**：未集成，PDF 仅可新窗口打开原文件。
7. **行业/岗位百科**：PRD 功能优先级中有，未开发页面。
8. **社区维护 / 内容社区**：未做。
9. **1v1 学长/专家咨询撮合、佣金、专家入驻**：未做。
10. **支付（微信/支付宝）、会员订阅、职业测评付费**：未做。
11. **小程序 / H5 分享落地页 / 管理后台**：未做。
12. **独立「新增笔试/面试」自动创建投递的入口二**：工作台目前以投递卡片内添加入口为主。

### 技术与工程缺口

13. **微服务架构**（用户/对话/推荐/支付等拆分）、API Gateway、K8s：未做，当前单体 Express。
14. **PostgreSQL / MySQL / Redis / OSS**：未部署；现为本地 JSON + 本地 uploads。
15. **密码哈希（bcrypt）、短信/OAuth 登录、内容审核、对话加密**：未做。
16. **LangGraph / 复杂对话状态机**：PRD 也说 MVP 不用；当前为简单 stage 字段。
17. **大模型幻觉的人工审核流、置信度生产级标定**：仅有演示级置信度标签。
18. **本机安装 Visual Studio C++ 工具链后切回 SQLite/更好存储**：待你环境具备后再升级。

### 商业与运营（文档有、代码无）

19. 冷启动/KOL/校园大使、裂变分享职业规划报告、专家免佣金期等运营能力 —— 纯业务，无系统。
20. 财务测算、OKR 看板中的 MAU/付费转化等运营指标 —— 无埋点与后台。

## 建议的下一迭代顺序

1. 配置 DeepSeek Key，验收真实 LLM 报告质量  
2. 整理 50 岗映射表，替换 `jobs.json`  
3. Python 侧做 PDF 报告导出  
4. 接入真正的 SQLite/PostgreSQL + 密码哈希  
5. 再考虑支付与专家撮合  

---

**诚实结论**：这是一份能演示主流程的 MVP，不是 PRD 全文的完整商业化产品。上面「无法一步到位」清单里的每一项，都需要单独排期，不能假装已经做完。
