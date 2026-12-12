export const CARD_TYPES = [
  { value: 'internship', label: '实习经历' },
  { value: 'work', label: '工作经历' },
  { value: 'project', label: '项目经历' },
  { value: 'campus', label: '校园经历' },
];

export const CARD_TYPE_LABEL = Object.fromEntries(CARD_TYPES.map((t) => [t.value, t.label]));

export function groupCards(cards = []) {
  return CARD_TYPES.map((t) => ({ ...t, cards: cards.filter((c) => c.type === t.value) })).filter(
    (group) => group.cards.length > 0,
  );
}

export function contactLine(profile = {}) {
  return [profile.phone, profile.email, profile.city].filter(Boolean).join(' ｜ ');
}

export function educationLine(profile = {}) {
  const period = [profile.eduStart, profile.eduEnd].filter(Boolean).join(' - ');
  return [profile.school, profile.major, profile.degree, period].filter(Boolean).join(' ｜ ');
}

export function skillLines(profile = {}) {
  return String(profile.skills || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function cardMeta(card) {
  return [card.organization, card.role].filter(Boolean).join(' ｜ ');
}
