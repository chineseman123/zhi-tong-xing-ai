import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { resumeToText } from '../../frontend/src/utils/export.js';

// 先隔离数据，再加载应用。测试不会读取项目的 .env 或真实用户记录。
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ztx-test-'));
const store = path.join(dir, 'store.json');
process.env.DATA_DIR = dir;
process.env.DEEPSEEK_API_KEY = '';
process.env.JWT_SECRET = 'local-test-only';
const { default: app } = await import('../src/server.js');
const { default: db } = await import('../src/db.js');
const { signToken } = await import('../src/middleware/auth.js');
const { coachTurn, normalizeCard } = await import('../src/services/resumeCoach.js');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const request = globalThis.fetch;
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (path.dirname(dir) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('ztx-test-')) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function user(id) {
  const record = { id, name: '样例', city: '上海', major: '计算机', education: '本科', stage: '工作后社招' };
  db.insert('users', record);
  return signToken(record);
}
const token = user('a');
const other = user('b');

async function api(url, { method, body, as = token, status = 200 } = {}) {
  const headers = as ? { Authorization: 'Bearer ' + as } : {};
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await request(origin + '/api' + url, { method: method || (body ? 'POST' : 'GET'), headers, body });
  const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : await res.text();
  assert.equal(res.status, status, JSON.stringify(data));
  return data;
}

function mockAI(t, respond) {
  process.env.DEEPSEEK_API_KEY = 'stub';
  t.after(() => { process.env.DEEPSEEK_API_KEY = ''; });
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const answer = await respond(JSON.parse(options.body));
    const content = typeof answer === 'string' ? answer : JSON.stringify(answer);
    return Response.json({ choices: [{ message: { content } }] });
  });
}

test('损坏或结构异常的存档无法加载，保留原文件', async () => {
  const saved = fs.readFileSync(store);
  try {
    for (const bad of ['{"users":', 'null', '{}', '{"users":[],"applications":{}}']) {
      fs.writeFileSync(store, bad);
      await assert.rejects(import('../src/db.js?invalid=' + encodeURIComponent(bad)), /保留原文件/);
      assert.equal(fs.readFileSync(store, 'utf8'), bad);
    }
  } finally { fs.writeFileSync(store, saved); }
});

test('原子替换失败，内存和存档都回滚，不残留临时文件', (t) => {
  const saved = fs.readFileSync(store);
  const move = t.mock.method(fs, 'renameSync', () => { throw new Error('模拟写入失败'); });
  assert.throws(() => db.transaction(() => {
    db.update('users', (u) => u.id === 'a', { city: '失败' });
    db.insert('resumes', { id: 'invalid' });
  }), /保存失败/);
  assert.throws(() => db.remove('users', () => true), /保存失败/);
  move.mock.restore();
  assert.equal(db.find('users', (u) => u.id === 'a').city, '上海');
  assert.equal(db.find('resumes', (r) => r.id === 'invalid'), null);
  assert.deepEqual(fs.readFileSync(store), saved);
  assert.ok(!fs.readdirSync(dir).some((name) => name.endsWith('.tmp')));
});

test('保留数字、百分比、负数、长内容及超过八条的明细，仅清理列表符号', () => {
  const lines = ['3个月完成访谈', '2025年负责运营', '30% 用户反馈', '3.5倍', '-2.3%', '1.2万次', '24小时', '50万人', '长'.repeat(230)];
  const card = normalizeCard({ content: [...lines, '1. 25次', '2、40%', '• 35场'] });
  assert.deepEqual(card.content, [...lines, '25次', '40%', '35场']);
});

