import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createUsage } from '../server/usage.mjs';

const day = 86400000;
const origin = 'https://example.org';
const adminToken = 'a'.repeat(64);
const idKey = 'b'.repeat(64);
const id1 = '1'.repeat(32);
const id2 = '2'.repeat(32);
const id3 = '3'.repeat(32);
function environment(t, options = {}) {
  const temp = mkdtempSync(join(tmpdir(),'test-usage-'));
  const path = join(temp, 'usage.sqlite');
  let now = 100 * day;
  const usage = createUsage({ path, origin, adminToken, idKey, clock: () => now, ...options });
  t.after(() => { usage.close(); rmSync(temp, {recursive:true, force:true}); });
  return { usage, path, forward(days) { now += day * days; } };
}
function submit(id, action = 'active', from = origin, extras = {}) {
  return new Request(origin + '/api/usage', {
    method:'POST', headers:{ origin:from, 'content-type':'application/json' },
    body: JSON.stringify({ id, action, ...extras })
  });
}
function ask(usage, token = adminToken) {
  return usage.stats(new Request(origin+'/api/owner/usage', { headers:token ? {authorization:'Bearer ' + token} : {} }));
}
test('auth is required, content is not cached, rejects extra details and cross-origin signals', async t => {
  const {usage} = environment(t);
  assert.equal(ask(usage,'').status,401);
  assert.equal(ask(usage,idKey).status,401);
  assert.equal(ask(usage).headers.get('cache-control'),'no-store');
  assert.equal((await usage.ping(submit(id1,'active','https://other.example'))).status,403);
  assert.equal((await usage.ping(submit(id1,'active',origin,{name:'no'}))).status,400);
  assert.equal((await usage.ping(submit('not an id'))).status,400);
  assert.equal((await ask(usage).json()).active30Days,0);
});
test('counts installations once, separates downloads, and removes opted-out and expired rows', async t => {
  const {usage,path,forward} = environment(t);
  assert.equal((await usage.ping(submit(id1))).status,204);
  assert.equal((await usage.ping(submit(id1))).status,204);
  usage.recordDownload();
  usage.recordDownload();
  forward(3);
  assert.equal((await usage.ping(submit(id2))).status,204);
  forward(4);
  let counts = await ask(usage).json();
  assert.deepEqual([counts.active7Days, counts.active30Days, counts.androidDownloadStarts], [1,2,2]);
  assert.equal((await usage.ping(submit(id2,'forget'))).status,204);
  const db = new DatabaseSync(path, {readOnly:true});
  t.after(() => db.close());
  const [record] = db.prepare('SELECT id,last_day FROM active_installs').all();
  assert.match(record.id, /^[a-f0-9]{64}$/);
  assert.notEqual(record.id,id1);
  forward(23);
  counts = await ask(usage).json();
  assert.deepEqual([counts.active7Days, counts.active30Days, counts.androidDownloadStarts], [0,0,2]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM active_installs').get().n,0);
});
test('bounds daily distinct writes without blocking opt-out', async t => {
  const { usage, forward } = environment(t,{ dailyLimit:1 });
  assert.equal((await usage.ping(submit(id1))).status,204);
  assert.equal((await usage.ping(submit(id1))).status,204);
  assert.equal((await usage.ping(submit(id2))).status,429);
  assert.equal((await usage.ping(submit(id1,'forget'))).status,204);
  forward(1);
  assert.equal((await usage.ping(submit(id3))).status,204);
  assert.equal((await ask(usage).json()).active7Days,1);
});

test('preserves existing web rows and allows Android rows with same raw code', async t => {
  const temp = mkdtempSync(join(tmpdir(),'usage-legacy-'));
  const path = join(temp,'usage.sqlite');
  const old = new DatabaseSync(path);
  old.exec("CREATE TABLE active_installs (id TEXT PRIMARY KEY, last_day INTEGER NOT NULL) WITHOUT ROWID");
  old.prepare('INSERT INTO active_installs VALUES(?,?)').run('legacy',100);
  old.close();
  const usage = createUsage({ path, origin, adminToken, idKey, clock:() => 100*day });
  t.after(() => { usage.close(); rmSync(temp,{force:true,recursive:true}); });
  let stats = await ask(usage).json();
  assert.deepEqual([stats.active7Days, stats.webActive7Days, stats.androidActive7Days],[1,1,0]);
  assert.equal((await usage.ping(submit(id1))).status,204);
  assert.equal((await usage.pingAndroid(submit(id1))).status,204);
  stats = await ask(usage).json();
  assert.deepEqual([stats.active7Days, stats.webActive7Days, stats.androidActive7Days],[3,2,1]);
});
