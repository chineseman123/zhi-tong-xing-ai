import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setAuth } from '../api';
import MajorSuggest from '../components/MajorSuggest';

export default function Auth({ mode = 'login' }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState(mode);
  useEffect(() => setTab(mode), [mode]);
  const isLogin = tab === 'login';
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    education: '',
    major: '',
    city: '',
    stage: '在校生校招',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api(isLogin ? '/api/auth/login' : '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setAuth(data.token, data.user);
      navigate('/planning');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="page">
      <form className="panel auth-box" onSubmit={submit}>
        <div className="segmented auth-tabs">
          <button type="button" className={isLogin ? 'active' : ''} onClick={() => { setTab('login'); setError(''); navigate('/login', { replace: true }); }}>
            登录
          </button>
          <button type="button" className={!isLogin ? 'active' : ''} onClick={() => { setTab('register'); setError(''); navigate('/register', { replace: true }); }}>
            注册
          </button>
        </div>
        <h2>{isLogin ? '登录职同行AI' : '注册账号'}</h2>
        <p className="muted">本地试用账号，填完就可以开始聊。</p>
        {!isLogin && (
          <div className="field">
            <label>姓名</label>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </div>
        )}
        <div className="field">
          <label>邮箱</label>
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </div>
        <div className="field">
          <label>密码</label>
          <input
            type="password"
            minLength={isLogin ? undefined : 8}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
          {!isLogin && <span className="helper">至少 8 位；密码只保存为不可逆哈希。</span>}
        </div>
        {!isLogin && (
          <>
            <div className="field">
              <label>学历</label>
              <div className="choice-row">
                {['本科', '研究生', '博士'].map((e) => (
                  <button key={e} type="button" className={`choice ${form.education === e ? 'active' : ''}`} onClick={() => setForm({ ...form, education: e })}>
                    {e}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label>专业</label>
              <MajorSuggest value={form.major} onChange={(major) => setForm({ ...form, major })} />
            </div>
            <div className="field">
              <label>意向城市（可选）</label>
              <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="如：上海" />
            </div>
            <div className="field">
              <label>求职阶段</label>
              <div className="choice-row">
                {['在校生校招', '工作后社招'].map((s) => (
                  <button key={s} type="button" className={`choice ${form.stage === s ? 'active' : ''}`} onClick={() => setForm({ ...form, stage: s })}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}
        <button className="btn" disabled={loading} type="submit">
          {loading ? '提交中…' : isLogin ? '登录' : '注册并开始'}
        </button>
        <p className="muted" style={{ marginTop: 14 }}>
          {isLogin ? '还没有账号？点上面「注册」直接切换。' : '已有账号？点上面「登录」直接切换。'}
        </p>
      </form>
    </main>
  );
}
