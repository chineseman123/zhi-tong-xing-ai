import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken } from '../api';

/** 把 **xxx** 渲染成加粗，纯文本安全 */
function renderInline(text = '') {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    const m = part.match(/^\*\*([^*]+)\*\*$/);
    if (m) return <strong key={i} className="rewrite-add">{m[1]}</strong>;
    return <span key={i}>{part}</span>;
  });
}

function scoreColor(score) {
  if (score >= 80) return '#16a34a';
  if (score >= 60) return '#ca8a04';
  if (score >= 40) return '#ea580c';
  return '#dc2626';
}

const STATUS_STYLE = {
  已覆盖: { bg: '#dcfce7', color: '#166534' },
  弱覆盖: { bg: '#fef9c3', color: '#854d0e' },
  未覆盖: { bg: '#fee2e2', color: '#991b1b' },
  不建议硬凑: { bg: '#e5e7eb', color: '#374151' },
};

/** 把 coach 工作台生成的结构化简历序列化成纯文本，用于诊断 */
function structuredResumeToText(content) {
  if (!content) return '';
  const parts = [];
  const p = content.profile || {};
  if (p.name) parts.push(`姓名：${p.name}`);
  if (p.targetRole) parts.push(`目标岗位：${p.targetRole}`);
  if (p.school) parts.push(`学校：${p.school}`);
  if (p.major) parts.push(`专业：${p.major}`);
  if (p.education) parts.push(`学历：${p.education}`);
  if (p.city) parts.push(`期望城市：${p.city}`);
  if (p.skills) parts.push(`技能：${Array.isArray(p.skills) ? p.skills.join('、') : p.skills}`);
  if (p.summary) parts.push(`自我评价：${p.summary}`);
  if (parts.length) parts.push('');
  for (const card of content.cards || []) {
    if (card.title) parts.push(`【${card.title}】`);
    if (card.time) parts.push(`时间：${card.time}`);
    if (card.role) parts.push(`角色：${card.role}`);
    if (card.body) parts.push(card.body);
    parts.push('');
  }
  return parts.join('\n');
}

