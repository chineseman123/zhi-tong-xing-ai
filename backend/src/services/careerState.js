/** CareerState helpers for planning feature only. */

export function emptyCareerState(profile = {}) {
  return {
    schemaVersion: 'career-state-v0.2',
    phase: 'explore',
    turn: 0,
    capabilities: {
      hasMajorCatalog: true,
      hasIndustryCatalog: true,
      hasJobKnowledgeBase: false,
      hasRag: false,
      hasMarketSearch: false,
      canExportDocument: false,
    },
    background: {
      name: profile.name || null,
      education: profile.education || null,
      major: profile.major || null,
      jobSeekerStage: profile.stage || null,
      targetCities: profile.city ? [profile.city] : [],
      currentStatus: null,
    },
    experienceAndSkills: {
      experiences: [],
      tasksDone: [],
      skills: [],
      strengthEvidence: [],
      transferableSkills: [],
    },
    preferences: {
      preferredActivities: [],
      dislikedActivities: [],
      preferredProblems: [],
      workEnvironment: [],
      collaborationPreference: null,
      stabilityVsChange: null,
      travelAcceptance: null,
      overtimeAcceptance: null,
      socialAcceptance: null,
    },
    values: {
      rankedPriorities: [],
      salaryExpectation: null,
      lifeGoals: [],
      valueConflicts: [],
    },
    constraints: {
      hardConstraints: [],
      targetCities: profile.city ? [profile.city] : [],
      salaryFloor: null,
      credentialLimits: [],
      familyOrLocationLimits: [],
      absoluteRejects: [],
    },
    careerIntent: {
      clearTargets: [],
      considering: [],
      rejectedIndustries: [],
      rejectedRoles: [],
      rejectedWorkStyles: [],
      rejectionType: 'unknown',
    },
    tradeoffs: {
      willingToSwitchCareer: null,
      willingToLearn: null,
      willingToRelocate: null,
      willingToAcceptTemporaryPayCut: null,
      willingToAcceptShortTermIntensity: null,
      hardestAcceptableCost: null,
    },
    hypotheses: [],
    uncertainties: {
      highImpactUnknowns: [],
      lackingEvidence: [],
      possibleTemporaryExpressions: [],
    },
    profileCard: null,
    profileConfirmed: false,
    recommendation: {
      directions: [],
      userFeedback: [],
      confirmedDirections: [],
      rejectedDirections: [],
    },
    readyForRecommendation: false,
    legacyAnswers: {
      interests: '',
      strengths: '',
      values: '',
      constraints: [],
      constraintsConfirmed: false,
    },
  };
}

function isPlainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

/** Deep-merge patch into state. Arrays at leaf replace; objects merge. */
export function applyStatePatch(state, patch) {
  if (!patch || typeof patch !== 'object') return state;
  const next = structuredClone(state || emptyCareerState());

  for (const [rawKey, value] of Object.entries(patch)) {
    if (rawKey.includes('.')) {
      const parts = rawKey.split('.');
      let cur = next;
      for (let i = 0; i < parts.length - 1; i += 1) {
        const p = parts[i];
        if (!isPlainObject(cur[p])) cur[p] = {};
        cur = cur[p];
      }
      cur[parts[parts.length - 1]] = value;
      continue;
    }
    if (isPlainObject(value) && isPlainObject(next[rawKey])) {
      next[rawKey] = { ...next[rawKey], ...value };
    } else {
      next[rawKey] = value;
    }
  }
  return next;
}

function unwrap(v) {
  if (isPlainObject(v) && 'value' in v) return v.value;
  return v;
}

/** Derive legacy answers object for old UI tags / filters. */
export function deriveLegacyAnswers(careerState, prevAnswers = {}) {
  const legacy = { ...(prevAnswers || {}), ...(careerState?.legacyAnswers || {}) };
  const prefs = careerState?.preferences || {};
  const values = careerState?.values || {};
  const constraints = careerState?.constraints || {};

  if (!legacy.interests) {
    const likes = unwrap(prefs.preferredActivities) || prefs.preferredActivities;
    if (Array.isArray(likes) && likes.length) legacy.interests = likes.map(unwrap).filter(Boolean).join('；');
  }
  if (!legacy.strengths) {
    const skills = careerState?.experienceAndSkills?.skills;
    if (Array.isArray(skills) && skills.length) legacy.strengths = skills.map(unwrap).filter(Boolean).join('；');
  }
  if (!legacy.values) {
    const ranked = unwrap(values.rankedPriorities) || values.rankedPriorities;
    if (Array.isArray(ranked) && ranked.length) legacy.values = ranked.map(unwrap).filter(Boolean).join('、');
  }

  const rejects = [
    ...(Array.isArray(constraints.absoluteRejects) ? constraints.absoluteRejects : []),
    ...(Array.isArray(unwrap(constraints.hardConstraints)) ? unwrap(constraints.hardConstraints) : []),
  ]
    .map(unwrap)
    .filter(Boolean);

  if (rejects.length) {
    legacy.constraints = [...new Set([...(legacy.constraints || []), ...rejects.map(String)])];
    legacy.constraintsConfirmed = true;
  }

  return legacy;
}

export function heardTagsFromState(careerState, profile) {
  const tags = [];
  if (profile?.major) tags.push(profile.major);
  if (profile?.city) tags.push(profile.city);
  const a = careerState?.legacyAnswers || {};
  if (a.interests) tags.push('有投入与兴趣线索');
  if (a.strengths) tags.push('有能力线索');
  if (a.values) tags.push('有价值取向');
  if (a.constraintsConfirmed || (a.constraints && a.constraints.length)) tags.push('有硬约束');
  if (careerState?.careerIntent?.clearTargets?.length) tags.push('有明确目标');
  if (careerState?.readyForRecommendation) tags.push('可进入推荐');
  return tags;
}
