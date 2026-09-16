import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { clearAuth, getUser } from '../api';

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
          <NavLink to="/planning">咨询</NavLink>
        </nav>
        <div className="nav-right">
          {user ? (
            <>
              <span>{user.name}</span>
              <button className="btn ghost" type="button" onClick={logout}>
                退出
              </button>
            </>
          ) : (
            <NavLink className="btn secondary" to="/login">
              登录
            </NavLink>
          )}
        </div>
      </header>
      <Outlet />
    </div>
  );
}
