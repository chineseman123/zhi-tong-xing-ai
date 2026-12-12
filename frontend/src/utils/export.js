import { cardMeta, contactLine, educationLine, groupCards, skillLines } from './resume.js';

function safeName(value, fallback) {
  const cleaned = String(value || fallback)
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return cleaned || fallback;
}

export function downloadText(content, filename, type = 'text/plain;charset=utf-8') {
  const blob = new Blob(['\uFEFF', content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadJson(data, filename) {
  downloadText(JSON.stringify(data, null, 2), filename, 'application/json;charset=utf-8');
}

export function toCsv(rows) {
  return rows
    .map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(','))
    .join('\r\n');
}

export function downloadCsv(rows, filename) {
  downloadText(toCsv(rows), filename, 'text/csv;charset=utf-8');
}

function coachResumeToText({ profile = {}, cards = [] }, { includeContact = true } = {}) {
  const lines = [profile.name || '求职者'];
  const contact = includeContact ? contactLine(profile) : profile.city;
  if (contact) lines.push(contact);
  if (profile.targetRole) lines.push(`求职意向：${profile.targetRole}`);
  const schools = profile.educations?.length ? profile.educations : [profile];
  const education = [];
  for (const school of schools) {
    const edu = educationLine({ ...school, eduStart: school.start ?? school.eduStart, eduEnd: school.end ?? school.eduEnd });
    if (edu) education.push(edu);
    if (school.gpa) education.push(`成绩：${school.gpa}`);
    if (school.courses) education.push(`相关课程：${school.courses}`);
    if (school.honors) education.push(`荣誉奖项：${school.honors}`);
  }
  if (education.length) lines.push('', '教育背景', ...education);
  for (const group of groupCards(cards)) {
    lines.push('', group.label);
    for (const card of group.cards) {
      lines.push([card.title, cardMeta(card), card.time].filter(Boolean).join(' ｜ '));
      for (const item of card.content || []) lines.push(`- ${item}`);
    }
  }
  const skills = skillLines(profile);
  if (skills.length) lines.push('', '技能证书', ...skills.map((s) => `- ${s}`));
  return lines.join('\n');
}

export function resumeToText(resume, options) {
  if (resume?.kind === 'coach-v1') return coachResumeToText(resume, options);
  const lines = [resume.name || '求职者'];
  if (resume.targetRole) lines.push(`求职目标：${resume.targetRole}`);
  if (resume.summary) lines.push('', '个人概述', resume.summary);
  if (resume.education) lines.push('', '教育背景', resume.education);
  if (resume.experience?.length) {
    lines.push('', '实习 / 工作经历');
    for (const item of resume.experience) {
      lines.push([item.company, item.title, item.period].filter(Boolean).join(' · '));
      for (const bullet of item.bullets || []) lines.push(`- ${bullet}`);
    }
  }
  if (resume.projects?.length) {
    lines.push('', '项目经历');
    for (const item of resume.projects) {
      lines.push(item.name || '项目');
      for (const bullet of item.bullets || []) lines.push(`- ${bullet}`);
    }
  }
  const skills = Array.isArray(resume.skills) ? resume.skills.join('、') : resume.skills;
  if (skills) lines.push('', '技能', skills);
  return lines.join('\n');
}

export function reportToText(report) {
  const lines = ['职同行AI职业方向说明'];
  if (report.profileSummary?.text) lines.push('', '个人画像', report.profileSummary.text);
  if (report.recommendations?.length) {
    lines.push('', '方向建议');
    report.recommendations.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.industry ? `${item.industry} · ` : ''}${item.title}`);
      if (item.description) lines.push(item.description);
      if (item.reasons?.length) lines.push(`推荐理由：${item.reasons.join('；')}`);
      if (item.entryPath) lines.push(`进入路径：${item.entryPath}`);
    });
  }
  const plan = report.actionPlan || {};
  if (plan.shortTerm?.length) lines.push('', '近期行动', ...plan.shortTerm.map((item) => `- ${item}`));
  if (plan.midTerm?.length) lines.push('', '中期行动', ...plan.midTerm.map((item) => `- ${item}`));
  if (plan.longTerm?.length) lines.push('', '长期行动', ...plan.longTerm.map((item) => `- ${item}`));
  if (report.dataBasis?.length) {
    lines.push('', '数据依据');
    report.dataBasis.forEach((b) => {
      lines.push(`- 《${b.source}》${b.page != null ? `P${b.page}` : ''}${b.title ? ` · ${b.title}` : ''}`);
    });
  }
  return lines.join('\n');
}

export function exportFilename(prefix, label, extension) {
  return `${safeName(prefix, '职同行')}-${safeName(label, '导出')}.${extension}`;
}

export function printSection(mode) {
  const className = `printing-${mode}`;
  const cleanup = () => {
    document.body.classList.remove(className);
    window.removeEventListener('afterprint', cleanup);
  };
  document.body.classList.add(className);
  window.addEventListener('afterprint', cleanup);
  window.print();
  window.setTimeout(cleanup, 1000);
}
