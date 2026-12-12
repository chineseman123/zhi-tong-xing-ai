import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken } from '../api';
import MajorSuggest from '../components/MajorSuggest';
import RichText from '../components/RichText';
import { downloadJson, downloadText, exportFilename, printSection, reportToText } from '../utils/export';

const LEVEL_LABEL = {
  primary: '对口',
  adjacent: '相邻',
  hidden: '隐藏机会',
};

const SLOGAN = '把迷茫，聊成可走的下一步。';

function heardTags(session) {
  const a = session?.answers || {};
  const cs = session?.careerState;
  const tags = [];
  if (session?.profile?.major) tags.push(session.profile.major);
  if (session?.profile?.city) tags.push(session.profile.city);
  if (session?.profile?.stage) tags.push(session.profile.stage);
  if (a.interests || cs?.legacyAnswers?.interests) tags.push('有兴趣线索');
  if (a.strengths || cs?.legacyAnswers?.strengths) tags.push('有能力线索');
  if (a.values || cs?.legacyAnswers?.values) tags.push('有价值取向');
  if (a.constraintsConfirmed || (a.constraints && a.constraints.length) || cs?.constraints?.absoluteRejects?.length) {
    tags.push('有硬约束');
  }
  if (cs?.careerIntent?.clearTargets?.length) tags.push('有明确目标');
  if (cs?.readyForRecommendation) tags.push('可进入推荐');
  // 标签最多展示 4 个，多了显得杂乱
  return tags.slice(0, 4);
}

