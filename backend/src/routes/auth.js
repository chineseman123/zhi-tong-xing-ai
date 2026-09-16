import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import db from '../db.js';
import { signToken, authRequired } from '../middleware/auth.js';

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
  if (db.find('users', (u) => u.email === email)) {
    return res.status(409).json({ error: '该邮箱已注册' });
  }

  const user = {
    id: uuid(),
    name,
    email,
    password, // MVP：明文，上线前必须改为 bcrypt 哈希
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
  const user = db.find('users', (u) => u.email === email);
  if (!user || user.password !== password) {
    return res.status(401).json({ error: '邮箱或密码错误' });
  }
  const token = signToken(user);
  res.json({ token, user: publicUser(user) });
});

router.get('/me', authRequired, (req, res) => {
  const user = db.find('users', (u) => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  res.json({ user: { ...publicUser(user), created_at: user.created_at } });
});

export default router;