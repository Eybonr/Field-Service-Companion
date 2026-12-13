import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout} from 'node:timers/promises';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createServer} from 'node:net';
import {join} from 'node:path';
import {test} from 'node:test';

const admin = 'a'.repeat(64);
const key = 'b'.repeat(64);

async function boot(t, enabled, persistedData) {
  const probe = createServer();
  const port = await new Promise(resolve => probe.listen(0,'127.0.0.1', () => resolve(probe.address().port)));
  await new Promise(resolve => probe.close(resolve));
  const origin = 'http://127.0.0.1:'+port;
  const data = persistedData || mkdtempSync(join(tmpdir(),'ministry-usage-int-'));
  const proc = spawn(process.execPath,['server/index.mjs'],{env:{...process.env,
    RAILWAY_VOLUME_MOUNT_PATH:'',DATA_DIR:data,PUBLIC_ORIGIN:origin,PORT:String(port),
    USAGE_ENABLED:String(enabled),USAGE_ADMIN_TOKEN:admin,USAGE_ID_KEY:key},stdio:['ignore','ignore','pipe']});
  let stderr = '';
  proc.stderr.setEncoding('utf8').on('data',chunk => {stderr += chunk;});
  t.after(async () => {
    if (proc.exitCode === null && proc.signalCode === null) {
      proc.kill('SIGTERM');
      await new Promise(resolve => proc.once('close',resolve));
    }
    if (!persistedData) rmSync(data,{force:true,recursive:true});
  });
  const fetchFrom = (url, options) => fetch(origin+url,options);
  for (let attempt=0;attempt<50;attempt++) {
    try { if ((await fetchFrom('/health')).ok) return {fetchFrom,origin}; } catch {}
    if (proc.exitCode !== null) throw new Error('App failed: '+stderr);
    await setTimeout(30);
  }
  throw new Error('App never started: '+stderr);
}

test('serves preserved public reminders and authenticated counts, tracks manual GETs only', async t => {
  const {fetchFrom,origin} = await boot(t,true);
  assert.equal((await fetchFrom('/api/reminders')).status,200);
  const root = await fetchFrom('/'); assert.equal(root.status,200);
  assert.match(await root.text(), /Usage privacy/);
  const sw = await fetchFrom('/sw.js'); assert.match(await sw.text(), /v11-optional-usage/);
  const page = await fetchFrom('/owner/usage');
  assert.equal(page.headers.get('cache-control'),'no-store');
  assert.match(await page.text(), /Android download requests/);
  assert.equal((await fetchFrom('/api/owner/usage')).status,401);
  assert.equal((await fetchFrom('/api/owner/usage',{headers:{Authorization:'Bearer '+key}})).status,401);
  const download = '/download/android';
  for (const options of [{method:'HEAD'},{headers:{'Sec-Purpose':'prefetch'}},{}]) {
    const r = await fetchFrom(download,{...options,redirect:'manual'});
    assert.equal(r.status,302);
    assert.equal(r.headers.get('cache-control'),'no-store');
    assert.equal(r.headers.get('location'),'https://github.com/Eybonr/Field-Service-Companion/raw/f5d8e0dbd403da779dae4e9c4e3ac6a6bec076f7/downloads/Ministry-Companion-2.4-Offline-Reminder-Test.apk');
  }
  const headers = {Origin:origin,'Content-Type':'application/json'};
  const ping = body => fetchFrom('/api/usage',{method:'POST',headers,body:JSON.stringify(body)});
  assert.equal((await ping({action:'active',id:'a'.repeat(32),email:'bad@example.org'})).status,400);
  assert.equal((await ping({action:'active',id:'a'.repeat(32)})).status,204);
  assert.equal((await ping({action:'active',id:'a'.repeat(32)})).status,204);
  const report = async () => (await fetchFrom('/api/owner/usage',{headers:{Authorization:'Bearer '+admin}})).json();
  const data = await report();
  assert.deepEqual([data.active7Days,data.active30Days,data.androidDownloadStarts],[1,1,1]);
  assert.equal((await ping({action:'forget',id:'a'.repeat(32)})).status,204);
  assert.equal((await report()).active30Days,0);
});
test('default-off preserves Android link and never enables analytics routes', async t => {
  const {fetchFrom} = await boot(t,false);
  assert.deepEqual(await (await fetchFrom('/api/usage/status')).json(),{enabled:false});
  assert.equal((await fetchFrom('/owner/usage')).status,404);
  assert.equal((await fetchFrom('/api/usage',{method:'POST'})).status,404);
  assert.equal((await fetchFrom('/download/android',{redirect:'manual'})).status,302);
});

test('Android heartbeat has an independent count, deduplication, and opt-out', async t => {
  const {fetchFrom,origin} = await boot(t,true);
  const headers = {Origin:origin,'Content-Type':'application/json'};
  const id = 'c'.repeat(32);
  const ping = (path,body) => fetchFrom(path,{method:'POST',headers,body:JSON.stringify({id,...body})});
  assert.equal((await ping('/api/usage',{action:'active'})).status,204);
  assert.equal((await ping('/api/usage/android',{action:'active',platform:'web'})).status,400);
  assert.equal((await ping('/api/usage/android',{action:'active'})).status,204);
  assert.equal((await ping('/api/usage/android',{action:'active'})).status,204);
  const report = async () => (await fetchFrom('/api/owner/usage',{headers:{Authorization:'Bearer '+admin}})).json();
  let data=await report();
  assert.deepEqual([data.webActive7Days,data.androidActive7Days,data.active7Days],[1,1,2]);
  assert.equal((await ping('/api/usage/android',{action:'forget'})).status,204);
  data=await report();
  assert.deepEqual([data.webActive30Days,data.androidActive30Days,data.active30Days],[1,0,1]);
});