export default function Planning() {
  const navigate = useNavigate();
  const [session, setSession] = useState(null);
  const [input, setInput] = useState('');
  const [picked, setPicked] = useState([]);
  const [gate, setGate] = useState({ education: '', major: '', city: '', stage: '在校生校招' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [dialogId, setDialogId] = useState(null);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [currentId, setCurrentId] = useState(''); // 当前进行中的会话 id，历史列表只展示其余会话
  const [deleteTarget, setDeleteTarget] = useState(null); // 待删除的历史会话
  const [timeNotice, setTimeNotice] = useState('');
  const [reasoningOpen, setReasoningOpen] = useState(() => new Set());
  const toggleReasoning = (key) => {
    setReasoningOpen(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };
  const startedAtRef = useRef(0);
  const noticeMilestoneRef = useRef(0);
  const logRef = useRef(null);
  const inputRef = useRef(null);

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
          setCurrentId(latest.session.id);
          // 回访换问候：还没开聊的会话，每次打开都生成一句不一样的开场
          if (latest.session.phase === 'ask' && !(latest.session.messages || []).some((m) => m.role === 'user')) {
            api(`/api/planning/sessions/${latest.session.id}/regreet`, { method: 'POST' })
              .then((d) => {
                if (d.session) setSession((current) => current === latest.session ? d.session : current);
              })
              .catch(() => { /* 保持原问候 */ });
          }
          return;
        }
        const created = await api('/api/planning/sessions', { method: 'POST', body: JSON.stringify({}) });
        setSession(created.session);
        setCurrentId(created.session.id);
      } catch (err) {
        setError(err.message);
      }
    })();
    loadSessions();
  }, [navigate]);

  async function loadSessions() {
    try {
      const data = await api('/api/planning/sessions');
      setSessions(data.sessions || []);
    } catch {
      /* ignore */
    }
  }

  async function loadSession(id) {
    try {
      const data = await api(`/api/planning/sessions/${id}`);
      setSession(data.session);
      // 打开历史记录即切换为当前咨询，可以直接接着聊
      setCurrentId(id);
      setHistoryOpen(false);
      setTimeNotice('');
      noticeMilestoneRef.current = 0;
      // 已有聊天则从第一条用户消息开始计时
      const firstUser = (data.session.messages || []).find((m) => m.role === 'user');
      startedAtRef.current = firstUser ? Date.now() - (conv?.turn || 0) * 60000 : 0;
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [session?.messages, loading]);

  // 计时提醒：首轮聊天后开始计时，10 分钟提示可出报告，之后每 5 分钟再提醒一次
  const userTurns = (session?.messages || []).filter((m) => m.role === 'user').length;
  useEffect(() => {
    if (userTurns === 0) {
      startedAtRef.current = 0;
      noticeMilestoneRef.current = 0;
      setTimeNotice('');
      return undefined;
    }
    if (!startedAtRef.current) startedAtRef.current = Date.now();
    const timer = setInterval(() => {
      const minutes = Math.floor((Date.now() - startedAtRef.current) / 60000);
      const milestone = minutes >= 10 ? 10 + Math.floor((minutes - 10) / 5) * 5 : 0;
      if (milestone > 0 && milestone !== noticeMilestoneRef.current) {
        noticeMilestoneRef.current = milestone;
        if (milestone === 10) {
          setTimeNotice('已经聊了 10 分钟了，信息应该够了，可以整理画像、出一份方向报告了。');
        } else {
          setTimeNotice(`又聊了一会儿（已 ${minutes} 分钟），如果方向差不多清楚了，可以点「信息够了，直接出画像」生成报告。`);
        }
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [userTurns]);

  async function restart() {
    setError('');
    const created = await api('/api/planning/sessions', { method: 'POST', body: JSON.stringify({}) });
    setSession(created.session);
    setCurrentId(created.session.id);
    setInput('');
    setPicked([]);
    setTimeNotice('');
    startedAtRef.current = 0;
    noticeMilestoneRef.current = 0;
    loadSessions();
  }

  async function confirmDeleteSession() {
    if (!deleteTarget) return;
    try {
      await api(`/api/planning/sessions/${deleteTarget.id}`, { method: 'DELETE' });
      const wasViewing = session?.id === deleteTarget.id;
      setDeleteTarget(null);
      await loadSessions();
      if (wasViewing) await loadSession(currentId);
    } catch (err) {
      setError(err.message);
      setDeleteTarget(null);
    }
  }

  /** 返回保存报告：打开该条记录（只读），用户可导出报告后再删除 */
  function backToSaveReport() {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (target) loadSession(target.id);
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

  function toggleOption(c, multi) {
    setPicked((prev) => {
      if (!multi) return prev[0] === c ? [] : [c];
      return prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c];
    });
  }

  function pickOther() {
    setPicked([]);
    inputRef.current?.focus();
  }

  async function sendAnswer() {
    if (!session || loading) return;
    const text = input.trim();
    if (!text && !picked.length) return;
    const snapshotPicked = [...picked];
    // Enter / 发送后立刻清空，不要等模型返回
    setInput('');
    setPicked([]);
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/message`, {
        method: 'POST',
        body: JSON.stringify({
          content: text,
          constraints: snapshotPicked,
          pickedOptions: snapshotPicked,
        }),
      });
      setSession(data.session);
      loadSessions();
    } catch (err) {
      setError(err.message);
      // 失败时把原文还回去，方便重发
      setInput(text);
      setPicked(snapshotPicked);
    } finally {
      setLoading(false);
    }
  }

  async function wrapUp() {
    if (!session || loading) return;
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/wrap-up`, { method: 'POST', body: JSON.stringify({}) });
      setSession(data.session);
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

  /** 先讲讲：拉取（或已拉取直接展示）该方向的具体介绍 */
  async function showIntro(p) {
    if (p.intro || loading) return;
    await markPreview(p.id, 'ask');
  }

  /** 感兴趣，聊聊：标记感兴趣并打开详情对话 */
  async function openJobDialog(p) {
    setDialogId(p.id);
    setChatInput('');
    if (p.feedback !== 'like') await markPreview(p.id, 'like');
  }

  /** 不太适合我，换一个：只替换这一个方向 */
  async function replacePreview(p) {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/previews/${p.id}/replace`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setSession(data.session);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function sendJobChat(previewId) {
    const content = chatInput.trim();
    if (!content || loading || chatSending) return;
    setChatSending(true);
    setError('');
    try {
      const data = await api(`/api/planning/sessions/${session.id}/previews/${previewId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      setSession(data.session);
      setChatInput('');
    } catch (err) {
      setError(err.message);
    } finally {
      setChatSending(false);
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

  function exportReport(format) {
    if (!session?.report) return;
    const label = session.report.recommendations?.[0]?.title || '职业方向说明';
    if (format === 'json') {
      downloadJson(session.report, exportFilename('职同行AI', label, 'json'));
      return;
    }
    downloadText(reportToText(session.report), exportFilename('职同行AI', label, 'txt'));
  }

  const tags = useMemo(() => heardTags(session), [session]);
  const quick = session?.quickOptions;
  const quickList = Array.isArray(quick?.options) ? quick.options : [];
  const multi = quick?.multi !== false;
  const conv = session?.convergence;
  const hasUserTurn = (session?.messages || []).some((m) => m.role === 'user');
  const dialogPreview = (session?.previews || []).find((p) => p.id === dialogId) || null;
  const report = session?.report || null;
  const reportRefs = report?.dataBasis || [];
  // 报告生成后的继续对话：从"已生成报告"那条消息之后开始，显示在报告下方
  const reportCut = (() => {
    if (!report) return -1;
    return (session?.messages || []).findIndex(
      (m) => m.role === 'assistant' && String(m.content || '').includes('已根据你确认过的画像'),
    );
  })();
  const reportChatMessages = reportCut >= 0 ? (session?.messages || []).slice(reportCut + 1) : [];
  const profileDims = (() => {
    if (!report) return [];
    const a = session.answers || {};
    const pc = session.profileCard || {};
    const prof = session.profile || {};
    const join = (x) => (Array.isArray(x) ? x.filter(Boolean).join('、') : String(x || '').trim());
    return [
      { label: '基本背景', value: [prof.education, prof.major, prof.stage, prof.city ? `意向城市：${prof.city}` : ''].filter(Boolean).join(' · ') },
      { label: '兴趣与投入', value: a.interests || join(pc.workPreferences?.likes) },
      { label: '擅长方向', value: a.strengths || '' },
      { label: '最看重', value: a.values || '' },
      { label: '不能接受', value: join(a.constraints) || join(pc.hardConstraints) || '暂无' },
    ].filter((d) => d.value);
  })();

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
            {SLOGAN}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn ghost" type="button" disabled={loading || chatSending} onClick={() => { setHistoryOpen((v) => !v); loadSessions(); }}>
            历史咨询
          </button>
          <button className="btn ghost" type="button" disabled={loading || chatSending} onClick={restart}>
            新建对话
          </button>
        </div>
      </div>

      {historyOpen && (
        <div className="session-history">
          <div className="session-history-head">
            <strong>历史咨询</strong>
            <button className="icon-btn" type="button" onClick={() => setHistoryOpen(false)}>✕</button>
          </div>
          {sessions.filter((s) => s.id !== currentId).length === 0 ? (
            <p className="muted">还没有历史记录</p>
          ) : (
            <div className="session-list">
              {sessions.filter((s) => s.id !== currentId).map((s) => (
                <div key={s.id} className={`session-item ${s.id === session.id ? 'active' : ''}`}>
                  <button
                    type="button"
                    className="session-item-main"
                    onClick={() => loadSession(s.id)}
                  >
                    <span className="session-phase">{s.phaseLabel}</span>
                    <span className="session-preview">{s.preview}</span>
                    <span className="session-time">{new Date(s.updatedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    title="删除该咨询记录"
                    onClick={() => setDeleteTarget(s)}
                  >
                    删除
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {timeNotice && (
        <div className="notice time-notice">
          <span>⏰ {timeNotice}</span>
          <button className="btn secondary" type="button" style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.85rem' }} onClick={() => setTimeNotice('')}>知道了</button>
        </div>
      )}

      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}

      {session.phase === 'gate' && !historyOpen && (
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

      {session.phase !== 'gate' && !historyOpen && (
        <>
          <div className="heard">
            {tags.length === 0 ? <span className="muted heard-empty">聊着聊着，我会把听懂的标在这里。</span> : tags.map((t) => (
              <span className="tag" key={t}>{t}</span>
            ))}
          </div>

          <div className="consult-log" ref={reportCut >= 0 ? undefined : logRef}>
            {(reportCut >= 0 ? (session.messages || []).slice(0, reportCut + 1) : (session.messages || [])).map((m, i) => {
              const reasoningKey = `main-${i}`;
              const hasReasoning = m.role === 'assistant' && m.reasoning && m.reasoning.trim();
              const showReasoning = reasoningOpen.has(reasoningKey);
              return (
                <div key={i} className={`bubble ${m.role}`}>
                  {m.content}
                  {hasReasoning && (
                    <div className="reasoning-wrap">
                      <button type="button" className="reasoning-toggle" onClick={() => toggleReasoning(reasoningKey)}>
                        {showReasoning ? '▼ 收起思考过程' : '▶ 看看模型怎么想的'}
                      </button>
                      {showReasoning && <div className="reasoning-box">{m.reasoning}</div>}
                    </div>
                  )}
                </div>
              );
            })}
            {loading && reportCut < 0 && <div className="bubble assistant typing">顾问正在整理思路…</div>}
          </div>

          {session.phase === 'ask' && quickList.length > 0 && !historyOpen && (
            <div className="choice-row" style={{ marginBottom: 10 }}>
              {quickList.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`choice ${picked.includes(c) ? 'active' : ''}`}
                  onClick={() => toggleOption(c, multi)}
                >
                  {c}
                </button>
              ))}
              {quick?.allowOther !== false && (
                <button type="button" className="choice" onClick={pickOther}>
                  其他
                </button>
              )}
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
                    {LEVEL_LABEL[p.level] ? `【${LEVEL_LABEL[p.level]}】` : ''}
                    {p.industryL2 || p.industry} · {p.title}
                  </h4>
                  <p className="muted" style={{ marginTop: 0 }}>
                    {(p.reasons || p.whyRelated || []).join(' ')}
                  </p>
                  {p.industrySource === 'external' && <p className="muted">【表外补充行业】</p>}
                  {p.intro && (
                    <div className="preview-intro">
                      <RichText text={p.intro} />
                    </div>
                  )}
                  <div className="actions">
                    <button className="choice" type="button" disabled={loading} onClick={() => showIntro(p)}>
                      {p.intro ? '已展开介绍' : '先讲讲'}
                    </button>
                    <button className={`choice ${p.feedback === 'like' ? 'active' : ''}`} type="button" disabled={loading} onClick={() => openJobDialog(p)}>
                      感兴趣，聊聊
                    </button>
                    <button className="choice" type="button" disabled={loading} onClick={() => replacePreview(p)}>
                      不太适合我，换一个
                    </button>
                  </div>
                </article>
              ))}
              <button className="btn" type="button" disabled={loading} onClick={makeReport}>
                整理成一份方向说明
              </button>
            </div>
          )}

          {session.phase === 'report' && report && (
            <section data-print-section="report" className="report">
              <div className="report-heading">
                <div>
                  <div className="eyebrow">你的阶段性结论</div>
                  <h2>职业方向说明</h2>
                </div>
                <div className="actions compact">
                  <button className="btn" type="button" onClick={() => printSection('report')}>打印 / PDF</button>
                  <button className="btn secondary" type="button" onClick={() => exportReport('txt')}>导出 TXT</button>
                  <button className="btn ghost" type="button" onClick={() => exportReport('json')}>导出 JSON</button>
                </div>
              </div>

              <section className="report-block">
                <h3 className="report-block-title">你的画像分析</h3>
                {profileDims.map((d) => (
                  <div className="profile-dim" key={d.label}>
                    <span className="profile-dim-label">{d.label}</span>
                    <span className="profile-dim-value">{d.value}</span>
                  </div>
                ))}
                {report.profileSummary?.text && (
                  <div className="profile-summary">
                    <RichText text={report.profileSummary.text} refs={reportRefs} />
                  </div>
                )}
                {(report.profileSummary?.tags || []).length > 0 && (
                  <div>{report.profileSummary.tags.map((t) => <span className="tag" key={t}>{t}</span>)}</div>
                )}
                {report.confidenceNote && <p className="muted helper">{report.confidenceNote}</p>}
              </section>

              <section className="report-block">
                <h3 className="report-block-title">推荐方向详解</h3>
                {(report.recommendations || []).map((j) => (
                  <article className="app-card rec-card" key={j.title}>
                    <h4>
                      {j.rank ? `${j.rank}. ` : ''}{j.industry} · {j.title}
                    </h4>
                    <p className="meta">
                      {LEVEL_LABEL[j.level] && <span>{LEVEL_LABEL[j.level]}</span>}
                      {j.outlook && <span>前景：{j.outlook}</span>}
                      {j.confidence && <span>匹配把握：{j.confidence}</span>}
                    </p>
                    {(j.reasons || []).length > 0 && (
                      <div className="rec-row">
                        <span className="rec-label">适合的原因</span>
                        <div>{j.reasons.map((r, i) => <RichText key={i} text={r} refs={reportRefs} />)}</div>
                      </div>
                    )}
                    {j.description && (
                      <div className="rec-row">
                        <span className="rec-label">工作内容</span>
                        <div><RichText text={j.description} refs={reportRefs} /></div>
                      </div>
                    )}
                    {j.entryPath && (
                      <div className="rec-row">
                        <span className="rec-label">进入路径</span>
                        <div><RichText text={j.entryPath} refs={reportRefs} /></div>
                      </div>
                    )}
                    {(j.gaps || []).length > 0 && (
                      <div className="rec-row">
                        <span className="rec-label">差距与缺口</span>
                        <div>{j.gaps.map((r, i) => <RichText key={i} text={r} refs={reportRefs} />)}</div>
                      </div>
                    )}
                    {(j.costsAndRisks || []).length > 0 && (
                      <div className="rec-row">
                        <span className="rec-label">代价与风险</span>
                        <div>{j.costsAndRisks.map((r, i) => <RichText key={i} text={r} refs={reportRefs} />)}</div>
                      </div>
                    )}
                    {j.cityAnalysis && (
                      <div className="rec-row">
                        <span className="rec-label">城市分析</span>
                        <div><RichText text={typeof j.cityAnalysis === 'string' ? j.cityAnalysis : JSON.stringify(j.cityAnalysis)} refs={reportRefs} /></div>
                      </div>
                    )}
                    {j.salaryRange && (
                      <div className="rec-row">
                        <span className="rec-label">薪资参考</span>
                        <div><RichText text={j.salaryRange} refs={reportRefs} /></div>
                      </div>
                    )}
                  </article>
                ))}
              </section>

              <section className="report-block">
                <h3 className="report-block-title">可以先做的</h3>
                {[
                  ['近期（1～2 周）', report.actionPlan?.shortTerm],
                  ['中期（1～3 个月）', report.actionPlan?.midTerm],
                  ['长期（3 个月以上）', report.actionPlan?.longTerm],
                ].map(([label, items]) => (items || []).length > 0 && (
                  <div className="rec-row" key={label}>
                    <span className="rec-label">{label}</span>
                    <ul>{items.map((x) => <li key={x}><RichText text={x} refs={reportRefs} /></li>)}</ul>
                  </div>
                ))}
              </section>

              {(report.risks || []).length > 0 && (
                <section className="report-block">
                  <h3 className="report-block-title">风险提示</h3>
                  <ul>{report.risks.map((r, i) => <li key={i}><RichText text={r.text || String(r)} refs={reportRefs} /></li>)}</ul>
                </section>
              )}

              {reportRefs.length > 0 && (
                <section className="report-block">
                  <h3 className="report-block-title">参考资料</h3>
                  <ol className="ref-list">
                    {reportRefs.map((b, i) => (
                      <li key={`${b.source}-${b.page}-${i}`}>
                        [{i + 1}] 《{b.source}》{b.page != null ? ` P${b.page}` : ''}{b.title ? ` · ${b.title}` : ''}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </section>
          )}

          {session.phase === 'report' && (
            <div className="consult-log report-chat-log" ref={logRef}>
              {reportChatMessages.length === 0 && !loading && (
                <p className="muted" style={{ margin: '4px 0 10px' }}>
                  报告看完了，可以直接在下面继续聊——比如某个方向怎么落地、下一步先做什么。
                </p>
              )}
              {reportChatMessages.map((m, i) => (
                <div key={`after-${i}`} className={`bubble ${m.role}`}>
                  {m.content}
                </div>
              ))}
              {loading && <div className="bubble assistant typing">顾问正在回答…</div>}
            </div>
          )}

          {(session.phase === 'ask' || session.phase === 'report') && !historyOpen && (
            <div className="consult-dock">
              <textarea
                ref={inputRef}
                value={input}
                placeholder={session.phase === 'report'
                  ? '报告看完了，想继续深聊什么都可以说'
                  : quickList.length && session.phase === 'ask'
                    ? '点上面，或自己补充'
                    : '想到什么直接说'}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendAnswer();
                  }
                }}
              />
              <div className="actions consult-actions">
                <span className="muted consult-progress" style={{ fontSize: '0.82rem' }}>
                  {conv ? `已聊 ${conv.turn} 轮` : ''}
                </span>
                {session.phase !== 'report' && (
                  <button
                    className="btn secondary"
                    disabled={loading || !hasUserTurn}
                    type="button"
                    onClick={wrapUp}
                    title="按目前聊到的内容整理画像卡，然后进入方向推荐和报告"
                  >
                    信息够了，直接出画像
                  </button>
                )}
                <button className="btn" disabled={loading} type="button" onClick={sendAnswer}>
                  发送
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>删除咨询记录</h3>
            <p style={{ margin: '10px 0 18px' }}>删除咨询记录后对应的咨询报告也一并删除，请提前导出保存，您是否要继续删除？</p>
            <div className="actions">
              <button className="btn" type="button" style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }} onClick={confirmDeleteSession}>
                是的
              </button>
              <button className="btn secondary" type="button" onClick={backToSaveReport}>
                返回保存报告
              </button>
            </div>
          </div>
        </div>
      )}

      {dialogPreview && (
        <div className="modal-backdrop" onClick={() => setDialogId(null)}>
          <div className="modal job-modal" onClick={(e) => e.stopPropagation()}>
            <div className="panel-heading">
              <div>
                <h3>{dialogPreview.industryL2 || dialogPreview.industry} · {dialogPreview.title}</h3>
                <p className="muted">{LEVEL_LABEL[dialogPreview.level] || '推荐方向'}</p>
              </div>
              <button className="icon-btn" type="button" onClick={() => setDialogId(null)}>✕</button>
            </div>

            {!dialogPreview.intro && (
              <button className="btn secondary" type="button" disabled={loading || chatSending} onClick={() => showIntro(dialogPreview)}>
                先让顾问讲讲这个方向
              </button>
            )}
            {dialogPreview.intro && (
              <div className="preview-intro">
                <RichText text={dialogPreview.intro} />
              </div>
            )}

            <div className="job-chat">
              {(dialogPreview.chat || []).map((m, i) => (
                <div key={i} className={`bubble ${m.role}`}>
                  <RichText text={m.content} />
                </div>
              ))}
              {chatSending && <div className="bubble assistant typing">顾问正在回答…</div>}
            </div>

            <div className="chat-input" style={{ marginTop: 12 }}>
              <textarea
                value={chatInput}
                placeholder="关于这个方向，想问什么直接问"
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendJobChat(dialogPreview.id);
                  }
                }}
              />
              <button className="btn" type="button" disabled={loading || chatSending || !chatInput.trim()} onClick={() => sendJobChat(dialogPreview.id)}>
                发送
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
