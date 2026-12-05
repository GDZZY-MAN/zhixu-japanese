import { mergeStates, statesEqual } from './sync-merge.js';
import { syncSnapshot, saveSyncedState, syncOutbox } from './storage.js';

export async function accountRequest(path, body, method = body === undefined ? 'GET' : 'POST') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`/api/${path}`, {
      method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-Zhixu-Client': '1' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error ?? '暂时无法连接账号服务，请稍后重试。本机记录仍然保留。');
      error.status = response.status; throw error;
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('连接超时，记录已保存在本机，稍后可重试同步。');
    if (error instanceof TypeError) throw new Error('暂时无法连接账号服务，记录已保存在本机。');
    throw error;
  } finally { clearTimeout(timer); }
}

export async function syncAccount(profileId) {
  for (let attempt = 0; attempt < 4; attempt++) {
    // Persist the exact upload before sending. A dropped acknowledgement can be
    // replayed after refresh without counting the same practice twice.
    let pending = await syncOutbox(profileId);
    if (pending) {
      try {
        const uploaded = await accountRequest('sync', { userId: profileId, revision: pending.revision, state: pending.state, operationId: pending.operationId }, 'PUT');
        await saveSyncedState(pending.snapshot, uploaded.state, uploaded.revision, pending.operationId);
      } catch (error) {
        if (error.status !== 409) throw error;
        await syncOutbox(profileId, null, pending.operationId);
      }
      continue;
    }
    const snapshot = await syncSnapshot(profileId);
    const remote = await accountRequest('sync');
    if (remote.user?.id !== profileId) throw new Error('登录账号与本机记录不一致，请重新登录。');
    if (snapshot.revision > remote.revision) throw new Error('服务端版本发生回退，请先导出备份再联系维护者。');
    const merged = mergeStates(snapshot.base, snapshot.state, remote.state);
    let uploaded = { state: remote.state, revision: remote.revision };
    if (!statesEqual(merged, remote.state)) {
      pending = await syncOutbox(profileId, { operationId: crypto.randomUUID(), snapshot, revision: remote.revision, state: merged });
      try { uploaded = await accountRequest('sync', { userId: profileId, revision: pending.revision, state: pending.state, operationId: pending.operationId }, 'PUT'); }
      catch (error) { if (error.status === 409) { await syncOutbox(profileId, null, pending.operationId); continue; } throw error; }
    }
    await saveSyncedState(pending?.snapshot ?? snapshot, uploaded.state, uploaded.revision, pending?.operationId);
    const latest = await syncSnapshot(profileId);
    return { lastSyncAt: latest.lastSyncAt, pending: !statesEqual(latest.state, latest.base) };
  }
  throw new Error('其他设备正在同步，本机记录已保留，请稍后重试。');
}
