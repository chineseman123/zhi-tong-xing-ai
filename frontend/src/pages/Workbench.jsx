import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken } from '../api';

// 与投递统计一致，按北京时间记录自然日。
function today() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

const EMPTY_FORM = {
  company: '',
  position: '',
  city: '',
  applyDate: today(),
  link: '',
  resumeId: '',
  stageExam: false,
  stageInterview: false,
  offerWait: false,
  interviewRound: '',
  finalStatus: '',
  note: '',
};

// 面试轮次：不论几面，统计上都算一次面试邀约
const INTERVIEW_ROUNDS = ['一面', '二面', '三面', 'HR面'];

// 当前进度：五个阶段互斥，内部用叠加阶段标记推导
const STAGES = [
  ['exam', '笔试'],
  ['interview', '面试'],
  ['offer_wait', '等待录取'],
  ['offer', '已录取'],
  ['rejected', '已挂'],
];

function stageOf(form) {
  if (form.finalStatus === 'offer') return 'offer';
  if (form.finalStatus === 'rejected') return 'rejected';
  if (form.offerWait) return 'offer_wait';
  if (form.stageInterview) return 'interview';
  if (form.stageExam) return 'exam';
  return '';
}

export default function Workbench() {
  const navigate = useNavigate();
  const [apps, setApps] = useState([]);
  const [stats, setStats] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [uploadingResume, setUploadingResume] = useState(false);
  const [resumePickerOpen, setResumePickerOpen] = useState(false);
  const fileInputRef = useRef(null);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const [list, st, rs] = await Promise.all([
      api(`/api/applications?status=${statusFilter}&city=${cityFilter}&stage=${stageFilter}`),
      api('/api/applications/stats'),
      api('/api/resumes'),
    ]);
    setApps(list.applications || []);
    setStats(st);
    setResumes(rs.resumes || []);
  }, [cityFilter, stageFilter, statusFilter]);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    const timer = window.setTimeout(() => {
      refresh().catch((e) => setError(e.message));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [navigate, refresh]);

  const cityOptions = useMemo(() => stats?.cityOptions || [], [stats]);
  const ov = stats?.overview || {};

  async function saveApp(e) {
    e.preventDefault();
    try {
      if (modal === 'create') {
        await api('/api/applications', { method: 'POST', body: JSON.stringify(form) });
      } else if (modal?.type === 'edit') {
        await api(`/api/applications/${modal.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      }
      setModal(null);
      setResumePickerOpen(false);
      setForm(EMPTY_FORM);
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleResumeUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingResume(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await api('/api/resumes/upload', { method: 'POST', body: fd });
      const rs = await api('/api/resumes');
      setResumes(rs.resumes || []);
      setForm((f) => ({ ...f, resumeId: data.id || '' }));
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadingResume(false);
    }
  }

  async function removeApp(id) {
    if (!confirm('删除该投递记录？')) return;
    await api(`/api/applications/${id}`, { method: 'DELETE' });
    await refresh();
  }

  function openEdit(app) {
    setForm({
      company: app.company,
      position: app.position,
      city: app.city || '',
      applyDate: app.applyDate,
      link: app.link || '',
      resumeId: app.resumeId || '',
      stageExam: Boolean(app.stageExam),
      stageInterview: Boolean(app.stageInterview),
      offerWait: Boolean(app.offerWait),
      interviewRound: app.interviewRound || '',
      finalStatus: app.finalStatus || '',
      note: app.note || '',
    });
    setResumePickerOpen(false);
    setModal({ type: 'edit', id: app.id });
  }

  const toggleStage = (key) => setStageFilter(stageFilter === key ? 'all' : key);

  // 点选当前进度：新增与编辑完全一致；选到后面的阶段时保留已走过的邀约记录
  function setStage(key) {
    setForm((f) => {
      if (key === 'exam') return { ...f, stageExam: true, stageInterview: false, offerWait: false, interviewRound: '', finalStatus: '' };
      if (key === 'interview') return { ...f, stageExam: true, stageInterview: true, offerWait: false, interviewRound: f.interviewRound || '一面', finalStatus: '' };
      if (key === 'offer_wait') return { ...f, stageExam: true, stageInterview: true, offerWait: true, interviewRound: f.interviewRound || '一面', finalStatus: '' };
      if (key === 'offer') return { ...f, stageExam: true, stageInterview: true, offerWait: false, finalStatus: 'offer' };
      if (key === 'rejected') return { ...f, finalStatus: 'rejected' };
      return f;
    });
  }

  return (
    <main className="page page-wide">
      <div className="page-heading">
        <div>
          <div className="eyebrow">求职进度中枢</div>
          <h1>投递管理</h1>
          <p>记录每次投递使用的简历和最新进度，让下一步始终清楚。</p>
        </div>
      </div>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat"><div className="n">{ov.total ?? 0}</div><div className="l">累计投递</div></div>
        <div
          className={`stat clickable ${stageFilter === 'exam' ? 'active' : ''}`}
          onClick={() => toggleStage('exam')}
        ><div className="n">{ov.examInvites ?? 0}</div><div className="l">笔试邀约</div></div>
        <div
          className={`stat clickable ${stageFilter === 'interview' ? 'active' : ''}`}
          onClick={() => toggleStage('interview')}
        ><div className="n">{ov.interviewInvites ?? 0}</div><div className="l">面试邀约</div></div>
        <div
          className={`stat clickable ${stageFilter === 'offer' ? 'active' : ''}`}
          onClick={() => toggleStage('offer')}
        ><div className="n">{ov.offers ?? 0}</div><div className="l">已录取</div></div>
      </div>

      <section className="panel">
        <header className="panel-heading">
          <div>
            <h2 style={{ marginBottom: 4 }}>投递记录</h2>
            <p className="muted" style={{ margin: 0 }}>让维护变得顺手，而不是负担</p>
          </div>
          <button
            className="btn"
            type="button"
            onClick={() => {
              setForm({ ...EMPTY_FORM, applyDate: today() });
              setResumePickerOpen(false);
              setModal('create');
            }}
          >
            新增投递
          </button>
        </header>

        <div className="choice-row" style={{ margin: '16px 0' }}>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">全部状态</option>
            <option value="exam">笔试</option>
            <option value="interview">面试</option>
            <option value="offer_wait">等待录取</option>
            <option value="offer">已录取</option>
            <option value="rejected">已挂</option>
          </select>
          <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}>
            <option value="all">全部城市</option>
            {cityOptions.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}

        <div className="list">
          {apps.length === 0 && <div className="empty">还没有投递记录，点击右上角「新增投递」开始追踪。</div>}
          {apps.map((app) => (
            <article className="app-card" key={app.id}>
              <header>
                <div>
                  <h4>{app.company} · {app.position}</h4>
                  <div className="meta">
                    <span>{app.city || '城市未填'}</span>
                    <span>{app.applyDate}</span>
                    <span className={`status ${app.status}`}>
                      {app.statusLabel}
                      {app.status === 'interview' && app.interviewRound ? ` · ${app.interviewRound}` : ''}
                    </span>
                    {app.resumeName && <span>简历：{app.resumeName}</span>}
                    {app.link && (
                      <a href={app.link} target="_blank" rel="noreferrer">投递网址链接</a>
                    )}
                  </div>
                  {app.note && <p className="muted">{app.note}</p>}
                </div>
                <div className="actions" style={{ margin: 0 }}>
                  <button className="btn ghost" type="button" onClick={() => openEdit(app)}>编辑</button>
                  <button className="btn ghost" type="button" onClick={() => removeApp(app.id)}>删除</button>
                </div>
              </header>
            </article>
          ))}
        </div>
      </section>

      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={saveApp}>
              <h3>{modal === 'create' ? '新增投递' : '编辑投递'}</h3>
              <div className="field"><label>公司名称 *</label><input required value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} /></div>
              <div className="field"><label>岗位名称 *</label><input required value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} /></div>
              <div className="field"><label>工作城市</label><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
              <div className="field"><label>投递日期 *</label><input type="date" required value={form.applyDate} onChange={(e) => setForm({ ...form, applyDate: e.target.value })} /></div>
              <div className="field"><label>投递网址链接</label><input value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} placeholder="https://..." /></div>
              <div className="field">
                <label>关联简历（选填，可忽略）</label>
                <div className="choice-row">
                  <input ref={fileInputRef} type="file" accept=".pdf,.docx,.md,.markdown" style={{ display: 'none' }} onChange={handleResumeUpload} />
                  <button className="btn secondary" type="button" disabled={uploadingResume} onClick={() => fileInputRef.current?.click()}>
                    {uploadingResume ? '上传中…' : '⬆ 上传本地简历'}
                  </button>
                  <button className="btn secondary" type="button" onClick={() => setResumePickerOpen((v) => !v)}>
                    📚 从简历库选择
                  </button>
                </div>
                {resumePickerOpen && (
                  <div className="library-picker-list">
                    {resumes.length === 0 && <div className="muted" style={{ padding: '6px 2px' }}>简历库还是空的，可以先上传本地简历。</div>}
                    {resumes.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        className={`library-picker-item ${form.resumeId === r.id ? 'selected' : ''}`}
                        onClick={() => { setForm({ ...form, resumeId: r.id }); setResumePickerOpen(false); }}
                      >
                        <h4>{r.name}</h4>
                      </button>
                    ))}
                  </div>
                )}
                {form.resumeId && (
                  <div className="resume-linked-tip">
                    已关联：{resumes.find((r) => r.id === form.resumeId)?.name || '简历'}
                    <button type="button" className="link-btn" onClick={() => setForm({ ...form, resumeId: '' })}>取消关联</button>
                  </div>
                )}
              </div>
              <div className="field">
                <label>当前进度</label>
                <div className="choice-row">
                  {STAGES.map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`choice ${stageOf(form) === key ? 'active' : ''}`}
                      onClick={() => setStage(key)}
                    >
                      {label}
                    </button>
                  ))}
                  {stageOf(form) === 'interview' && (
                    <select
                      value={form.interviewRound || '一面'}
                      onChange={(e) => setForm({ ...form, interviewRound: e.target.value })}
                      style={{ minWidth: 120 }}
                    >
                      {INTERVIEW_ROUNDS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  )}
                </div>
              </div>
              <div className="field"><label>备注</label><textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
              <div className="actions">
                <button className="btn" type="submit">保存</button>
                <button className="btn ghost" type="button" onClick={() => setModal(null)}>取消</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
