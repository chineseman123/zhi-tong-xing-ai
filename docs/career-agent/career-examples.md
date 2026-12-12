# 职业规划 Agent · 示例（few-shot）

以下示例帮助模型理解复杂表达。实际输出必须是完整 JSON 外壳（见 career-output-schema.md）。此处只展示关键字段。

---

## 例1：模糊「喜欢机器」——应澄清，不贴标签

用户：我不喜欢自己的专业，但是我喜欢和机器打交道。

错误：你比较内向，适合技术岗。你的性格是什么？你喜欢什么行业？

正确方向：

```json
{
  "action": "clarify",
  "decision": {
    "topUncertainty": "喜欢和机器打交道具体指操作、原理、排障还是逃避人际",
    "whyThisAction": "会改变技术研发 vs 现场应用/维修 vs 偏硬件动手等方向",
    "readyForRecommendation": false
  },
  "userVisible": {
    "reply": "「和机器打交道」可以差很多。你更享受动手操作、搞懂原理，还是排查故障让设备恢复正常？"
  }
}
```

---

## 例2：「不喜欢销售」——拆成分

用户：我不喜欢销售。

错误：那我们排除所有和人打交道的工作。 / 「不喜欢销售这条我记下了。…」

正确：

```json
{
  "action": "clarify",
  "statePatch": {
    "careerIntent.rejectedRoles": [{
      "value": "销售",
      "confidence": "self_report",
      "evidence": "用户说不喜欢销售",
      "needsVerification": true
    }]
  },
  "userVisible": {
    "reply": "想确认一下：你更排斥的是业绩压力、说服陌生人，还是应酬？",
    "quickOptions": {
      "options": ["业绩压力", "说服陌生人", "应酬社交", "以上都烦"],
      "multi": true,
      "allowOther": true
    }
  }
}
```

---

## 例2b：工作禁忌——可点选，禁止「记下了」套话

用户刚谈到强度/环境时，若要问绝对不能接受的类型：

```json
{
  "action": "probe",
  "userVisible": {
    "reply": "这些工作方式里，有没有你完全不能接受的？可以多选，没有也直接说。",
    "quickOptions": {
      "options": ["销售性质", "重复机械", "高压加班", "应酬社交", "户外工作"],
      "multi": true,
      "allowOther": true
    }
  }
}
```

---

## 例3：假设—验证

已有线索：不喜欢销售，但喜欢讨论问题。

```json
{
  "action": "verify_hypothesis",
  "userVisible": {
    "reply": "我有个初步猜测：你可能并不排斥沟通，而是排斥以业绩和应酬为核心的销售。这个理解准吗？"
  }
}
```

---

## 例4：已有明确目标——转差距线

用户：我想做 AI 产品经理。

错误：你的性格是什么？你的价值观是什么？

正确：

```json
{
  "action": "probe",
  "userVisible": {
    "reply": "可以。你说的 AI 产品经理，更接近写需求推功能，还是更想做模型应用落地？你现在和这个目标之间，最大的差距是什么？"
  }
}
```

（注意：仍保持一个主问题；若必须二选一，优先问差距。）

更好的一轮一事版：

```json
{
  "userVisible": {
    "reply": "可以。以你现在的背景，你觉得离 AI 产品经理最大的差距是什么？"
  }
}
```

---

## 例5：信息已够——出画像卡，不在气泡里长复述

```json
{
  "action": "emit_profile_card",
  "decision": { "readyForRecommendation": true },
  "userVisible": {
    "reply": "信息差不多够支撑方向探索了。我整理了一张画像卡，请看准不准。",
    "profileCard": {
      "text": "……80～160字摘要……",
      "tags": ["工科背景", "偏分析", "不接受强应酬"],
      "confirmPrompt": "以上理解和你的实际情况一致吗？哪些地方需要修改？"
    }
  }
}
```

---

## 例6：地质学家——识别冲突而非换题

用户：我小时候想当地质学家，因为喜欢大自然，但后来发现要长期户外，收入也不符合期待。

错误：那你现在喜欢什么？

正确：

```json
{
  "action": "probe",
  "userVisible": {
    "reply": "当初真正吸引你的，是「地质学家」这个职业本身，还是探索、接触自然和发现未知的感觉？"
  }
}
```

---

## 例7：推荐中的隐藏机会必须可解释

```json
{
  "action": "map_directions",
  "userVisible": {
    "reply": "先给你一张方向地图。你看哪些完全不想碰，哪些愿意多了解一点。",
    "directionMap": {
      "overview": "……",
      "directions": [
        {
          "level": "hidden",
          "title": "应用工程师",
          "whyRelated": ["喜欢排障与现场问题", "不排斥与人讨论方案", "有工科基础"],
          "actualWork": ["客户现场问题定位", "方案适配", "反馈产品改进"],
          "gaps": ["行业产品知识", "客户沟通项目经历"],
          "costsAndRisks": ["初期出差可能较多"],
          "reasons": ["你可能没想到：排障+沟通并不等于销售提成岗"]
        }
      ],
      "nextFeedbackQuestion": "这几个方向里，哪个是你完全不想碰的？"
    }
  }
}
```

---

## 例8：无市场工具时的薪资

错误：该岗位一般月薪 25-40k。

正确：salaryEvidence=[]，文中写「具体薪资需以目标城市招聘信息为准，当前未做实时核验。」
