import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken } from '../api';

const EMPTY_FORM = {
  company: '',
  position: '',
  city: '',
  applyDate: new Date().toISOString().slice(0, 10),
  link: '',
  resumeId: '',
  status: 'pending',
  note: '',
};

export default function Workbench() {
  const navigate = useNavigate();
  const [apps, setApps] = useState([]);
  const [stats, setStats] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [subForm, setSubForm] = useState({});
  const [error, setError] = useState('');

  async function refresh() {
    const [list, st, rs] = await Promise.all([
      api(`/api/applications?status=${statusFilter}&city=${cityFilter}`),
      api('/api/applications/stats'),
      api('/api/resumes'),
    ]);
    setApps(list.applications || []);
    setStats(st);
    setResumes(rs.resumes || []);
  }

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    refresh().catch((e) => setError(e.message));
  }, [navigate, statusFilter, cityFilter]);

  const cityOptions = useMemo(() => stats?.cityOptions || [], [stats]);

  async function saveApp(e) {
    e.preventDefault();
    try {
      if (modal === 'create') {
        await api('/api/applications', { method: 'POST', body: JSON.stringify(form) });
      } else if (modal?.type === 'edit') {
        await api(`/api/applications/${modal.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      }
      setModal(null);
      setForm(EMPTY_FORM);
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addExam(appId) {
    await api(`/api/applications/${appId}/exams`, {
      method: 'POST',
      body: JSON.stringify(subForm),
    });
    setModal(null);
    setSubForm({});
    await refresh();
  }

  async function addInterview(appId) {
    await api(`/api/applications/${appId}/interviews`, {
      method: 'POST',
      body: JSON.stringify(subForm),
    });
    setModal(null);
    setSubForm({});
    await refresh();
  }

  async function removeApp(id) {
    if (!confirm('删除该投递及关联笔试/面试？')) return;
    await api(`/api/applications/${id}`, { method: 'DELETE' });
    await refresh();
  }

  return (
    <main className="page page-wide">
      <div className="grid-4" style={{ marginBottom: 18 }}>
        <div className="stat"><div className="n">{stats?.overview?.total ?? 0}</div><div className="l">累计投递</div></div>
        <div className="stat"><div className="n">{stats?.overview?.inProgress ?? 0}</div><div className="l">进行中</div></div>
        <div className="stat"><div className="n">{stats?.overview?.offers ?? 0}</div><div className="l">已录取</div></div>
        <div className="stat"><div className="n">{stats?.overview?.conversion ?? 0}%</div><div className="l">转化率</div></div>
      </div>

      <section className="panel">
        <header style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <h2 style={{ marginBottom: 4 }}>投递记录</h2>
            <p className="muted" style={{ margin: 0 }}>让维护变得顺手，而不是负担</p>
          </div>
          <button
            className="btn"
            type="button"
            onClick={() => {
              setForm({ ...EMPTY_FORM, applyDate: new Date().toISOString().slice(0, 10) });
              setModal('create');
            }}
          >
            新增投递
          </button>
        </header>

        <div className="choice-row" style={{ margin: '16px 0' }}>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">全部状态</option>
            <option value="pending">已投递</option>
            <option value="exam">笔试</option>
            <option value="interview">面试</option>
            <option value="offer">已录取</option>
            <option value="rejected">已挂</option>
            <option value="abandoned">已放弃</option>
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
                    <span className={`status ${app.status}`}>{app.statusLabel}</span>
                    {app.resumeName && <span>简历：{app.resumeName}</span>}
                    {app.link && (
                      <a href={app.link} target="_blank" rel="noreferrer">投递链接</a>
                    )}
                  </div>
                  {app.note && <p className="muted">{app.note}</p>}
                </div>
                <button className="btn ghost" type="button" onClick={() => setExpanded(expanded === app.id ? null : app.id)}>
                  {expanded === app.id ? '收起' : '展开'}
                </button>
              </header>

              {expanded === app.id && (
                <>
                  <div className="timeline">
                    {app.exams.map((e) => (
                      <div className="timeline-item" key={e.id}>笔试 · {new Date(e.examTime).toLocaleString()} · {e.result} {e.note && `· ${e.note}`}</div>
                    ))}
                    {app.interviews.map((i) => (
                      <div className="timeline-item" key={i.id}>面试 · {i.round} · {new Date(i.interviewTime).toLocaleString()} · {i.result} {i.note && `· ${i.note}`}</div>
                    ))}
                    {app.exams.length === 0 && app.interviews.length === 0 && <div className="muted">暂无笔试/面试子记录</div>}
                  </div>
                  <div className="actions">
                    <button className="btn secondary" type="button" onClick={() => { setSubForm({ examTime: new Date().toISOString().slice(0, 16), result: 'pending', note: '' }); setModal({ type: 'exam', id: app.id }); }}>添加笔试</button>
                    <button className="btn secondary" type="button" onClick={() => { setSubForm({ interviewTime: new Date().toISOString().slice(0, 16), round: '一面', result: 'pending', note: '' }); setModal({ type: 'interview', id: app.id }); }}>添加面试</button>
                    <button className="btn ghost" type="button" onClick={() => { setForm({ company: app.company, position: app.position, city: app.city || '', applyDate: app.applyDate, link: app.link || '', resumeId: app.resumeId || '', status: app.status, note: app.note || '' }); setModal({ type: 'edit', id: app.id }); }}>编辑</button>
                    <button className="btn ghost" type="button" onClick={() => removeApp(app.id)}>删除</button>
                  </div>
                </>
              )}
            </article>
          ))}
        </div>
      </section>

      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            {(modal === 'create' || modal?.type === 'edit') && (
              <form onSubmit={saveApp}>
                <h3>{modal === 'create' ? '新增投递' : '编辑投递'}</h3>
                <div className="field"><label>公司名称 *</label><input required value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} /></div>
                <div className="field"><label>岗位名称 *</label><input required value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} /></div>
                <div className="field"><label>工作城市</label><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
                <div className="field"><label>投递日期 *</label><input type="date" required value={form.applyDate} onChange={(e) => setForm({ ...form, applyDate: e.target.value })} /></div>
                <div className="field"><label>投递链接</label><input value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} /></div>
                <div className="field">
                  <label>关联简历</label>
                  <select value={form.resumeId} onChange={(e) => setForm({ ...form, resumeId: e.target.value })}>
                    <option value="">不关联</option>
                    {resumes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>当前状态</label>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="pending">已投递</option>
                    <option value="exam">笔试</option>
                    <option value="interview">面试</option>
                    <option value="offer">已录取</option>
                    <option value="rejected">已挂</option>
                    <option value="abandoned">已放弃</option>
                  </select>
                </div>
                <div className="field"><label>备注</label><textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
                <div className="actions">
                  <button className="btn" type="submit">保存</button>
                  <button className="btn ghost" type="button" onClick={() => setModal(null)}>取消</button>
                </div>
              </form>
            )}

            {modal?.type === 'exam' && (
              <form onSubmit={(e) => { e.preventDefault(); addExam(modal.id); }}>
                <h3>添加笔试</h3>
                <div className="field"><label>笔试时间</label><input type="datetime-local" value={subForm.examTime || ''} onChange={(e) => setSubForm({ ...subForm, examTime: e.target.value })} /></div>
                <div className="field">
                  <label>结果</label>
                  <select value={subForm.result || 'pending'} onChange={(e) => setSubForm({ ...subForm, result: e.target.value })}>
                    <option value="pending">待定</option>
                    <option value="pass">通过</option>
                    <option value="fail">未通过</option>
                  </select>
                </div>
                <div className="field"><label>备注</label><textarea rows={3} value={subForm.note || ''} onChange={(e) => setSubForm({ ...subForm, note: e.target.value })} /></div>
                <div className="actions">
                  <button className="btn" type="submit">保存</button>
                  <button className="btn ghost" type="button" onClick={() => setModal(null)}>取消</button>
                </div>
              </form>
            )}

            {modal?.type === 'interview' && (
              <form onSubmit={(e) => { e.preventDefault(); addInterview(modal.id); }}>
                <h3>添加面试</h3>
                <div className="field"><label>面试时间</label><input type="datetime-local" value={subForm.interviewTime || ''} onChange={(e) => setSubForm({ ...subForm, interviewTime: e.target.value })} /></div>
                <div className="field">
                  <label>轮次</label>
                  <select value={subForm.round || '一面'} onChange={(e) => setSubForm({ ...subForm, round: e.target.value })}>
                    {['一面', '二面', '三面', '四面', '终面', 'HR面'].map((r) => <option key={r}>{r}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>结果</label>
                  <select value={subForm.result || 'pending'} onChange={(e) => setSubForm({ ...subForm, result: e.target.value })}>
                    <option value="pending">待定</option>
                    <option value="pass">通过</option>
                    <option value="fail">未通过</option>
                  </select>
                </div>
                <div className="field"><label>备注</label><textarea rows={3} value={subForm.note || ''} onChange={(e) => setSubForm({ ...subForm, note: e.target.value })} /></div>
                <div className="actions">
                  <button className="btn" type="submit">保存</button>
                  <button className="btn ghost" type="button" onClick={() => setModal(null)}>取消</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
