import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken } from '../api';
import MajorSuggest from '../components/MajorSuggest';

const FIELD_LABEL = {
  interests: '投入过的事',
  strengths: '擅长与偏好',
  values: '看重的事',
  constraints: '不能接受',
};

function heardTags(session) {
  const a = session?.answers || {};
  const tags = [];
  if (session?.profile?.major) tags.push(session.profile.major);
  if (session?.profile?.city) tags.push(session.profile.city);
  if (a.interests) tags.push('有投入过的事');
  if (a.strengths) tags.push('有工作偏好');
  if (a.values) tags.push('有价值取向');
  if (a.constraintsConfirmed || (a.constraints && a.constraints.length)) tags.push('有底线');
  return tags;
}

export default function Planning() {
  const navigate = useNavigate();
  const [session, setSession] = useState(null);
  const [input, setInput] = useState('');
  const [picked, setPicked] = useState([]);
  const [gate, setGate] = useState({ education: '', major: '', city: '', stage: '在校生校招' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const logRef = useRef(null);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    (async () => {
      try {
        const latest = await api('/api/planning/sessions/latest');
        if (latest.session?.phase && latest.session.phase !== 'legacy') {
          setSession(latest.session);
          return;
        }
        const created = await api('/api/planning/sessions', { method: 'POST', body: JSON.stringify({}) });
        setSession(created.session);
      } catch (err) {
        setError(err.message);
      }
    })();
  }, [navigate]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [session?.messages, loading]);

  async function restart() {
    setError('');
    const created = await api('/api/planning/sessions', { method: 'POST', body: JSON.stringify({}) });
    setSession(created.session);
    setInput('');
    setPicked([]);
  }

  async function saveGate(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/gate`, {
        method: 'PATCH',
        body: JSON.stringify(gate),
      });
      setSession(data.session);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function sendAnswer() {
    if (!session || loading) return;
    const text = input.trim();
    if (!text && !picked.length) return;
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/message`, {
        method: 'POST',
        body: JSON.stringify({ content: text, constraints: picked }),
      });
      setSession(data.session);
      setInput('');
      setPicked([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function confirmProfile(action) {
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/confirm-profile`, {
        method: 'POST',
        body: JSON.stringify({ action, content: input.trim() }),
      });
      setSession(data.session);
      setInput('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function markPreview(previewId, feedback) {
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/preview-feedback`, {
        method: 'POST',
        body: JSON.stringify({ previewId, feedback }),
      });
      setSession(data.session);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function makeReport() {
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/report`, { method: 'POST', body: JSON.stringify({}) });
      setSession(data.session);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const tags = useMemo(() => heardTags(session), [session]);
  const missingHint = session?.missing?.[0] ? FIELD_LABEL[session.missing[0]] : null;

  if (!session) {
    return (
      <main className="consult">
        <p className="muted">{error || '正在进入咨询…'}</p>
      </main>
    );
  }

  return (
    <main className="consult">
      <div className="consult-head">
        <div>
          <h1>职业咨询</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            {session.phase === 'gate' && '先留几条基本情况，后面不会再问。'}
            {session.phase === 'ask' && (missingHint ? `想再了解一下你的${missingHint}。` : '你想到什么说什么。')}
            {session.phase === 'confirm_profile' && '请看我对你的理解准不准。'}
            {session.phase === 'preview' && '这些方向你可以挑、可以否、也可以先听我讲。'}
            {session.phase === 'report' && '下面是这一轮整理出的方向。'}
          </p>
        </div>
        <button className="btn ghost" type="button" onClick={restart}>
          换一轮
        </button>
      </div>

      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}

      {session.phase === 'gate' && (
        <form onSubmit={saveGate}>
          <div className="field">
            <label>学历</label>
            <div className="choice-row">
              {['本科', '研究生', '博士'].map((e) => (
                <button key={e} type="button" className={`choice ${gate.education === e ? 'active' : ''}`} onClick={() => setGate({ ...gate, education: e })}>
                  {e}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>专业</label>
            <MajorSuggest value={gate.major} onChange={(major) => setGate({ ...gate, major })} />
          </div>
          <div className="field">
            <label>想去的城市（可不填）</label>
            <input value={gate.city} onChange={(e) => setGate({ ...gate, city: e.target.value })} placeholder="例如上海" />
          </div>
          <div className="field">
            <label>现在处于</label>
            <div className="choice-row">
              {['在校生校招', '工作后社招'].map((s) => (
                <button key={s} type="button" className={`choice ${gate.stage === s ? 'active' : ''}`} onClick={() => setGate({ ...gate, stage: s })}>
                  {s}
                </button>
              ))}
            </div>
          </div>
          <button className="btn" disabled={loading || !gate.education || !gate.major} type="submit">
            开始聊
          </button>
        </form>
      )}

      {session.phase !== 'gate' && (
        <>
          <div className="heard">
            {tags.length === 0 ? <span className="muted heard-empty">聊着聊着，我会把听懂的标在这里。</span> : tags.map((t) => (
              <span className="tag" key={t}>{t}</span>
            ))}
          </div>

          <div className="consult-log" ref={logRef}>
            {(session.messages || []).map((m, i) => (
              <div key={i} className={`bubble ${m.role}`}>
                {m.content}
              </div>
            ))}
            {loading && <div className="bubble assistant typing">正在想下一句…</div>}
          </div>

          {session.phase === 'ask' && (
            <div className="consult-dock">
              {session.missing?.includes('constraints') && (
                <div className="choice-row" style={{ marginBottom: 10 }}>
                  {['销售性质', '重复机械', '高压加班', '应酬社交', '户外工作'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`choice ${picked.includes(c) ? 'active' : ''}`}
                      onClick={() => setPicked((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
              <textarea
                value={input}
                placeholder="直接说就行"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendAnswer();
                  }
                }}
              />
              <div className="actions">
                <button className="btn" disabled={loading} type="button" onClick={sendAnswer}>
                  发送
                </button>
              </div>
            </div>
          )}

          {session.phase === 'confirm_profile' && (
            <div className="consult-dock">
              <textarea value={input} placeholder="哪里不准，直接改" onChange={(e) => setInput(e.target.value)} />
              <div className="actions">
                <button className="btn" type="button" disabled={loading} onClick={() => confirmProfile('ok')}>
                  就是这样
                </button>
                <button className="btn secondary" type="button" disabled={loading || !input.trim()} onClick={() => confirmProfile('edit')}>
                  按上面改
                </button>
              </div>
            </div>
          )}

          {session.phase === 'preview' && (
            <div className="preview-list">
              {(session.previews || []).map((p) => (
                <article className="app-card" key={p.id}>
                  <h4>
                    {p.industryL2 || p.industry} · {p.title}
                  </h4>
                  <p className="muted" style={{ marginTop: 0 }}>
                    {(p.reasons || []).join(' ')}
                  </p>
                  {p.intro && <p>{p.intro}</p>}
                  <div className="actions">
                    <button className={`choice ${p.feedback === 'like' ? 'active' : ''}`} type="button" disabled={loading} onClick={() => markPreview(p.id, 'like')}>
                      想了解
                    </button>
                    <button className={`choice ${p.feedback === 'dislike' ? 'active' : ''}`} type="button" disabled={loading} onClick={() => markPreview(p.id, 'dislike')}>
                      不太适合我
                    </button>
                    <button className="choice" type="button" disabled={loading} onClick={() => markPreview(p.id, 'ask')}>
                      先讲讲做什么
                    </button>
                  </div>
                </article>
              ))}
              <button className="btn" type="button" disabled={loading} onClick={makeReport}>
                整理成一份方向说明
              </button>
            </div>
          )}

          {session.phase === 'report' && session.report && (
            <section>
              <p>{session.report.profileSummary?.text}</p>
              {(session.report.recommendations || []).map((j) => (
                <article className="app-card" key={j.title} style={{ marginBottom: 12 }}>
                  <h4>
                    {j.industry} · {j.title}
                  </h4>
                  <p>{j.description}</p>
                  <p className="muted">{(j.reasons || []).join(' ')}</p>
                  <p className="muted">{j.entryPath}</p>
                </article>
              ))}
              <h4>可以先做的</h4>
              <ul>
                {(session.report.actionPlan?.shortTerm || []).map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
