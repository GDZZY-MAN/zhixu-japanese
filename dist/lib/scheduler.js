export const INTERVAL_DAYS = Object.freeze([1, 3, 7, 14, 30, 60]);
export const DAY_MS = 86_400_000;
export const LEVELS = Object.freeze(['n5', 'n4', 'n3', 'n2', 'n1']);
export const isExam = value => LEVELS.includes(value);
export const DEFAULT_SETTINGS = Object.freeze({ exam: 'n5', dailyNew: 20, showKana: true, autoAudio: false });
export const validDailyNew = value => Number.isInteger(value) && value >= 0 && value <= 1000;
export function setDailyNew(state, value) {
  if (!validDailyNew(value)) throw new Error('每天的新词数量请设置为 0～1000 的整数。');
  if (state.settings.dailyNew !== value) state.session = null;
  state.settings.dailyNew = value;
}
export function migrateState(state) {
  if (!isExam(state.settings.exam)) { state.settings.exam = 'n5'; state.session = null; }
  if (state.session && !isExam(state.session.exam)) state.session = null;
  return state;
}

export function dayKey(time = Date.now()) {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function emptyState(now = Date.now()) {
  return {
    settings: { ...DEFAULT_SETTINGS }, progress: {}, favorites: [], mistakes: {}, activity: {}, session: null,
    meta: { createdAt: now, lastBackupAt: null },
  };
}

export function eligibleWords(words, exam) {
  return words.filter(word => word.levels?.includes(exam) || word.jlpt === exam);
}

export function getActivity(state, now = Date.now()) {
  return state.activity[dayKey(now)] ?? { newIds: [], reviewIds: [], practiceCount: 0, correct: 0 };
}

export function activityForWrite(state, now) {
  return state.activity[dayKey(now)] ??= { newIds: [], reviewIds: [], practiceCount: 0, correct: 0 };
}

function remainingNew(state, words, now) {
  const knownIds = new Set(words.map(word => word.id));
  const learnedToday = getActivity(state, now).newIds.filter(id => knownIds.has(id)).length;
  return Math.max(0, state.settings.dailyNew - learnedToday);
}

// A resumed or already open task must respect settings and work synced elsewhere.
export function reconcileSession(state, words, now = Date.now()) {
  const session = state.session;
  if (!session || session.cursor >= session.ids.length) return session;
  if (session.exam !== state.settings.exam) return state.session = null;
  let remaining = remainingNew(state, words, now);
  const pending = session.ids.slice(session.cursor).filter(id => {
    if (state.progress[id]) return true;
    if (remaining <= 0) return false;
    remaining -= 1;
    return true;
  });
  if (!pending.length) return state.session = null;
  if (pending[0] !== session.ids[session.cursor]) session.revealed = false;
  session.ids = [...session.ids.slice(0, session.cursor), ...pending];
  return session;
}

export function buildQueue(state, words, now = Date.now()) {
  const eligible = eligibleWords(words, state.settings.exam);
  const due = eligible.filter(word => state.progress[word.id]?.dueAt <= now)
    .sort((a, b) => state.progress[a.id].dueAt - state.progress[b.id].dueAt);
  const fresh = eligible.filter(word => !state.progress[word.id]).slice(0, remainingNew(state, words, now));
  return [...due, ...fresh].map(word => word.id);
}

export function gradeWord(state, id, rating, now = Date.now()) {
  if (!['forget', 'fuzzy', 'remember'].includes(rating)) throw new Error('未知的复习反馈');
  const previous = state.progress[id];
  const record = previous ? { ...previous } : { stage: -1, learnedAt: now, reviews: 0, lapses: 0 };
  if (rating === 'forget') {
    record.stage = -1;
    record.dueAt = now + 10 * 60_000;
    record.lapses += 1;
  } else if (rating === 'fuzzy') {
    record.dueAt = now + DAY_MS;
  } else {
    record.stage = Math.min(record.stage + 1, INTERVAL_DAYS.length - 1);
    record.dueAt = now + INTERVAL_DAYS[record.stage] * DAY_MS;
  }
  record.lastRating = rating;
  record.lastReviewedAt = now;
  record.reviews += 1;
  state.progress[id] = record;
  const activity = activityForWrite(state, now);
  const ids = previous ? activity.reviewIds : activity.newIds;
  if (!ids.includes(id)) ids.push(id);
  return record;
}

export function statsFor(state, words, now = Date.now()) {
  const eligible = eligibleWords(words, state.settings.exam);
  const activity = getActivity(state, now);
  const validIds = new Set(eligible.map(word => word.id));
  const allIds = new Set(words.map(word => word.id));
  const studied = eligible.filter(word => state.progress[word.id]);
  const due = studied.filter(word => state.progress[word.id].dueAt <= now);
  return {
    total: eligible.length, learned: studied.length, due: due.length,
    newToday: activity.newIds.filter(id => allIds.has(id)).length,
    reviewToday: activity.reviewIds.filter(id => allIds.has(id)).length,
    practiceToday: activity.practiceCount,
    weak: Object.entries(state.mistakes).filter(([id, dimensions]) => validIds.has(id) && Object.keys(dimensions).length).length,
    favorites: state.favorites.filter(id => validIds.has(id)).length,
  };
}

export function streakDays(state, now = Date.now()) {
  const cursor = new Date(now);
  const hasActivity = key => {
    const activity = state.activity[key];
    return Boolean(activity && (activity.newIds.length || activity.reviewIds.length || activity.practiceCount));
  };
  if (!hasActivity(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (hasActivity(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function startSession(state, words, now = Date.now()) {
  reconcileSession(state, words, now);
  if (state.session && state.session.cursor < state.session.ids.length && state.session.exam === state.settings.exam) return state.session;
  const ids = buildQueue(state, words, now);
  if (!ids.length) return state.session = null;
  return state.session = { exam: state.settings.exam, ids, cursor: 0, revealed: false, startedAt: now };
}

export function recordPractice(state, id, mode, correct, { weakOnly = false, now = Date.now() } = {}) {
  const dimension = ['reading', 'spelling'].includes(mode) ? 'reading' : mode;
  if (!['reading', 'meaning', 'listening'].includes(dimension)) throw new Error('未知的练习类型');
  const activity = activityForWrite(state, now);
  activity.practiceCount += 1;
  if (correct) {
    activity.correct += 1;
    if (weakOnly && state.mistakes[id]) {
      delete state.mistakes[id][dimension];
      if (!Object.keys(state.mistakes[id]).length) delete state.mistakes[id];
    }
  } else {
    const dimensions = state.mistakes[id] ??= {};
    dimensions[dimension] = { count: (dimensions[dimension]?.count ?? 0) + 1, lastAt: now };
  }
}
