import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import db from '../db.js';
import { signToken, authRequired } from '../middleware/auth.js';
import { hashPassword, isPasswordHash, verifyPassword } from '../services/password.js';

const router = Router();

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    education: user.education || '',
    major: user.major || '',
    city: user.city || '',
    stage: user.stage || '',
  };
}

router.post('/register', (req, res) => {
  const { name, email, password, education, major, city, stage } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: '请填写姓名、邮箱和密码' });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: '密码至少需要 8 位' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  if (db.find('users', (u) => u.email === normalizedEmail)) {
    return res.status(409).json({ error: '该邮箱已注册' });
  }

  const user = {
    id: uuid(),
    name: String(name).trim(),
    email: normalizedEmail,
    password: hashPassword(String(password)),
    education: education || '',
    major: major || '',
    city: city || '',
    stage: stage || '',
    created_at: new Date().toISOString(),
  };
  db.insert('users', user);
  const token = signToken(user);
  res.json({ token, user: publicUser(user) });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const user = db.find('users', (u) => String(u.email).toLowerCase() === normalizedEmail);
  if (!user || !verifyPassword(String(password || ''), user.password)) {
    return res.status(401).json({ error: '邮箱或密码错误' });
  }
  if (!isPasswordHash(user.password)) {
    db.update('users', (row) => row.id === user.id, { password: hashPassword(String(password)) });
  }
  const token = signToken(user);
  res.json({ token, user: publicUser(user) });
});

router.get('/me', authRequired, (req, res) => {
  const user = db.find('users', (u) => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  res.json({ user: { ...publicUser(user), created_at: user.created_at } });
});

router.put('/me', authRequired, (req, res) => {
  const user = db.find('users', (u) => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  const allowed = ['stage', 'name', 'education', 'major', 'city'];
  const patch = {};
  for (const key of allowed) {
    if (req.body && req.body[key] !== undefined) patch[key] = String(req.body[key]).slice(0, 100);
  }
  if (Object.keys(patch).length === 0) return res.status(400).json({ error: '没有可更新的字段' });
  db.update('users', (u) => u.id === user.id, patch);
  const updated = db.find('users', (u) => u.id === user.id);
  res.json({ user: publicUser(updated) });
});

export default router;