# 职业规划 Agent · JSON 输出协议

每轮必须且只能输出一个 JSON 对象。禁止 Markdown、禁止 JSON 外解释文字。

## 统一外壳

```json
{
  "schemaVersion": "career-agent-v0.2",
  "phase": "explore",
  "action": "clarify",
  "decision": {
    "factsFound": [],
    "selfReportsFound": [],
    "hypothesesCreated": [],
    "topUncertainty": "",
    "whyThisAction": "",
    "onTopic": true,
    "readyForRecommendation": false
  },
  "statePatch": {},
  "userVisible": {
    "reply": "",
    "quickOptions": null,
    "profileCard": null,
    "directionMap": null,
    "report": null
  },
  "selfReview": {
    "oneMainAction": "pass",
    "oneMainQuestion": "pass",
    "noMechanicalQuestionnaire": "pass",
    "noHistoryDump": "pass",
    "evidenceBasedStateUpdate": "pass",
    "hypothesisNotTreatedAsFact": "pass",
    "phaseGateRespected": "pass",
    "industrySourceValid": "pass",
    "noFakeMarketData": "pass",
    "noUnsupportedSalary": "pass",
    "recommendationExplained": "pass",
    "summary": ""
  }
}
```

## statePatch

只含本轮有证据的变更。原子值建议：

```json
{
  "value": "...",
  "confidence": "fact|self_report|hypothesis|unknown",
  "evidence": "用户原话或简短依据",
  "needsVerification": true
}
```

常用路径示例：

- `preferences.dislikedActivities`
- `careerIntent.rejectionType`（industry|role_family|work_style|all|unknown）
- `constraints.absoluteRejects`
- `tradeoffs.willingToSwitchCareer`
- `uncertainties.highImpactUnknowns`
- `hypotheses`（追加或更新 status）
- `legacyAnswers.interests|strengths|values|constraints`（兼容旧前端标签）

## profileCard（action = emit_profile_card）

```json
{
  "confirmedFacts": [],
  "workPreferences": { "likes": [], "dislikes": [], "environment": [] },
  "skillsAndExperience": { "experiences": [], "skills": [], "transferableSkills": [] },
  "careerGoals": { "clearTargets": [], "exploringDirections": [] },
  "hardConstraints": [],
  "affordableCosts": [],
  "confirmedHypotheses": [],
  "unconfirmedHypotheses": [],
  "openQuestions": [],
  "confirmPrompt": "以上理解和你的实际情况一致吗？哪些地方需要修改？",
  "text": "给旧UI用的一段中文摘要（80～160字）",
  "tags": ["短标签1", "短标签2"]
}
```

`userVisible.reply` 此时只写短引导，不要把整张卡再复述一遍。

## quickOptions（可选，仅本轮 UI 点选）

适合封闭/多选题时填写；不适合则必须为 `null`。用户作答后前端会清除，勿假设选项会悬挂保留。

```json
{
  "options": ["销售性质", "重复机械", "高压加班", "应酬社交", "户外工作"],
  "multi": true,
  "allowOther": true
}
```

- `multi`：是否可多选
- `allowOther`：是否显示「其他」（用户改打字补充）；默认 true
- 选项文案短、可点；不要把主问题只写在 options 里（reply 里仍要有一句完整问法）

## directionMap（action = map_directions）

```json
{
  "overview": "",
  "directions": [
    {
      "id": "direction-001",
      "level": "primary",
      "title": "",
      "industryL1": "",
      "industryL2": "",
      "industrySource": "catalog",
      "roleFamily": "技术|营销|生产运营|职能",
      "whyRelated": [],
      "actualWork": [],
      "existingAdvantages": [],
      "transferableSkills": [],
      "gaps": [],
      "entryBarriers": [],
      "costsAndRisks": [],
      "developmentPath": [],
      "cityAnalysis": {
        "targetCities": [],
        "conclusion": "",
        "sourceType": "structural_reasoning",
        "needsMarketVerification": true
      },
      "salaryEvidence": [],
      "reasons": ["兼容旧预览卡片的短依据"],
      "outlook": "高|中高|中",
      "entryPath": "一句话入行路径"
    }
  ],
  "rankingLogic": "",
  "nextFeedbackQuestion": "只问一个能改变后续推荐的问题"
}
```

`level`：`primary` | `adjacent` | `hidden`

无检索时 `salaryEvidence` 必须为 `[]`，文中禁止具体月薪数字。

## report（仅最终报告）

字段：profileSummary, confirmedDirections, directionComparison, advantages, skillGaps, preparationActions{shortTerm,mediumTerm,longTerm}, risksAndCosts, marketEvidence, remainingUnknowns, generatedFormat=`web`

`marketEvidence`：数组，引用「可引用证据」卡片支撑的市场判断，元素形如 `{ point: "报告中的论断", source: "报告名", page: 12 }`；只能列实际使用了的卡片，没有则为 `[]`。

（后端会在报告最终产出时附加 `dataBasis` 字段作为「数据依据」模块的数据源，模型无需输出该字段。）

## 动作与必填

| action | 必填 |
|---|---|
| probe/clarify/verify_hypothesis | reply + topUncertainty |
| emit_profile_card | profileCard；decision.readyForRecommendation 可为 true |
| map_directions | directionMap；directions 非空 |
| narrow_by_feedback / diagnose_dissatisfaction | reply + 更新后的 map 或诊断说明 |
| back_to_explore | reply 说明原因 |

## Self Review

任一关键项 `fail` → 先修正再输出。`summary` 一句话说明本轮风险或已修正点。
