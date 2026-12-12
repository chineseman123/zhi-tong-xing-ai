# 职业规划 Agent 文档说明

本目录只服务「功能一：职业咨询 / 规划」。

| 文件 | 用途 | 何时加载 |
|------|------|----------|
| `career-core-policy.md` | 角色、CareerState、Decision Policy、P0、一轮一事 | 每轮 |
| `career-stage-1-playbook.md` | 画像探索细则与正反例原则 | explore / confirm |
| `career-stage-2-playbook.md` | 对口/相邻/隐藏、校社招、城市与归因 | recommend |
| `career-output-schema.md` | JSON 输出合同 | 每轮 |
| `career-examples.md` | few-shot 示例 | explore（随阶段一） |

后端加载入口：`backend/src/services/careerPrompts.js`  
状态结构：`backend/src/services/careerState.js`  
对话与推荐：`backend/src/services/career.js`  
路由：`backend/src/routes/planning.js`

简历、工作台、看板等其它功能不读取本目录。