export default function ResumeDiagnosePage() {
  const navigate = useNavigate();
  const [jobName, setJobName] = useState('');
  const [jd, setJd] = useState('');
  const [resumeText, setResumeText] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryResumes, setLibraryResumes] = useState([]);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!getToken()) navigate('/login');
  }, [navigate]);

  async function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await api('/api/resume-diagnose/parse', { method: 'POST', body: fd });
      setResumeText(data.text || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setParsing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function openLibrary() {
    try {
      const data = await api('/api/resumes');
      setLibraryResumes(data.resumes || []);
      setLibraryOpen(true);
    } catch (err) {
      setError(err.message);
    }
  }

  async function pickFromLibrary(resume) {
    setLibraryOpen(false);
    setParsing(true);
    setError('');
    try {
      if (resume.filename) {
        // 上传的文件 → 下载后再用 parse 接口解析
        const token = getToken();
        const res = await fetch(`/uploads/${resume.filename}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const blob = await res.blob();
        const file = new File([blob], resume.filename, { type: blob.type });
        const fd = new FormData();
        fd.append('file', file);
        const data = await api('/api/resume-diagnose/parse', { method: 'POST', body: fd });
        setResumeText(data.text || '');
      } else if (resume.content) {
        // coach 工作台生成的结构化简历 → 序列化成文本
        setResumeText(structuredResumeToText(resume.content));
      } else {
        throw new Error('这份简历没有可导入的内容');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setParsing(false);
    }
  }

  async function handleDiagnose() {
    if (!jobName.trim() && !jd.trim()) {
      setError('请填写目标岗位名称和 JD');
      return;
    }
    if (!resumeText.trim()) {
      setError('请上传或粘贴简历内容');
      return;
    }
    setLoading(true);
    setError('');
    setReport(null);
    try {
      const data = await api('/api/resume-diagnose/diagnose', {
        method: 'POST',
        body: JSON.stringify({ jobName, jd, resumeText }),
      });
      setReport(data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="page page-wide">
      <div className="page-heading">
        <div>
          <div className="eyebrow">已有简历？先做个体检</div>
          <h1>简历诊断</h1>
          <p>
            针对你要投的岗位，告诉你简历哪些地方匹配、哪些地方需要改。每处修改直接给你写好话术，加粗的就是改动点。
          </p>
        </div>
        <button className="ghost" onClick={() => navigate('/resume')}>
          ← 回到简历工作台
        </button>
      </div>

      {error && <p className="notice error">{error}</p>}

      {/* 输入区 */}
      {!report && (
        <div className="grid-2" style={{ alignItems: 'stretch' }}>
          <section className="panel">
            <div className="panel-heading">
              <h2>目标岗位</h2>
            </div>
            <div className="form-group">
              <label>岗位名称</label>
              <input
                type="text"
                value={jobName}
                onChange={(e) => setJobName(e.target.value)}
                placeholder="如：后端开发工程师、产品经理"
              />
            </div>
            <div className="form-group">
              <label>岗位描述 (JD) <span className="muted">· 从招聘网站直接粘贴</span></label>
              <textarea
                value={jd}
                onChange={(e) => setJd(e.target.value)}
                rows={14}
                placeholder="岗位职责、任职要求、加分项都粘过来，越全诊断越准"
              />
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <h2>你的简历</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="ghost" onClick={openLibrary}>
                  📁 从简历库导入
                </button>
                <button type="button" className="ghost" onClick={() => fileRef.current?.click()}>
                  {parsing ? '解析中…' : '上传 PDF/Word'}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.md,.markdown,.txt"
                  style={{ display: 'none' }}
                  onChange={handleFile}
                />
              </div>
            </div>
            <div className="form-group">
              <label>简历内容 <span className="muted">· 上传后会自动填入，也可直接粘贴</span></label>
              <textarea
                value={resumeText}
                onChange={(e) => setResumeText(e.target.value)}
                rows={22}
                placeholder="支持上传 PDF/Word 自动解析，或直接粘贴文本"
              />
            </div>
            <button className="primary block" onClick={handleDiagnose} disabled={loading}>
              {loading ? '诊断中，大约需要 30-60 秒…' : '开始诊断'}
            </button>
          </section>
        </div>
      )}

      {/* 诊断报告 */}
      {report && (
        <div className="diagnose-report">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <p className="muted">{report.summary || '诊断完成'}</p>
            <button className="ghost" onClick={() => setReport(null)}>
              重新诊断
            </button>
          </div>

          {/* 评分卡 */}
          {report.scores && (
            <div className="score-cards">
              <ScoreCard label="JD 匹配度" score={report.scores.jdMatch} hint="简历内容对目标岗位的覆盖程度" />
              <ScoreCard
                label="机筛评分"
                score={report.scores.ats}
                hint={report.scores.ats?.note || '招聘系统(ATS)能否读懂你的简历，不代表通过率'}
              />
              <ScoreCard label="可信度" score={report.scores.credibility} hint="是否存在夸大、编造、AI 模板腔" />
            </div>
          )}

          {/* 重写建议（核心） */}
          {report.rewrites?.length > 0 && (
            <section className="panel">
              <div className="panel-heading">
                <h2>重写建议 · 直接抄就行</h2>
                <span className="muted">加粗部分是新增/强化的内容</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {report.rewrites.map((r, i) => (
                  <div key={i} className="rewrite-item">
                    <div className="rewrite-loc">📍 {r.location}</div>
                    <div className="rewrite-row">
                      <div className="rewrite-label">原文</div>
                      <div className="rewrite-text original">{r.original}</div>
                    </div>
                    <div className="rewrite-row">
                      <div className="rewrite-label">重写</div>
                      <div className="rewrite-text rewritten">{renderInline(r.rewritten)}</div>
                    </div>
                    <div className="rewrite-meta">
                      <span>💡 {r.changeReason}</span>
                      {r.matchedJd && <span className="muted">对应 JD：{r.matchedJd}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 证据映射表 */}
          {report.evidenceMap?.length > 0 && (
            <section className="panel">
              <div className="panel-heading">
                <h2>JD 要求覆盖情况</h2>
              </div>
              <table className="evidence-table">
                <thead>
                  <tr>
                    <th>JD 要求</th>
                    <th>权重</th>
                    <th>简历证据</th>
                    <th>状态</th>
                    <th>建议</th>
                  </tr>
                </thead>
                <tbody>
                  {report.evidenceMap.map((e, i) => {
                    const st = STATUS_STYLE[e.status] || STATUS_STYLE['未覆盖'];
                    return (
                      <tr key={i}>
                        <td>{e.jdReq}</td>
                        <td>{e.weight}</td>
                        <td>{e.resumeEvidence || '—'}</td>
                        <td>
                          <span className="status-tag" style={{ background: st.bg, color: st.color }}>
                            {e.status}
                          </span>
                        </td>
                        <td>{e.suggestion}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}

          {/* 优势 & 缺口 */}
          {(report.strengths?.length > 0 || report.gaps?.length > 0) && (
            <div className="grid-2">
              {report.strengths?.length > 0 && (
                <section className="panel">
                  <div className="panel-heading">
                    <h2>✅ 当前优势</h2>
                  </div>
                  <ul className="plain-list">
                    {report.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </section>
              )}
              {report.gaps?.length > 0 && (
                <section className="panel">
                  <div className="panel-heading">
                    <h2>⚠️ 关键缺口</h2>
                  </div>
                  <ul className="plain-list">
                    {report.gaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          {/* 风险 */}
          {report.risks?.length > 0 && (
            <section className="panel">
              <div className="panel-heading">
                <h2>风险提示</h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {report.risks.map((r, i) => (
                  <div key={i} className="risk-item">
                    <span className={`risk-level risk-${r.level}`}>{r.level}</span>
                    <div>
                      <div>{r.content}</div>
                      {r.reason && <div className="muted">原因：{r.reason}</div>}
                      {r.fix && <div>修正：{r.fix}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 下一步 */}
          {report.nextSteps?.length > 0 && (
            <section className="panel">
              <div className="panel-heading">
                <h2>下一步</h2>
              </div>
              <ol className="plain-list ordered">
                {report.nextSteps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}

      {/* 简历库选择弹窗 */}
      {libraryOpen && (
        <div className="library-picker" onClick={() => setLibraryOpen(false)}>
          <div className="panel" onClick={(e) => e.stopPropagation()}>
            <div className="panel-heading">
              <h3>选择一份简历</h3>
              <button type="button" className="ghost" onClick={() => setLibraryOpen(false)}>关闭</button>
            </div>
            {libraryResumes.length === 0 ? (
              <div className="empty">简历库还是空的。你可以在简历助手右上角「我的简历库」里上传，或在简历工作台里生成后保存。</div>
            ) : (
              <div>
                {libraryResumes.map((r) => (
                  <div key={r.id} className="library-picker-item" onClick={() => pickFromLibrary(r)}>
                    <h4>{r.name}</h4>
                    <div className="meta">
                      {r.format && <span>{r.format.toUpperCase()}</span>}
                      <span>{new Date(r.updatedAt).toLocaleString()}</span>
                      {r.note && <span>{r.note}</span>}
                      {r.filename && <span>📎 上传文件</span>}
                      {!r.filename && r.content && <span>✍️ 工作台生成</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

function ScoreCard({ label, score, hint }) {
  const s = typeof score === 'object' ? score?.score : score;
  const reasons = typeof score === 'object' ? score?.reasons : [];
  const color = scoreColor(s ?? 0);
  return (
    <div className="panel score-card">
      <div className="score-label">{label}</div>
      <div className="score-num" style={{ color }}>{s ?? '—'}</div>
      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{hint}</div>
      {reasons?.length > 0 && (
        <ul className="plain-list" style={{ marginTop: 10, fontSize: 13 }}>
          {reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
