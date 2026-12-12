import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, getToken } from '../api';

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    api('/api/applications/stats')
      .then(setStats)
      .catch((e) => setError(e.message));
  }, [navigate]);

  const funnelData = stats
    ? [
        { name: '已投递', value: stats.funnel.applied },
        { name: '笔试', value: stats.funnel.exam },
        { name: '面试', value: stats.funnel.interview },
        { name: '已录取', value: stats.funnel.offer },
      ]
    : [];

  return (
    <main className="page page-wide">
      <div className="page-heading dash-head">
        <div>
          <div className="eyebrow">用数据校准策略</div>
          <h1>数据看板</h1>
          <p>看清投递节奏和漏斗损耗，把精力放在真正需要改善的环节。</p>
        </div>
      </div>
      {error && <p className="notice error">{error}</p>}

      <div className="grid-4" style={{ marginBottom: 18 }}>
        <div className="stat"><div className="n">{stats?.overview?.total ?? 0}</div><div className="l">累计投递</div></div>
        <div className="stat"><div className="n">{stats?.overview?.examInvites ?? 0}</div><div className="l">笔试邀约</div></div>
        <div className="stat"><div className="n">{stats?.overview?.interviewInvites ?? 0}</div><div className="l">面试邀约</div></div>
        <div className="stat"><div className="n">{stats?.overview?.offers ?? 0}</div><div className="l">已录取</div></div>
      </div>

      <div className="grid-2">
        <section className="panel">
          <h3>漏斗转化</h3>
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer>
              <BarChart data={funnelData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(20,35,31,0.08)" />
                <XAxis dataKey="name" />
                <YAxis allowDecimals={false} />
                <Tooltip
                  formatter={(value) => [value, '数量']}
                  labelFormatter={(label) => `阶段：${label}`}
                />
                <Bar dataKey="value" name="数量" fill="#0f6b5c" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="muted">
            {funnelData.map((f, i) => {
              const prev = i === 0 ? f.value : funnelData[i - 1].value;
              const rate = prev ? ((f.value / prev) * 100).toFixed(0) : 0;
              return (
                <div key={f.name}>
                  {f.name}: {f.value}{i > 0 ? `（相对上阶段 ${rate}%）` : ''}
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <h3>近 7 天投递趋势</h3>
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer>
              <BarChart data={stats?.trend || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(20,35,31,0.08)" />
                <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} />
                <YAxis allowDecimals={false} />
                <Tooltip
                  formatter={(value) => [value, '数量']}
                  labelFormatter={(label) => `日期：${label}`}
                />
                <Bar dataKey="count" name="数量" fill="#c9782a" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="muted">今日投递 {stats?.todayCount ?? 0} 份，近 7 天累计 {stats?.weekCount ?? 0} 份</p>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 18 }}>
        <h3>投递城市分布</h3>
        {(stats?.cities || []).length === 0 ? (
          <div className="empty">暂无数据</div>
        ) : (
          <div className="list">
            {stats.cities.map((c) => (
              <div key={c.name} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 40px', gap: 10, alignItems: 'center' }}>
                <span>{c.name}</span>
                <div style={{ height: 10, background: 'rgba(15,107,92,0.12)', borderRadius: 999 }}>
                  <div
                    style={{
                      width: `${Math.max(8, (c.count / stats.cities[0].count) * 100)}%`,
                      height: '100%',
                      background: '#0f6b5c',
                      borderRadius: 999,
                    }}
                  />
                </div>
                <strong>{c.count}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