test('编辑和入库保存全部教育、经历及社招阶段，诊断文本不附带手机和邮箱', async () => {
  const { workspace } = await api('/resumes/coach/current');
  assert.equal(workspace.profile.stage, 'experienced');
  const url = '/resumes/coach/' + workspace.id;
  const profile = {
    phone: 'test-mobile', email: 'test@example.invalid', targetRole: '产品经理',
    educations: [{ school: '甲校', degree: '硕士' }, { school: '乙校', degree: '本科' }],
  };
  const cards = [{ type: 'work', title: '访谈项目', organization: '测试组', content: ['3个月完成访谈', '30% 用户反馈'] }];
  const put = (body, status) => api(url + '/cards-all', { method: 'PUT', body, status });
  await put({ profile, cards });
  await put({ profile: { targetRole: '不应保存' }, cards: [null] }, 400);
  await put({ profile: { skills: 'x'.repeat(1001) }, cards: [] }, 400);
  await put({ profile: { educations: Array(7).fill({ school: '过多' }) }, cards: [] }, 400);
  await put({ profile, cards: Array(31).fill(cards[0]) }, 400);
  await api(url + '/message', { body: { content: '字'.repeat(3001) }, status: 400 });
  await put({ profile, cards: [], updatedAt: 'stale' }, 409);
  const { resumeId } = await api(url + '/save', { body: {} });
  db.reload();
  const { resume } = await api('/resumes/' + resumeId);
  const text = resumeToText(resume.content, { includeContact: false });
  for (const word of ['甲校', '硕士', '乙校', '本科', '测试组', '3个月', '30%', '产品经理']) assert.ok(text.includes(word), word);
  assert.doesNotMatch(text, /test-mobile|test@example/);
  assert.match(resumeToText(resume.content), /test-mobile/);
  const { application } = await api('/applications', {
    body: { company: '甲公司', position: '产品经理', applyDate: '2026-01-02', resumeId },
  });
  assert.equal((await api(url + '/save', { body: {} })).resumeId, resumeId);
  await api(url + '/profile', { method: 'PUT', body: { targetRole: '运营' } });
  const next = await api(url + '/save', { body: {} });
  assert.notEqual(next.resumeId, resumeId);
  assert.equal((await api('/resumes/' + resumeId)).resume.content.profile.targetRole, '产品经理');
  await api('/resumes/' + resumeId, { method: 'DELETE' });
  const result = await api('/applications/' + application.id, { method: 'PATCH', body: { note: '已面试' } });
  assert.equal(result.application.resumeId, null);
  assert.equal(result.application.note, '已面试');
});

test('延迟的教练回复不会覆盖手动保存的经历', async (t) => {
  const { workspace } = await api('/resumes/coach/current');
  const url = '/resumes/coach/' + workspace.id;
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  mockAI(t, () => { started.resolve(); return pending.promise; });
  const late = api(url + '/message', { body: { content: '聊聊实习' }, status: 409 });
  await started.promise;
  try {
    await api(url + '/cards-all', { method: 'PUT', body: { cards: [{ title: '手动修改' }] } });
  } finally { pending.resolve({ action: 'ask', question: '还有吗？' }); }
  await late;
  db.reload();
  assert.equal((await api('/resumes/coach/current')).workspace.cards[0].title, '手动修改');
});

test('用户在北京时间凌晨投递时按当地日期统计', async (t) => {
  const now = Date.parse('2026-12-12T00:10:00+08:00');
  t.mock.method(Date, 'now', () => now);
  const as = user('midnight');
  await api('/applications', { as, body: { company: '乙公司', position: '运营', applyDate: '2026-12-12' } });
  const stats = await api('/applications/stats', { as });
  assert.equal(stats.todayCount, 1);
  assert.equal(stats.trend.at(-1).date, '2026-12-12');
  assert.equal(stats.weekCount, 1);
});

test('简历诊断拒绝过长材料或缺失 JD，避免局部内容被当作完整简历', async () => {
  const url = '/resume-diagnose/diagnose';
  await api(url, { body: { resumeText: '个人信息', jobName: '产品经理' }, status: 400 });
  await api(url, { body: { resumeText: 'x'.repeat(50001), jd: '岗位说明' }, status: 400 });
});

