import { useState } from 'react';

const DEGREES = ['专科', '本科', '硕士', '博士'];

export default function ProfileForm({ profile, suggestedTargets = [], busy, onSave, mode = 'full' }) {
  const [draft, setDraft] = useState(() => ({ ...profile }));
  const [saved, setSaved] = useState(false);
  const isTargetOnly = mode === 'target';

  function set(key, value) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  }

  async function submit(e) {
    e.preventDefault();
    const ok = await onSave(draft);
    if (ok) setSaved(true);
  }

  const input = (key, label, placeholder = '') => (
    <div className="field">
      <label>{label}</label>
      <input value={draft[key] || ''} placeholder={placeholder} onChange={(e) => set(key, e.target.value)} />
    </div>
  );

  return (
    <form className="profile-form" onSubmit={submit}>
      {isTargetOnly && (
        <>
          <h5 className="form-group-title">求职目标</h5>
          <div className="field">
            <label>目标岗位（选填，填了之后教练会围绕它追问和措辞）</label>
            <input value={draft.targetRole || ''} placeholder="例如：数据分析师" onChange={(e) => set('targetRole', e.target.value)} />
            {suggestedTargets.length > 0 && (
              <div className="choice-row target-suggest">
                <span className="helper">从职业咨询带入：</span>
                {suggestedTargets.map((t) => (
                  <button
                    key={t.title}
                    type="button"
                    className={`choice ${draft.targetRole === t.title ? 'active' : ''}`}
                    title={t.source}
                    onClick={() => set('targetRole', t.title)}
                  >
                    {t.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="field">
            <label>岗位描述 JD（选填）</label>
            <textarea
              rows={4}
              value={draft.jobDescription || ''}
              placeholder="粘贴招聘要求。教练只会据此决定多问哪些细节，不会把 JD 的要求写成你的经历。"
              onChange={(e) => set('jobDescription', e.target.value)}
            />
          </div>
        </>
      )}

      {!isTargetOnly && (
        <>
          <h5 className="form-group-title">个人信息</h5>
          <div className="form-row">
            {input('name', '姓名')}
            {input('city', '所在城市')}
          </div>
          <div className="form-row">
            {input('phone', '手机')}
            {input('email', '邮箱')}
          </div>

          <h5 className="form-group-title">教育背景</h5>
          <div className="form-row">
            {input('school', '学校')}
            {input('major', '专业')}
          </div>
          <div className="form-row">
            <div className="field">
              <label>学历</label>
              <select value={draft.degree || ''} onChange={(e) => set('degree', e.target.value)}>
                <option value="">请选择</option>
                {DEGREES.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
                {draft.degree && !DEGREES.includes(draft.degree) && <option value={draft.degree}>{draft.degree}</option>}
              </select>
            </div>
            {input('gpa', 'GPA / 排名（选填）', '3.6/4.0，专业前 15%')}
          </div>
          <div className="form-row">
            {input('eduStart', '入学时间', '2022.09')}
            {input('eduEnd', '毕业时间', '2026.06')}
          </div>
          {input('courses', '相关课程（选填）', '只写和目标岗位相关的')}
          {input('honors', '荣誉奖项（选填）')}

          <h5 className="form-group-title">技能证书</h5>
          <div className="field">
            <label>一行一条，写清熟练程度或使用场景</label>
            <textarea
              rows={4}
              value={draft.skills || ''}
              placeholder={'Python：能独立完成数据清洗和可视化\n英语：CET-6 560'}
              onChange={(e) => set('skills', e.target.value)}
            />
          </div>
        </>
      )}

      <div className="actions">
        <button className="btn" type="submit" disabled={busy}>
          {isTargetOnly ? '保存岗位设置' : '保存简历信息'}
        </button>
        {saved && <span className="helper">已保存</span>}
      </div>
    </form>
  );
}
