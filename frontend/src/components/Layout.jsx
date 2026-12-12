import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { clearAuth, getUser } from '../api';

const NAV_ITEMS = [
  { to: '/planning', label: '职业咨询' },
  { to: '/resume', label: '简历助手' },
  { to: '/workbench', label: '投递管理' },
  { to: '/dashboard', label: '数据看板' },
];

export default function Layout() {
  const user = getUser();
  const navigate = useNavigate();

  function logout() {
    clearAuth();
    navigate('/login');
  }

  return (
    <div className="app-shell">
      <header className="topnav">
        <NavLink to="/" className="brand">
          职同行<span>AI</span>
        </NavLink>
        <nav className="nav-links">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="nav-right">
          {user ? (
            <>
              <span className="user-name">{user.name}</span>
              <button className="btn ghost" type="button" onClick={logout}>
                退出
              </button>
            </>
          ) : (
            <>
              <NavLink className="btn secondary" to="/login">
                登录
              </NavLink>
              <NavLink className="btn" to="/register">
                注册
              </NavLink>
            </>
          )}
        </div>
      </header>
      <Outlet />
    </div>
  );
}