test('AI 持续断开时简历教练仍可生成草稿', async (t) => {
  mockAI(t, () => { throw new Error('模拟断开'); });
  const messages = [];
  let turn;
  for (const userText of ['校内实践项目', '组织社团活动', '我负责策划与招募', '30%']) {
    messages.push({ role: 'user', content: userText });
    turn = await coachTurn({ messages, userText, segmentTurns: turn?.segmentTurns || 0 });
  }
  assert.ok(turn.card.content.includes('30%'));
});

test('保存禁忌、修正画像，查看介绍不会清除已标记的兴趣', async () => {
  const { session } = await api('/planning/sessions', { body: {} });
  const url = '/planning/sessions/' + session.id;
  let current;
  for (const content of ['软件', '编程', '稳定', '无法接受销售和高压加班']) {
    current = (await api(url + '/message', { body: { content } })).session;
  }
  assert.equal(current.phase, 'confirm_profile');
  assert.match(current.profileCard.text, /无法接受销售/);
  const edit = await api(url + '/confirm-profile', { body: { action: 'edit', content: '意向城市改为北京' } });
  assert.match(edit.session.profileCard.text, /北京/);
  assert.doesNotMatch(edit.session.profileCard.text, /上海/);
  assert.equal(edit.session.profile.city, '北京');
  const preview = await api(url + '/confirm-profile', { body: { action: 'ok' } });
  const previewId = preview.session.previews[0].id;
  for (const feedback of ['like', 'ask']) {
    const { session: s } = await api(url + '/preview-feedback', { body: { previewId, feedback } });
    assert.equal(s.previews[0].feedback, 'like');
    assert.deepEqual(s.careerState.recommendation.confirmedDirections, [previewId]);
  }
});

test('回访开场晚于用户消息返回时保留真实对话', async (t) => {
  const { session } = await api('/planning/sessions', { body: {}, as: other });
  const url = '/planning/sessions/' + session.id;
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  mockAI(t, (body) => {
    if (body.response_format) return { action: 'probe', userVisible: { reply: '喜欢什么书？' } };
    started.resolve();
    return pending.promise;
  });
  const greeting = api(url + '/regreet', { body: {}, as: other });
  await started.promise;
  try {
    await api(url + '/message', { body: { content: '我喜欢读书' }, as: other });
  } finally { pending.resolve('新问候'); }
  await greeting;
  db.reload();
  const { session: current } = await api(url, { as: other });
  assert.equal(current.messages[1].content, '我喜欢读书');
  assert.equal(current.messages[2].content, '喜欢什么书？');
});

function upload(name, data) {
  const form = new FormData();
  form.append('file', new Blob([data]), name);
  return form;
}

test('存入简历库的文件只能由所属账号下载', async () => {
  const file = await api('/resumes/upload', { body: upload('demo.md', '3个月完成访谈') });
  const url = '/resumes/' + file.id + '/file';
  assert.equal(await api(url), '3个月完成访谈');
  await api(url, { as: other, status: 404 });
  await api(url, { as: null, status: 401 });
  assert.equal((await request(origin + '/uploads/' + file.filename)).status, 404);
  await api('/resumes/' + file.id, { method: 'DELETE' });
  await api(url, { status: 404 });
});

// 纯 ASCII 的单页 PDF 测试样本，无需额外依赖或用户文件。
function samplePdf() {
  const stream = 'BT /F1 12 Tf 20 100 Td (2025 growth 30%) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  objects.forEach((obj, index) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
    pdf += (index + 1) + ' 0 obj\n' + obj + '\nendobj\n';
  });
  return pdf + xref + 'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n' + pdf.length + '\n%%EOF';
}

test('真实 PDF 解析、空文件提示和旧版 DOC 格式检查', async () => {
  const url = '/resume-diagnose/parse';
  const parsed = await api(url, { body: upload('sample.pdf', samplePdf()) });
  assert.match(parsed.text, /2025 growth 30%/);
  await api(url, { body: upload('empty.txt', ''), status: 422 });
  await api(url, { body: upload('unsupported.doc', 'example'), status: 400 });
});
