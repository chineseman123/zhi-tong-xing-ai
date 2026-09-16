import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const jobsPath = path.join(__dirname, '..', '..', '..', 'data', 'jobs.json');

export function loadJobs() {
  const raw = fs.readFileSync(jobsPath, 'utf-8');
  return JSON.parse(raw);
}

function majorHit(job, major) {
  if (!major) return 0.3;
  const m = major.toLowerCase();
  return job.majors.some((x) => m.includes(x.toLowerCase()) || x.toLowerCase().includes(m))
    ? 1
    : job.majors.includes('不限专业')
      ? 0.55
      : 0.15;
}

function peopleThingScore(job, preference) {
  if (!preference) return 0.5;
  return job.peopleOrThing === preference ? 1 : 0.25;
}

function constraintPenalty(job, constraints = []) {
  if (!constraints.length) return 0;
  const hit = constraints.filter((c) => job.constraintsAvoid?.includes(c));
  // If job itself tends to include avoided type (sales), penalize more
  if (constraints.includes('销售性质') && job.title.includes('销售')) return 0.8;
  if (constraints.includes('高压加班') && ['咨询', '算法', '产品'].some((k) => job.title.includes(k))) {
    return 0.25 + hit.length * 0.1;
  }
  return hit.length * 0.2;
}

function cityScore(job, city) {
  if (!city) return 0.7;
  if (job.cities.includes('全国')) return 0.85;
  return job.cities.some((c) => city.includes(c) || c.includes(city)) ? 1 : 0.35;
}

function desiredJobBoost(job, desired = []) {
  if (!desired.length) return 0;
  const text = `${job.title}${job.description}${job.industry}`;
  const hits = desired.filter((d) => d && text.includes(d.replace(/\s/g, '')));
  return Math.min(0.35, hits.length * 0.18);
}

function smileBoost(job) {
  return /研发|品牌|产品|营销|专业服务/.test(job.smileCurve) ? 0.12 : 0;
}

export function matchJobs(profile, answers, limit = 5) {
  const jobs = loadJobs();
  const constraints = answers.constraints || [];
  const desired = answers.desiredJobs || [];
  const peopleOrThing = answers.peopleOrThing;
  const city = profile.city;
  const major = profile.major;

  const scored = jobs.map((job) => {
    const m = majorHit(job, major);
    const p = peopleThingScore(job, peopleOrThing);
    const c = cityScore(job, city);
    const penalty = constraintPenalty(job, constraints);
    const boost = desiredJobBoost(job, desired) + smileBoost(job);
    const score = Math.max(0, Math.min(1, m * 0.35 + p * 0.25 + c * 0.2 + 0.1 + boost - penalty));

    const reasons = [];
    if (m >= 0.8) reasons.push(`与专业「${major}」技能相关度高`);
    else if (m >= 0.5) reasons.push('专业可迁移，跨专业可行');
    if (p >= 0.9) reasons.push(peopleOrThing === 'people' ? '符合你偏「与人打交道」的偏好' : '符合你偏「与事/数据打交道」的偏好');
    if (c >= 0.9 && city) reasons.push(`目标城市「${city}」有相关产业机会`);
    if (desired.some((d) => job.title.includes(d))) reasons.push('与你填写的意向岗位接近');
    if (/研发|品牌|产品/.test(job.smileCurve)) reasons.push(`位于微笑曲线高附加值端（${job.smileCurve}）`);
    if (!reasons.length) reasons.push('综合兴趣、约束与市场岗位样本匹配');

    return {
      ...job,
      matchScore: Number((score * 100).toFixed(1)),
      confidence: score >= 0.7 ? '高' : score >= 0.45 ? '中' : '低',
      reasons,
    };
  });

  return scored.sort((a, b) => b.matchScore - a.matchScore).slice(0, limit);
}

export function buildProfileCard(profile, answers) {
  const tags = [];
  if (answers.peopleOrThing === 'people') tags.push('人际导向');
  if (answers.peopleOrThing === 'thing') tags.push('事务/数据导向');
  if (answers.constraints?.length) tags.push(...answers.constraints.map((c) => `回避:${c}`));
  if (answers.desiredJobs?.length) tags.push(...answers.desiredJobs.map((j) => `意向:${j}`));
  if (profile.city) tags.push(`城市:${profile.city}`);
  if (profile.major) tags.push(`专业:${profile.major}`);

  return {
    summary: `${profile.education || '学历未填'} · ${profile.major || '专业未填'} · ${profile.city || '城市不限'}`,
    interestHint: answers.achievement || answers.voluntaryTime || '待补充',
    tags,
    hardConstraints: answers.constraints || [],
    expectedSalary: answers.expectedSalary || null,
    desiredJobs: answers.desiredJobs || [],
  };
}