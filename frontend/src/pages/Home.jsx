import { Link } from 'react-router-dom';
import { getUser } from '../api';
import JobBubbles from '../components/JobBubbles';

const FEATURES = [
  {
    to: '/planning',
    eyebrow: '01 · 找方向',
    title: '职业咨询',
    text: '从专业、经历和现实约束出发，把模糊想法缩小成可执行的行业与岗位方向。',
    action: '开始咨询',
  },
  {
    to: '/resume',
    eyebrow: '02 · 做表达',
    title: '简历助手',
    text: '有简历：对照岗位 JD 逐处诊断，直接给重写话术。没简历：像和教练聊天一样逐段讲经历，AI 追问细节、整理成简历。',
    action: '完善简历',
  },
  {
    to: '/workbench',
    eyebrow: '03 · 管进度',
    title: '投递管理',
    text: '集中记录岗位、笔试和面试节点，关联使用的简历版本，不再遗漏下一步。',
    action: '管理投递',
  },
  {
    to: '/dashboard',
    eyebrow: '04 · 做复盘',
    title: '数据看板',
    text: '查看投递漏斗、近七天投递节奏和城市分布，用数据帮你掌控求职全流程。',
    action: '查看数据',
  },
];

export default function Home() {
  const user = getUser();
  return (
    <main>
      <section className="page hero">
        <div className="hero-copy">
          <h1 className="hero-brand">
            职同行<span className="hero-brand-ai">AI</span>
            <span className="hero-brand-sub">— AI求职平台</span>
          </h1>
          <p className="hero-slogan">从找到方向，到拿到结果。</p>
          <p>职业咨询、简历表达、投递追踪和数据复盘，现在都在同一个工作台里。每一步都留下依据，也清楚下一步要做什么。</p>
          <div className="cta-row">
            <Link className="btn hero-cta" to={user ? '/planning' : '/login'}>
              免费开始
            </Link>
          </div>
        </div>
        <JobBubbles />
      </section>

      <section className="page product-section">
        <div className="section-heading">
          <div>
            <div className="eyebrow serif-title">一套完整流程</div>
            <h2 className="serif-title">求职过程，不再散落在不同工具里</h2>
          </div>
          <p>四个模块共享同一账号与数据：方向建议可以进入简历，简历可以关联投递，投递结果最终进入复盘。</p>
        </div>
        <div className="feature-grid">
          {FEATURES.map((feature) => (
            <Link className="feature-card" key={feature.to} to={user ? feature.to : '/login'}>
              <span className="feature-index">{feature.eyebrow}</span>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
              <span className="feature-link">{feature.action} <span aria-hidden="true">→</span></span>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
