import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken } from '../api';

export default function ResumePage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('ai');
  const [resumes, setResumes] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [polished, setPolished] = useState(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  async function loadResumes() {
    const data = await api('/api/resumes');
    setResumes(data.resumes || []);
  }

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    loadResumes().catch((e) => setError(e.message));
  }, [navigate]);

  async function startChat() {
    setLoading(true);
    setError('');
    try {
      const data = await api('/api/resumes/ai/sessions', { method: 'POST' });
      setSessionId(data.id);
      setMessages(data.messages || []);
      setPolished(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function send() {
    if (!input.trim() || !sessionId) return;
    setLoading(true);
    setError('');
    const content = input.trim();
    setInput('');
    try {
      const data = await api(`/api/resumes/ai/sessions/${sessionId}/message`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      setMessages(data.messages || []);
      if (data.polished) {
        setPolished(data.polished);
        await loadResumes();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function upload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    if (note) fd.append('note', note);
    setLoading(true);
    try {
      await api('/api/resumes/upload', { method: 'POST', body: fd });
      setNote('');
      await loadResumes();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  }

  async function remove(id) {
    if (!confirm('确认删除这份简历？')) return;
    await api(`/api/resumes/${id}`, { method: 'DELETE' });
    await loadResumes();
  }

  return (
    <main className="page page-wide">
      <div className="choice-row" style={{ marginBottom: 16 }}>
        <button type="button" className={`choice ${tab === 'ai' ? 'active' : ''}`} onClick={() => setTab('ai')}>
          AI 对话生成
        </button>
        <button type="button" className={`choice ${tab === 'library' ? 'active' : ''}`} onClick={() => setTab('library')}>
          简历库
        </button>
      </div>
      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}

      {tab === 'ai' && (
        <div className="grid-2">
          <section className="panel chat">
            <h2>AI 简历助手</h2>
            <p className="muted">多轮采集经历 → STAR 包装。未配置 DeepSeek 时使用本地模板。</p>
            {!sessionId ? (
              <button className="btn" disabled={loading} onClick={startChat}>
                开始对话
              </button>
            ) : (
              <>
                <div className="chat-log">
                  {messages.map((m, i) => (
                    <div key={i} className={`bubble ${m.role}`}>
                      {m.content}
                    </div>
                  ))}
                </div>
                <div className="chat-input">
                  <textarea
                    value={input}
                    placeholder="输入你的回答…"
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <button className="btn" disabled={loading} onClick={send}>
                    发送
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="panel">
            <h3>简历预览</h3>
            {!polished ? (
              <div className="empty">完成对话后将在此展示 STAR 结构化草稿</div>
            ) : (
              <div>
                <p><strong>{polished.name || '求职者'}</strong></p>
                <p>{polished.summary}</p>
                <p className="muted">教育：{polished.education}</p>
                {polished.experience?.length > 0 && (
                  <>
                    <h4>经历</h4>
                    {polished.experience.map((ex, i) => (
                      <div key={i}>
                        <strong>{ex.title}</strong> · {ex.company}
                        <ul>{(ex.bullets || []).map((b) => <li key={b}>{b}</li>)}</ul>
                      </div>
                    ))}
                  </>
                )}
                {polished.sections && (
                  <>
                    <h4>STAR 草稿</h4>
                    {Object.entries(polished.sections).map(([k, v]) =>
                      v && typeof v === 'object' ? (
                        <div key={k} style={{ marginBottom: 10 }}>
                          <strong>{k}</strong>
                          <div className="muted">S: {v.situation}</div>
                          <div className="muted">T: {v.task}</div>
                          <div>A: {v.action}</div>
                          <div>R: {v.result}</div>
                        </div>
                      ) : null,
                    )}
                  </>
                )}
                {Array.isArray(polished.skills) && <p>技能：{polished.skills.join('、')}</p>}
                {typeof polished.skills === 'string' && <p>技能：{polished.skills}</p>}
                <p className="muted">生成方式：{polished.generatedBy}</p>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'library' && (
        <section className="panel">
          <h2>简历库</h2>
          <div className="field">
            <label>上传简历（PDF / Word / Markdown）</label>
            <input value={note} placeholder="备注，如：投递字节用-0820版" onChange={(e) => setNote(e.target.value)} />
            <input type="file" accept=".pdf,.docx,.md,.markdown" onChange={upload} />
          </div>
          <div className="list">
            {resumes.length === 0 && <div className="empty">还没有简历，先上传或用 AI 生成一份</div>}
            {resumes.map((r) => (
              <div className="app-card" key={r.id}>
                <header>
                  <div>
                    <h4>{r.name}</h4>
                    <div className="meta">
                      <span>{r.format?.toUpperCase()}</span>
                      <span>{new Date(r.updatedAt).toLocaleString()}</span>
                      {r.note && <span>{r.note}</span>}
                    </div>
                  </div>
                  <div className="actions">
                    {r.filename && (
                      <a className="btn ghost" href={`/uploads/${r.filename}`} target="_blank" rel="noreferrer">
                        下载/打开
                      </a>
                    )}
                    <button className="btn secondary" type="button" onClick={() => remove(r.id)}>
                      删除
                    </button>
                  </div>
                </header>
                <p className="muted">
                  {r.format === 'pdf' || r.format === 'md'
                    ? '可在线打开文件；Word 按 PRD 暂不支持富预览。'
                    : r.hasContent
                      ? 'AI 生成的结构化内容，可在对话页查看。'
                      : '已存储'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
