import { Link } from 'react-router-dom';
import { getUser } from '../api';

export default function Home() {
  const user = getUser();
  return (
    <main className="page hero">
      <div className="hero-visual" aria-hidden="true" />
      <div className="hero-copy">
        <div className="brand" style={{ fontSize: '1.6rem', marginBottom: 12 }}>
          职同行<span>AI</span>
        </div>
        <h1>先把适合自己的方向说清楚。</h1>
        <p>像和顾问聊一次：听你的专业、经历和底线，再一起缩小到几个站得住的行业与岗位。</p>
        <div className="cta-row">
          <Link className="btn" to={user ? '/planning' : '/register'}>
            {user ? '继续咨询' : '开始聊'}
          </Link>
        </div>
      </div>
    </main>
  );
}
