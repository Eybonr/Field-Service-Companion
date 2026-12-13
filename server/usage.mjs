import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const DAY_MS = 86400000;
const KEY = /^[0-9a-f]{64}$/i;
const ID = /^[0-9a-f]{32}$/;
const noStore = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const response = (status, extra = {}) => new Response(null, { status, headers: { ...noStore, ...extra } });
const digest = value => createHash('sha256').update(value).digest();

export function createUsage({ path, origin, adminToken, idKey, clock = Date.now, dailyLimit = 25000 }) {
  if (!KEY.test(adminToken ?? '') || !KEY.test(idKey ?? '') || adminToken === idKey) {
    throw new Error('Set distinct random 64-hex USAGE_ADMIN_TOKEN and USAGE_ID_KEY values.');
  }
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS active_installs (id TEXT PRIMARY KEY, last_day INTEGER NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS active_installs_day ON active_installs(last_day);
    CREATE TABLE IF NOT EXISTS usage_daily_budget (day INTEGER PRIMARY KEY, hits INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS android_download_count (singleton INTEGER PRIMARY KEY CHECK(singleton=1), total INTEGER NOT NULL);`);
  // Existing rows were web-only. Retain their original identifiers and counted days.
  if (!db.prepare('PRAGMA table_info(active_installs)').all().some(column => column.name === 'platform')) {
    db.exec("ALTER TABLE active_installs ADD COLUMN platform TEXT NOT NULL DEFAULT 'web' CHECK(platform IN ('web','android'))");
  }
  const countPlatform = db.prepare('SELECT count(*) AS n FROM active_installs WHERE platform = ? AND last_day >= ?');
  const pruneIds = db.prepare('DELETE FROM active_installs WHERE last_day < ?');
  const pruneBudget = db.prepare('DELETE FROM usage_daily_budget WHERE day < ?');
  const find = db.prepare('SELECT last_day FROM active_installs WHERE id = ?');
  const remove = db.prepare('DELETE FROM active_installs WHERE id = ?');
  const budget = db.prepare('SELECT hits FROM usage_daily_budget WHERE day = ?');
  const bump = db.prepare('INSERT INTO usage_daily_budget(day,hits) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET hits=hits+1');
  const save = db.prepare('INSERT INTO active_installs(id,last_day,platform) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET last_day=excluded.last_day');
  const count = db.prepare('SELECT count(*) AS n FROM active_installs WHERE last_day >= ?');
  const readDownloads = db.prepare('SELECT total FROM android_download_count WHERE singleton=1');
  const addDownload = db.prepare('INSERT INTO android_download_count(singleton,total) VALUES(1,1) ON CONFLICT(singleton) DO UPDATE SET total=total+1');
  const today = () => Math.floor(clock() / DAY_MS);
  let prunedOn;
  function prune() {
    const day = today();
    if (day === prunedOn) return;
    pruneIds.run(day - 29);
    pruneBudget.run(day);
    prunedOn = day;
  }
  prune();
  const pruneTimer = setInterval(prune, 60 * 60 * 1000);
  pruneTimer.unref?.();
  const adminDigest = digest(adminToken);
  async function ping(req, platform) {
      if (req.method !== 'POST' || req.headers.get('origin') !== origin) return response(403);
      if ((req.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase() !== 'application/json') return response(415);
      const raw = await req.text();
      if (raw.length > 128) return response(413);
      let payload;
      try { payload = JSON.parse(raw); } catch { return response(400); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        Object.keys(payload).length !== 2 || typeof payload.id !== 'string' ||
        !ID.test(payload.id) || !['active', 'forget'].includes(payload.action)) return response(400);
      prune();
      const source = platform === 'android' ? 'android:' + payload.id : payload.id;
      const id = createHmac('sha256', Buffer.from(idKey, 'hex')).update(source).digest('hex');
      if (payload.action === 'forget') { remove.run(id); return response(204); }
      const day = today();
      const previous = find.get(id);
      if (previous?.last_day === day) return response(204);
      db.exec('BEGIN IMMEDIATE');
      try {
        if ((budget.get(day)?.hits ?? 0) >= dailyLimit) {
          db.exec('ROLLBACK');
          return response(429, { 'Retry-After': String(Math.max(1, Math.ceil(((day + 1) * DAY_MS - clock()) / 1000))) });
        }
        save.run(id, day, platform);
        bump.run(day);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return response(204);
  }
  return {
    ping(req) { return ping(req, 'web'); },
    pingAndroid(req) { return ping(req, 'android'); },
    stats(req) {
      const auth = req.headers.get('authorization') ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!KEY.test(token) || !timingSafeEqual(digest(token), adminDigest)) return response(401);
      prune();
      const day = today();
      return Response.json({
        active7Days: count.get(day - 6).n,
        active30Days: count.get(day - 29).n,
        androidActive7Days: countPlatform.get('android', day - 6).n,
        androidActive30Days: countPlatform.get('android', day - 29).n,
        webActive7Days: countPlatform.get('web', day - 6).n,
        webActive30Days: countPlatform.get('web', day - 29).n,
        androidDownloadStarts: readDownloads.get()?.total ?? 0,
        basis: 'Opted-in active installations, based on UTC calendar days'
      }, { headers: noStore });
    },
    recordDownload() { addDownload.run(); },
    close() { clearInterval(pruneTimer); db.close(); }
  };
}
