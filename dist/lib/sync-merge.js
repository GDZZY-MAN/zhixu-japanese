import { emptyState } from './scheduler.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = value => value === undefined ? undefined : structuredClone(value);
// Three-way merge preserves removals when the other device has not changed them.
function choose(base, local, remote, conflict = (a, b) => a) {
  if (same(local, remote) || same(base, remote)) return copy(local);
  if (same(base, local)) return copy(remote);
  return copy(conflict(local, remote));
}
function mapMerge(base = {}, local = {}, remote = {}, conflict) {
  const result = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const value = choose(base[key], local[key], remote[key], conflict);
    if (value !== undefined) result[key] = value;
  }
  return result;
}

export function compareRestores(local, remote) {
  const a = local.meta.restore, b = remote.meta.restore;
  return (a?.at ?? 0) - (b?.at ?? 0) || (a?.id ?? '').localeCompare(b?.id ?? '');
}

// Guest import is an explicit addition to the account, not an account restore.
export function mergeGuestState(previousImport, account, guest) {
  const alignHistory = state => {
    const aligned = copy(state);
    if (account.meta.restore) aligned.meta.restore = copy(account.meta.restore);
    else delete aligned.meta.restore;
    return aligned;
  };
  return mergeStates(alignHistory(previousImport), account, alignHistory(guest));
}

export function mergeStates(base = emptyState(), local, remote) {
  // Never merge records from before a restore back into the restored history.
  const restoreOrder = compareRestores(local, remote);
  if (restoreOrder) return copy(restoreOrder > 0 ? local : remote);
  if (compareRestores(base, local)) base = emptyState();
  const result = emptyState();
  result.settings = mapMerge(base.settings, local.settings, remote.settings);
  result.progress = mapMerge(base.progress, local.progress, remote.progress, (a, b) => {
    if (!a || !b) return a ?? b;
    if (a.lastReviewedAt !== b.lastReviewedAt) return a.lastReviewedAt > b.lastReviewedAt ? a : b;
    return a.reviews >= b.reviews ? a : b;
  });
  const favorites = new Set([...base.favorites, ...local.favorites, ...remote.favorites]);
  result.favorites = [...favorites].filter(id => choose(base.favorites.includes(id), local.favorites.includes(id), remote.favorites.includes(id))).sort();
  result.mistakes = {};
  for (const id of new Set([...Object.keys(base.mistakes), ...Object.keys(local.mistakes), ...Object.keys(remote.mistakes)])) {
    const dimensions = mapMerge(base.mistakes[id], local.mistakes[id], remote.mistakes[id], (a, b) => {
      if (!a || !b) return a ?? b;
      return a.lastAt >= b.lastAt ? a : b;
    });
    if (Object.keys(dimensions).length) result.mistakes[id] = dimensions;
  }
  result.activity = {};
  for (const day of new Set([...Object.keys(base.activity), ...Object.keys(local.activity), ...Object.keys(remote.activity)])) {
    const blank = { newIds: [], reviewIds: [], practiceCount: 0, correct: 0 };
    const b = base.activity[day] ?? blank, l = local.activity[day] ?? blank, r = remote.activity[day] ?? blank;
    const practiceCount = Math.max(l.practiceCount, r.practiceCount, l.practiceCount + r.practiceCount - b.practiceCount);
    result.activity[day] = {
      newIds: [...new Set([...l.newIds, ...r.newIds])], reviewIds: [...new Set([...l.reviewIds, ...r.reviewIds])],
      practiceCount, correct: Math.min(practiceCount, Math.max(l.correct, r.correct, l.correct + r.correct - b.correct)),
    };
  }
  result.session = choose(base.session, local.session, remote.session);
  // Task and target must not come from incompatible device snapshots.
  if (local.settings.dailyNew !== remote.settings.dailyNew) result.session = null;
  result.meta = { createdAt: Math.min(local.meta.createdAt, remote.meta.createdAt), lastBackupAt: Math.max(local.meta.lastBackupAt ?? 0, remote.meta.lastBackupAt ?? 0) || null };
  if (local.meta.restore) result.meta.restore = copy(local.meta.restore);
  return result;
}

export { same as statesEqual };
