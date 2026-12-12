import { useState } from 'react';

const DEGREES = ['专科', '本科', '硕士', '博士'];

/** 校招/社招对应的经历分区配置 */
const STAGE_SECTIONS = {
  campus: [
    { type: 'internship', label: '实习经历', hint: '公司 · 岗位 · 做了什么 · 结果' },
    { type: 'project', label: '项目经历', hint: '项目名 · 你的角色 · 难点与结果' },
    { type: 'campus', label: '校园经历', hint: '社团 / 班委 / 志愿 / 比赛' },
  ],
  experienced: [
    { type: 'work', label: '工作经历', hint: '公司 · 职位 · 主导的事 · 量化结果' },
    { type: 'project', label: '项目经历', hint: '项目名 · 你的角色 · 业务结果' },
  ],
};

function emptyEducation() {
  return { school: '', major: '', degree: '', start: '', end: '', gpa: '', courses: '', honors: '' };
}

function emptyCard(type) {
  return { id: `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type, title: '', organization: '', role: '', time: '', contentText: '' };
}

export default function ResumeInfoEditor({ profile, cards = [], busy, onSave }) {
  const [draft, setDraft] = useState(() => {
    const d = { ...profile };
    // 教育列表：已有就用，没有就从旧的单段字段迁移
    if (!Array.isArray(d.educations) || d.educations.length === 0) {
      d.educations = d.school || d.major || d.degree
        ? [{ ...emptyEducation(), school: d.school || '', major: d.major || '', degree: d.degree || '', start: d.eduStart || '', end: d.eduEnd || '', gpa: d.gpa || '', courses: d.courses || '', honors: d.honors || '' }]
        : [];
    }
    if (!d.stage) d.stage = 'campus';
    return d;
  });
  const [draftCards, setDraftCards] = useState(() =>
    cards.map((c) => ({ ...c, contentText: (c.content || []).join('\n') })),
  );
  const [saved, setSaved] = useState(false);

  const isCampus = draft.stage !== 'experienced';
  const sections = STAGE_SECTIONS[isCampus ? 'campus' : 'experienced'];

  function set(key, value) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  }

  function setEdu(idx, key, value) {
    setDraft((prev) => {
      const educations = prev.educations.map((e, i) => (i === idx ? { ...e, [key]: value } : e));
      return { ...prev, educations };
    });
    setSaved(false);
  }

  function addEdu() {
    setDraft((prev) => ({ ...prev, educations: [...(prev.educations || []), emptyEducation()] }));
    setSaved(false);
  }

  function removeEdu(idx) {
    setDraft((prev) => ({ ...prev, educations: prev.educations.filter((_, i) => i !== idx) }));
    setSaved(false);
  }

  function setCard(id, key, value) {
    setDraftCards((prev) => prev.map((c) => (c.id === id ? { ...c, [key]: value } : c)));
    setSaved(false);
  }

  function addCard(type) {
    setDraftCards((prev) => [...prev, emptyCard(type)]);
    setSaved(false);
  }

  function removeCard(id) {
    if (!confirm('删除这条经历？')) return;
    setDraftCards((prev) => prev.filter((c) => c.id !== id));
    setSaved(false);
  }

  async function submit(e) {
    e.preventDefault();
    // 第一段教育同步回旧的单段字段，保证 AI 教练上下文和旧逻辑兼容
    const first = draft.educations[0] || emptyEducation();
    const profilePayload = {
      ...draft,
      school: first.school,
      major: first.major,
      degree: first.degree,
      eduStart: first.start,
      eduEnd: first.end,
      gpa: first.gpa,
      courses: first.courses,
      honors: first.honors,
    };
    const cardsPayload = draftCards.map((c) => ({
      id: String(c.id).startsWith('new-') ? undefined : c.id,
      type: c.type,
      title: c.title,
      organization: c.organization,
      role: c.role,
      time: c.time,
      content: String(c.contentText || '').split('\n'),
    }));
    const ok = await onSave({ profile: profilePayload, cards: cardsPayload });
    if (ok) setSaved(true);
  }

  const field = (label, value, onChange, placeholder = '') => (
    <label className="rie-field">
      <span>{label}</span>
      <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

  return (
    <form className="rie" onSubmit={submit}>
      <div className="rie-stage">
        <span>简历模板（对应你的身份，影响简历板块顺序）</span>
        <div className="rie-stage-toggle">
          <button type="button" className={isCampus ? 'active' : ''} onClick={() => set('stage', 'campus')}>🎓 应届 / 校招</button>
          <button type="button" className={!isCampus ? 'active' : ''} onClick={() => set('stage', 'experienced')}>💼 社招 / 已工作</button>
        </div>
      </div>

      <h5 className="form-group-title">个人信息</h5>
      <div className="rie-grid">
        {field('姓名', draft.name || '', (v) => set('name', v))}
        {field('手机', draft.phone || '', (v) => set('phone', v))}
        {field('邮箱', draft.email || '', (v) => set('email', v))}
        {field('所在城市', draft.city || '', (v) => set('city', v))}
      </div>

      <h5 className="form-group-title">
        教育背景
        <button type="button" className="rie-add" onClick={addEdu}>＋ 添加一段</button>
      </h5>
      {(draft.educations || []).length === 0 && (
        <p className="helper">还没有教育经历，点上面「添加一段」。本/硕/博多段学历可以分别添加。</p>
      )}
      {(draft.educations || []).map((edu, i) => (
        <div className="rie-entry" key={i}>
          <div className="rie-entry-head">
            <strong>教育 {i + 1}{edu.degree ? ` · ${edu.degree}` : ''}</strong>
            <button type="button" className="rie-del" onClick={() => removeEdu(i)}>删除</button>
          </div>
          <div className="rie-grid">
            {field('学校', edu.school, (v) => setEdu(i, 'school', v), '例如：长江大学')}
            {field('专业', edu.major, (v) => setEdu(i, 'major', v), '例如：计算机科学')}
            <label className="rie-field">
              <span>学历</span>
              <select value={edu.degree || ''} onChange={(e) => setEdu(i, 'degree', e.target.value)}>
                <option value="">请选择</option>
                {DEGREES.map((dg) => <option key={dg} value={dg}>{dg}</option>)}
              </select>
            </label>
            {field('入学时间', edu.start, (v) => setEdu(i, 'start', v), '2022.09')}
            {field('毕业时间', edu.end, (v) => setEdu(i, 'end', v), '2026.06')}
            {field('GPA / 排名', edu.gpa, (v) => setEdu(i, 'gpa', v), '选填')}
          </div>
          {field('相关课程', edu.courses, (v) => setEdu(i, 'courses', v), '选填，只写和目标岗位相关的')}
          {field('荣誉奖项', edu.honors, (v) => setEdu(i, 'honors', v), '选填，奖学金 / 竞赛获奖')}
        </div>
      ))}

      {sections.map((sec) => {
        const secCards = draftCards.filter((c) => c.type === sec.type);
        return (
          <div key={sec.type}>
            <h5 className="form-group-title">
              {sec.label}
              <button type="button" className="rie-add" onClick={() => addCard(sec.type)}>＋ 添加一条</button>
            </h5>
            {secCards.length === 0 && <p className="helper">暂无{sec.label}。聊天里聊过的会自动出现在简历里，这里也可以手动添加或修改。</p>}
            {secCards.map((c) => (
              <div className="rie-entry" key={c.id}>
                <div className="rie-entry-head">
                  <strong>{c.title || '未命名'}</strong>
                  <button type="button" className="rie-del" onClick={() => removeCard(c.id)}>删除</button>
                </div>
                <div className="rie-grid">
                  {field('名称', c.title, (v) => setCard(c.id, 'title', v), sec.type === 'work' || sec.type === 'internship' ? '公司名' : '项目名')}
                  {field('组织 / 角色', c.organization, (v) => setCard(c.id, 'organization', v), sec.type === 'work' || sec.type === 'internship' ? '部门 / 团队' : '课程 / 比赛主办方')}
                  {field('你的身份', c.role, (v) => setCard(c.id, 'role', v), '例如：负责人 / 后端开发')}
                  {field('时间', c.time, (v) => setCard(c.id, 'time', v), '2024.06 - 2024.09')}
                </div>
                <label className="rie-field">
                  <span>内容（一行一条，写清做了什么 + 结果。提示：{sec.hint}）</span>
                  <textarea
                    rows={3}
                    value={c.contentText || ''}
                    placeholder={'负责订单系统需求收集和产品迭代\n推动配置流程改版，步骤从 9 步减到 5 步'}
                    onChange={(e) => setCard(c.id, 'contentText', e.target.value)}
                  />
                </label>
              </div>
            ))}
          </div>
        );
      })}

      <h5 className="form-group-title">技能证书</h5>
      <label className="rie-field">
        <span>一行一条，写清熟练程度或使用场景</span>
        <textarea
          rows={4}
          value={draft.skills || ''}
          placeholder={'Python：能独立完成数据清洗和可视化\n英语：CET-6 560'}
          onChange={(e) => set('skills', e.target.value)}
        />
      </label>

      <div className="actions">
        <button className="btn" type="submit" disabled={busy}>保存简历信息</button>
        {saved && <span className="helper">已保存，左侧简历已更新</span>}
      </div>
    </form>
  );
}
