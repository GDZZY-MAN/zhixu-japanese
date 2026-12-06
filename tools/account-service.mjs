import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scrypt, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { emptyState } from '../dist/lib/scheduler.js';
import { validateBackup } from '../dist/lib/backup.js';
import { compareRestores } from '../dist/lib/sync-merge.js';

const derive = promisify(scrypt);
const hash = value => createHash('sha256').update(value).digest('hex');
const MAX_BODY = 8 * 1024 * 1024;
const expiresIn = 30 * 86400_000;
class APIError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function createAccountService({ dbPath, publicOrigin, preview = true } = {}) {
  const expectedOrigin = publicOrigin ? new URL(publicOrigin).origin : null;
  if (expectedOrigin && !expectedOrigin.startsWith('https://')) throw new Error('公开账号服务必须配置 HTTPS 来源。');
  const COOKIE = expectedOrigin ? '__Host-zhixu_session' : 'zhixu_preview_session';
  if (dbPath !== ':memory:') mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS learning (user_id TEXT PRIMARY KEY REFERENCES users(id), revision INTEGER NOT NULL, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_receipts (user_id TEXT NOT NULL REFERENCES users(id), operation_id TEXT NOT NULL, request_hash TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(user_id, operation_id));`);
  const attempts = new Map();
  let hashing = 0;
  async function passwordHash(password, salt) {
    if (hashing >= 4) throw new APIError(429, '请求较多，请稍后重试。');
    hashing++;
    try { return await derive(password, salt, 64); } finally { hashing--; }
  }
  function reply(res, status, body, headers = {}) {
    const data = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': Buffer.byteLength(data), ...headers });
    res.end(data);
  }
  async function readJSON(req) {
    if (req.headers['x-zhixu-client'] !== '1' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new APIError(403, '请求来源验证失败，请刷新页面。');
    const origin = req.headers.origin;
    if (origin && origin !== (expectedOrigin ?? `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`)) throw new APIError(403, '不允许跨站请求。');
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new APIError(403, '不允许跨站请求。');
    let size = 0; const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new APIError(413, '学习记录过大，请先导出备份。');
      chunks.push(chunk);
    }
    try {
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      return value;
    } catch { throw new APIError(400, '请求格式有误。'); }
  }
  function tokenFor(req) {
    const token = (req.headers.cookie ?? '').split(';').map(s => s.trim()).find(s => s.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    return /^[a-f0-9]{64}$/.test(token ?? '') ? token : '';
  }
  function userFor(req) {
    return db.prepare('SELECT users.id, users.username FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?').get(hash(tokenFor(req)), Date.now()) ?? null;
  }
  function sessionCookie(req, token, maxAge) {
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${expectedOrigin || req.socket.encrypted ? '; Secure' : ''}`;
  }
  async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/session' && req.method === 'GET') return reply(res, 200, { accountsEnabled: true, accountPreview: preview, user: userFor(req) });
      if (['/api/register', '/api/login'].includes(url.pathname) && req.method === 'POST') {
        const body = await readJSON(req);
        // In production only the loopback Nginx proxy can reach this listener;
        // Nginx overwrites X-Real-IP rather than trusting client-forwarded values.
        const ip = expectedOrigin && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ? req.headers['x-real-ip'] ?? req.socket.remoteAddress : req.socket.remoteAddress ?? 'local', now = Date.now();
        for (const [key, item] of attempts) if (item.until < now) attempts.delete(key);
        const rate = attempts.get(ip) ?? { count: 0, until: now + 60_000 };
        if (++rate.count > 15 || attempts.size > 5000) throw new APIError(429, '尝试次数较多，请一分钟后重试。');
        attempts.set(ip, rate);
        const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
        if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new APIError(400, '用户名需为 3～24 位字母、数字或下划线。');
        if (typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 128) throw new APIError(400, '密码需为 10～128 个字符。');
        let user;
        if (url.pathname === '/api/register') {
          const salt = randomBytes(16).toString('hex'), password = await passwordHash(body.password, salt);
          user = { id: randomUUID(), username };
          db.exec('BEGIN IMMEDIATE');
          try {
            db.prepare('INSERT INTO users VALUES (?,?,?,?)').run(user.id, username, salt, password.toString('hex'));
            db.prepare('INSERT INTO learning VALUES (?,0,?)').run(user.id, JSON.stringify(emptyState()));
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            if (db.prepare('SELECT id FROM users WHERE username=?').get(username)) throw new APIError(409, '这个用户名已被使用。');
            throw error;
          }
        } else {
          const stored = db.prepare('SELECT * FROM users WHERE username=?').get(username);
          const password = await passwordHash(body.password, stored?.salt ?? 'zhixu-unknown-account');
          if (!stored || !timingSafeEqual(password, Buffer.from(stored.password_hash, 'hex'))) throw new APIError(401, '用户名或密码不正确。');
          user = { id: stored.id, username: stored.username };
        }
        const token = randomBytes(32).toString('hex');
        db.prepare('DELETE FROM sessions WHERE expires_at<=? OR token_hash=?').run(now, hash(tokenFor(req)));
        db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(token), user.id, now + expiresIn);
        return reply(res, 200, { user }, { 'Set-Cookie': sessionCookie(req, token, expiresIn / 1000) });
      }
      const user = userFor(req);
      if (!user) throw new APIError(401, '登录已过期，请重新登录；本机学习记录仍然保留。');
      if (url.pathname === '/api/logout' && req.method === 'POST') {
        const body = await readJSON(req);
        if (body.userId !== user.id) throw new APIError(409, '账号已在其他窗口切换，请刷新。');
        db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(tokenFor(req)));
        return reply(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
      }
      if (url.pathname === '/api/sync' && req.method === 'GET') {
        const row = db.prepare('SELECT * FROM learning WHERE user_id=?').get(user.id);
        return reply(res, 200, { user, revision: row.revision, state: JSON.parse(row.state) });
      }
      if (url.pathname === '/api/sync' && req.method === 'PUT') {
        const body = await readJSON(req);
        if (body.userId !== user.id) throw new APIError(409, '账号已切换，同步已停止。');
        if (typeof body.operationId !== 'string' || !/^[a-f0-9-]{36}$/.test(body.operationId)) throw new APIError(400, '同步操作编号有误。');
        if (!Number.isSafeInteger(body.revision) || body.revision < 0 || body.revision >= Number.MAX_SAFE_INTEGER) throw new APIError(400, '同步版本有误。');
        let state;
        try { state = validateBackup({ app: 'kotoba-jlpt', schemaVersion: 1, exportedAt: new Date().toISOString(), state: body.state }).state; }
        catch { throw new APIError(400, '学习记录格式有误，服务端记录未改变。'); }
        const serialized = JSON.stringify(state), requestHash = hash(JSON.stringify([body.revision, state]));
        const receipt = db.prepare('SELECT * FROM sync_receipts WHERE user_id=? AND operation_id=?').get(user.id, body.operationId);
        if (receipt) {
          if (receipt.request_hash !== requestHash) throw new APIError(400, '同步操作编号重复，请重试。');
          return reply(res, 200, { revision: receipt.revision, state });
        }
        db.exec('BEGIN IMMEDIATE');
        try {
          const current = JSON.parse(db.prepare('SELECT state FROM learning WHERE user_id=?').get(user.id).state);
          if (compareRestores(state, current) < 0) throw new APIError(409, '账号已恢复备份，请刷新应用后重新同步。');
          const result = db.prepare('UPDATE learning SET revision=revision+1,state=? WHERE user_id=? AND revision=?').run(serialized, user.id, body.revision);
          if (!result.changes) throw new APIError(409, '其他设备刚刚同步，正在重新合并。');
          // Keep compact receipts so a very old lost acknowledgement is still
          // replayable. Full learning snapshots are not duplicated in the journal.
          db.prepare('INSERT INTO sync_receipts VALUES (?,?,?,?)').run(user.id, body.operationId, requestHash, body.revision + 1);
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        return reply(res, 200, { revision: body.revision + 1, state });
      }
      throw new APIError(404, '接口不存在。');
    } catch (error) {
      if (!res.headersSent && !res.destroyed) reply(res, error.status ?? 500, { error: error.status ? error.message : '账号服务暂时不可用，请稍后重试。' });
    }
  }
  return { handler, close: () => db.close() };
}
