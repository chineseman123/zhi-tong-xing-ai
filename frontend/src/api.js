const TOKEN_KEY = 'zhiyin_token';
const USER_KEY = 'zhiyin_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  } catch {
    return null;
  }
}

export function setAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function updateLocalUser(patch) {
  const current = getUser();
  const updated = { ...current, ...patch };
  localStorage.setItem(USER_KEY, JSON.stringify(updated));
  return updated;
}

export async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login') clearAuth();
    const err = new Error(data.error || `请求失败 ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function getResumeFile(id) {
  const res = await fetch(`/api/resumes/${encodeURIComponent(id)}/file`, {
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  if (res.status === 401) clearAuth();
  if (!res.ok) throw new Error(res.status === 401 ? '请重新登录' : '简历文件读取失败，请确认文件仍然存在');
  return res.blob();
}
