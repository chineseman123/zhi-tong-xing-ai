import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, getUser, getResumeFile, updateLocalUser } from '../api';
import { downloadJson, downloadText, exportFilename, printSection, resumeToText } from '../utils/export';
import ResumeDoc from '../components/resume/ResumeDoc';
import ProfileForm from '../components/resume/ProfileForm';
import ResumeInfoEditor from './ResumeInfoEditor';

const STARTERS = ['我做过一个课程小组项目', '我在社团负责过公众号', '我有一段实习经历', '我参加过一个比赛'];

function coachResume(workspace) {
  return { kind: 'coach-v1', profile: workspace?.profile || {}, cards: workspace?.cards || [] };
}

export default function ResumePage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('home'); // 'home' | 'coach' | 'library'
  const [workspace, setWorkspace] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [viewing, setViewing] = useState(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [note, setNote] = useState('');
  const [showStagePick, setShowStagePick] = useState(false);
  const [showProfileEdit, setShowProfileEdit] = useState(false); // 完整简历信息
  const [showTargetEdit, setShowTargetEdit] = useState(false);   // 只改目标岗位+JD
  const [showPreview, setShowPreview] = useState(false); // 简历预览默认收起，点按钮才分屏
  const [stage, setStage] = useState('');
  const logRef = useRef(null);
  const inputRef = useRef(null);

  async function loadResumes() {
    const data = await api('/api/resumes');
    setResumes(data.resumes || []);
  }

  /** 进入 coach：先检查用户注册时的 stage，没填就让选一次 */
  async function enterCoach() {
    // 先尝试拿到已有 workspace（如果有）
    let existingWs = null;
    try {
      existingWs = await api('/api/resumes/coach/current');
    } catch (err) {
      setError(err.message);
      return;
    }

    // 优先用 workspace 里的 stage，其次用注册时的 user.stage
    const profileStage = existingWs?.workspace?.profile?.stage || getUser()?.stage || '';
    if (!profileStage) {
      // 没填过 → 弹选择面板
      setShowStagePick(true);
      return;
    }
    // 已有 → 直接进
    setStage(profileStage);
    setMode('coach');
    setWorkspace(existingWs?.workspace || null);
  }

  async function confirmStageAndEnter() {
    if (!stage) return;
    try {
      // 更新 auth 里的 stage + workspace profile 里的 stage
      const me = await api('/api/auth/me', { method: 'PUT', body: JSON.stringify({ stage }) });
      updateLocalUser(me.user);
      let ws = await api('/api/resumes/coach/current');
      ws = await api(`/api/resumes/coach/${ws.workspace.id}/profile`, {
        method: 'PUT',
        body: JSON.stringify({ stage }),
      });
      setWorkspace(ws.workspace);
      setShowStagePick(false);
      setMode('coach');
    } catch (e) {
      setError(e.message);
    }
  }

  async function enterLibrary() {
    setMode('library');
    try { await loadResumes(); } catch (e) { setError(e.message); }
  }

  useEffect(() => {
    if (!getToken()) navigate('/login');
  }, [navigate]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [workspace?.messages?.length, sending]);

  async function run(fn) {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function send(textArg) {
    const content = (textArg ?? input).trim();
    if (!content || !workspace || sending || busy) return;
    setInput('');
    setSending(true);
    setError('');
    setWorkspace((ws) => ({ ...ws, messages: [...ws.messages, { role: 'user', content }] }));
    try {
      const data = await api(`/api/resumes/coach/${workspace.id}/message`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      setWorkspace(data.workspace);
      if (data.newCardId) {
        setHighlightId(data.newCardId);
        window.setTimeout(() => {
          document.querySelector(`[data-card-id="${data.newCardId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 300);
      }
    } catch (err) {
      setError(err.message);
      setInput(content);
      setWorkspace((ws) => ({ ...ws, messages: ws.messages.slice(0, -1) }));
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  function restart() {
    if (!confirm('重新开始会清空当前对话和经历卡片（基本信息会保留）。已保存到简历库的版本不受影响。确定吗？')) return;
    run(async () => {
      const data = await api('/api/resumes/coach', { method: 'POST', body: JSON.stringify({ keepProfile: true }) });
      setWorkspace(data.workspace);
    });
  }

  function saveProfile(profile) {
    return run(async () => {
      const data = await api(`/api/resumes/coach/${workspace.id}/profile`, {
        method: 'PUT',
        body: JSON.stringify({ targetRole: profile.targetRole, jobDescription: profile.jobDescription, updatedAt: workspace.updatedAt }),
      });
      setWorkspace(data.workspace);
    });
  }

  /** 编辑简历信息弹窗：一次保存 profile（含多段教育）+ 全部经历卡片 */
  function saveResumeInfo({ profile, cards }) {
    return run(async () => {
      const data = await api(`/api/resumes/coach/${workspace.id}/cards-all`, {
        method: 'PUT', body: JSON.stringify({ profile, cards, updatedAt: workspace.updatedAt }),
      });
      setWorkspace(data.workspace);
    });
  }

  function saveCard(cardId, patch) {
    return run(async () => {
      const data = await api(`/api/resumes/coach/${workspace.id}/cards/${cardId}`, { method: 'PUT', body: JSON.stringify(patch) });
      setWorkspace(data.workspace);
    });
  }

  function deleteCard(cardId) {
    if (!confirm('删除这张经历卡片？')) return;
    run(async () => {
      const data = await api(`/api/resumes/coach/${workspace.id}/cards/${cardId}`, { method: 'DELETE' });
      setWorkspace(data.workspace);
    });
  }

  function moveCard(index, delta) {
    const ids = workspace.cards.map((c) => c.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    run(async () => {
      const data = await api(`/api/resumes/coach/${workspace.id}/cards-order`, { method: 'PUT', body: JSON.stringify({ order: ids }) });
      setWorkspace(data.workspace);
    });
  }

  function saveToLibrary() {
    run(async () => {
      const data = await api(`/api/resumes/coach/${workspace.id}/save`, { method: 'POST', body: JSON.stringify({}) });
      setWorkspace(data.workspace);
      await loadResumes();
      setNotice(data.keepOriginal ? '已另存新版。之前投递的简历保持不变。' : '已保存到简历库，可以在投递管理里关联这份简历。');
      window.setTimeout(() => setNotice(''), 4000);
    });
  }

  function exportResume(resume, format) {
    const label = resume.profile?.targetRole || resume.targetRole || resume.profile?.name || resume.name || '简历';
    if (format === 'json') downloadJson(resume, exportFilename('职同行AI', label, 'json'));
    else downloadText(resumeToText(resume), exportFilename('职同行AI', label, 'txt'));
  }

  async function upload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    if (note) fd.append('note', note);
    await run(async () => {
      await api('/api/resumes/upload', { method: 'POST', body: fd });
      setNote('');
      await loadResumes();
    });
    e.target.value = '';
  }

  function removeResume(id) {
    if (!confirm('确认删除这份简历？')) return;
    run(async () => {
      const result = await api(`/api/resumes/${id}`, { method: 'DELETE' });
      if (result.warning) setError(result.warning);
      if (viewing?.id === id) setViewing(null);
      await loadResumes();
    });
  }

  function openResume(id) {
    run(async () => {
      const data = await api(`/api/resumes/${id}`);
      setViewing({ id, content: data.resume?.content || null });
    });
  }

  function downloadResume(resume) {
    return run(async () => {
      const url = URL.createObjectURL(await getResumeFile(resume.id));
      const link = document.createElement('a');
      link.href = url;
      link.download = exportFilename('简历', resume.name, resume.format);
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  }

  const cards = workspace?.cards || [];
  const messages = workspace?.messages || [];
  const hasUserTurn = messages.some((m) => m.role === 'user');

  const cardsGrouped = cards.reduce((acc, card) => {
    const label = card.type === 'internship' ? '实习经历' : card.type === 'work' ? '工作经历' : card.type === 'project' ? '项目经历' : '校园经历';
    if (!acc[label]) acc[label] = [];
    acc[label].push(card);
    return acc;
  }, {});

  return (
    <>
    <main className="page page-wide">
      <div className="page-heading">
        <div>
          <div className="eyebrow">让简历更匹配、更有证据</div>
          <h1>简历助手</h1>
          {mode === 'home' && <p>不管你有没有现成的简历，这里都有合适的入口。</p>}
          {mode === 'coach' && <p>和教练聊你的经历，它帮你整理成能直接用的简历要点。</p>}
          {mode === 'library' && <p>管理你上传的和生成的简历版本。</p>}
        </div>
        <div className="page-heading-actions">
          {mode !== 'home' && (
            <button type="button" className="ghost" onClick={() => setMode('home')}>← 返回选择</button>
          )}
          {mode !== 'library' && (
            <button type="button" className="ghost" onClick={enterLibrary}>
              📁 我的简历库
            </button>
          )}
          {mode === 'library' && (
            <button type="button" className="ghost" onClick={() => navigate('/resume/diagnose')}>
              🩺 去诊断
            </button>
          )}
        </div>
      </div>
      {error && <p className="notice error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      {/* ====== 选择页 ====== */}
      {mode === 'home' && (
        <div className="resume-home">
          <button type="button" className="resume-home-card" onClick={enterCoach}>
            <div className="rh-icon rh-write">✍️</div>
            <div className="rh-body">
              <div className="rh-title">我没有简历，陪我书写</div>
              <div className="rh-desc">像和教练聊天一样，一段一段讲你的经历。AI 会追问细节、帮你看见其中的能力，再整理成能直接用的简历要点。</div>
              <div className="rh-cta">开始写简历 →</div>
            </div>
          </button>

          <button type="button" className="resume-home-card" onClick={() => navigate('/resume/diagnose')}>
            <div className="rh-icon rh-check">🔍</div>
            <div className="rh-body">
              <div className="rh-title">我有简历，进行诊断</div>
              <div className="rh-desc">上传你的简历，告诉它你要投的岗位。它会按 JD 要求做证据映射，告诉你哪些地方匹配、哪些需要改，每处修改直接给你写好话术。</div>
              <div className="rh-cta">开始诊断 →</div>
            </div>
          </button>
        </div>
      )}

      {/* ====== Coach 工作台 ====== */}
      {mode === 'coach' && !workspace && !error && <div className="empty">正在打开简历工作台…</div>}

      {mode === 'coach' && workspace && (
        <div className={`grid-2 coach-grid${showPreview ? '' : ' coach-single'}`}>
          <section className="panel chat coach-chat">
            <div className="panel-heading">
              <div>
                <h2>简历教练</h2>
                <p className="muted">
                  {workspace.profile.targetRole ? (
                    <>目标岗位：<strong>{workspace.profile.targetRole}</strong></>
                  ) : (
                    <>还没设目标岗位，<button type="button" disabled={sending || busy} className="link-btn" onClick={() => setShowTargetEdit(true)}>去设置</button>后追问会更有针对性</>
                  )}
                  {cards.length > 0 && ` ｜ 已整理 ${cards.length} 段经历`}
                </p>
              </div>
              <button type="button" className="btn secondary" onClick={() => setShowPreview((v) => !v)}>
                {showPreview ? '收起预览' : '📋 预览简历'}
              </button>
            </div>

            <div className="chat-log" ref={logRef}>
              {messages.map((m, i) => (
                <div key={i} className={`bubble ${m.role}`}>
                  {m.content}
                  {m.cardId && cards.find((c) => c.id === m.cardId) && (
                    <button
                      type="button"
                      className="card-chip"
                      onClick={() => {
                        setHighlightId(m.cardId);
                        setShowPreview(true);
                        // 展开预览后再滚动到对应卡片
                        window.setTimeout(() => {
                          const el = document.querySelector(`[data-card-id="${m.cardId}"]`);
                          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 80);
                      }}
                    >
                      已生成经历卡片：{cards.find((c) => c.id === m.cardId)?.title} →
                    </button>
                  )}
                </div>
              ))}
              {sending && <div className="bubble assistant typing">教练正在想怎么问…</div>}
            </div>

            {!hasUserTurn && (
              <div className="choice-row coach-starters">
                {STARTERS.map((s) => (
                  <button key={s} type="button" className="choice" onClick={() => { setInput(`${s}，`); inputRef.current?.focus(); }}>
                    {s}
                  </button>
                ))}
              </div>
            )}

            <div className="chat-input">
              <textarea
                ref={inputRef}
                value={input}
                placeholder="想到什么说什么，不用组织语言"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <button className="btn" type="button" disabled={busy || sending || !input.trim()} onClick={() => send()}>
                发送
              </button>
            </div>
          </section>

          {/* 右侧：简历预览（点「预览简历」才显示，分屏样式） */}
          {showPreview && (
          <section className="panel coach-side">
            <div className="preview-top-bar">
              <div className="preview-top-left">
                <strong>📋 简历预览</strong>
                <span className="muted">{cards.length > 0 ? `${cards.length} 段经历 · AI 自动更新` : '和教练聊经历，简历会自动更新'}</span>
              </div>
              <div className="preview-top-right">
                <button type="button" className="ghost" disabled={busy || sending} onClick={() => setShowProfileEdit(true)}>✏️ 编辑简历信息</button>
                <button className="secondary" type="button" disabled={busy || sending} onClick={saveToLibrary}>
                  {workspace.savedResumeId ? '更新简历库' : '保存到简历库'}
                </button>
                <button className="ghost" type="button" onClick={() => printSection('resume')}>🖨 打印</button>
              </div>
            </div>

            <div className="resume-scroll-area">
              <ResumeDoc resume={coachResume(workspace)} />
            </div>
          </section>
          )}
        </div>
      )}

      {mode === 'library' && (
        <div className={viewing ? 'grid-2' : ''}>
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>简历库</h2>
                <p className="muted">为不同岗位保留版本，并在投递记录中关联实际使用的简历。</p>
              </div>
            </div>
            <div className="upload-box">
              <div className="field">
                <label>上传简历（PDF / Word / Markdown）</label>
                <input value={note} placeholder="版本备注，如：数据分析岗-0923" onChange={(e) => setNote(e.target.value)} />
                <input type="file" accept=".pdf,.docx,.md,.markdown" onChange={upload} />
              </div>
            </div>
            <div className="list">
              {resumes.length === 0 && <div className="empty">还没有简历，先上传一份，或在简历工作台里生成后保存。</div>}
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
                      {r.hasContent && (
                        <button className="btn secondary" type="button" onClick={() => openResume(r.id)}>
                          查看
                        </button>
                      )}
                      {r.filename && (
                        <button type="button" className="btn ghost" onClick={() => downloadResume(r)} disabled={busy}>
                          下载
                        </button>
                      )}
                      <button className="btn secondary" type="button" onClick={() => removeResume(r.id)}>
                        删除
                      </button>
                    </div>
                  </header>
                </div>
              ))}
            </div>
          </section>

          {viewing?.content && (
            <section className="panel">
              <div className="panel-heading">
                <h3>简历内容</h3>
                <div className="actions compact">
                  <button className="btn" type="button" onClick={() => printSection('resume')}>打印 / PDF</button>
                  <button className="btn secondary" type="button" onClick={() => exportResume(viewing.content, 'txt')}>导出 TXT</button>
                  <button className="btn ghost" type="button" onClick={() => setViewing(null)}>关闭</button>
                </div>
              </div>
              <ResumeDoc resume={viewing.content} />
            </section>
          )}
        </div>
      )}
    </main>

    {/* 身份确认弹窗：选校招/社招 */}
    {showStagePick && (
      <div className="stage-pick-overlay" onClick={() => setShowStagePick(false)}>
        <div className="stage-pick-panel" onClick={(e) => e.stopPropagation()}>
          <h2>🎯 简历教练</h2>
          <p className="muted mb-16">先告诉我你的情况，我好更有针对性地帮你。只需要选一下，不会让你填一堆表单。</p>

          <div className="stage-pick-group">
            <div className="stage-pick-label">你是？</div>
            <div className="stage-pick-cards">
              <button
                type="button"
                className={`stage-pick-card ${stage === 'campus' ? 'active' : ''}`}
                onClick={() => setStage('campus')}
              >
                <div className="sp-emoji">🎓</div>
                <div className="sp-title">应届 / 校招</div>
                <div className="sp-desc">侧重实习经历、项目/比赛、学习能力</div>
              </button>
              <button
                type="button"
                className={`stage-pick-card ${stage === 'experienced' ? 'active' : ''}`}
                onClick={() => setStage('experienced')}
              >
                <div className="sp-emoji">💼</div>
                <div className="sp-title">社招 / 已工作</div>
                <div className="sp-desc">侧重上一份工作经历、主导项目、业务结果</div>
              </button>
            </div>
          </div>

          <div className="stage-pick-actions">
            <button type="button" className="ghost" onClick={() => setShowStagePick(false)}>取消</button>
            <button
              type="button"
              className="primary"
              disabled={!stage}
              onClick={confirmStageAndEnter}
            >
              开始聊天 →
            </button>
          </div>
        </div>
      </div>
    )}

    {/* 目标岗位/JD 轻量弹窗（从聊天顶部"去设置"打开） */}
    {showTargetEdit && workspace && (
      <div className="profile-edit-overlay" onClick={() => setShowTargetEdit(false)}>
        <div className="profile-edit-panel" onClick={(e) => e.stopPropagation()}>
          <h3 style={{ margin: '0 0 8px 0' }}>设置目标岗位</h3>
          {error && <p className="notice error">{error}</p>}
          <p className="muted" style={{ margin: '0 0 16px 0', fontSize: '.85rem' }}>
            填了目标岗位和 JD，教练会围绕它追问和措辞。不填也能聊，适合海投。
          </p>
          <ProfileForm
            key={'target-' + workspace.id}
            profile={workspace.profile}
            suggestedTargets={workspace.suggestedTargets}
            busy={busy}
            mode="target"
            onSave={saveProfile}
          />
          <div className="pe-footer">
            <button type="button" className="ghost" onClick={() => setShowTargetEdit(false)}>关闭</button>
          </div>
        </div>
      </div>
    )}

    {/* 完整简历信息弹窗（从简历预览"编辑简历信息"打开） */}
    {showProfileEdit && workspace && (
      <div className="profile-edit-overlay" onClick={() => setShowProfileEdit(false)}>
        <div className="profile-edit-panel" onClick={(e) => e.stopPropagation()}>
          <h3 style={{ margin: '0 0 12px 0' }}>编辑简历信息</h3>
          {error && <p className="notice error">{error}</p>}
          <ResumeInfoEditor
            key={'full-' + workspace.id + (workspace.updatedAt || '')}
            profile={workspace.profile}
            cards={workspace.cards || []}
            busy={busy}
            onSave={saveResumeInfo}
          />
          <div className="pe-footer">
            <button type="button" className="ghost" onClick={() => setShowProfileEdit(false)}>关闭</button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
