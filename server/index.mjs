import express from 'express';
import {join} from 'node:path';
import {createUsage} from './usage.mjs';
import {fileURLToPath} from 'node:url';
import reminders from './reminders.mjs';
import research from './research.mjs';
import sendDue from './send-reminders.mjs';

const app = express();
const port = Number(process.env.PORT || 3000);
const origin = process.env.PUBLIC_ORIGIN || (process.env.RAILWAY_PUBLIC_DOMAIN
  ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : 'http://localhost:' + port);
app.disable('x-powered-by');
app.get('/health', (_req,res) => res.type('text').send('OK'));
const usageEnabled = process.env.USAGE_ENABLED === 'true';
const usage = usageEnabled ? createUsage({
  path: join(process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR, 'usage.sqlite'),
  origin, adminToken: process.env.USAGE_ADMIN_TOKEN, idKey: process.env.USAGE_ID_KEY
}) : null;
app.get('/api/usage/status', (_req,res) => res.set('Cache-Control','no-store').json({enabled:Boolean(usage)}));
const androidDownload = 'https://github.com/Eybonr/Field-Service-Companion/raw/f5d8e0dbd403da779dae4e9c4e3ac6a6bec076f7/downloads/Ministry-Companion-2.4-Offline-Reminder-Test.apk';
function downloadAndroid(req, res) {
  if (req.method === 'GET' && !/prefetch|prerender/i.test([req.get('sec-purpose'), req.get('purpose')].join(' '))) {
    try { usage?.recordDownload(); } catch { console.error('Download counter could not save.'); }
  }
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}).redirect(302, androidDownload);
}
// Explicitly register HEAD before GET so link checks never increment the counter.
app.head('/download/android', downloadAndroid);
app.get('/download/android', downloadAndroid);
if (usage) {
  // Keep the tiny anonymous ping payload separate from reminder API bodies.
  app.post('/api/usage', express.text({type:() => true, limit:'256b'}), route(usage.ping));
  app.post('/api/usage/android', express.text({type:() => true, limit:'256b'}), route(usage.pingAndroid));
  app.get('/api/owner/usage', route(usage.stats));
  app.get(['/owner/usage','/owner/usage-script.js'], (req,res) => {
    const file = req.path.endsWith('.js') ? './usage-dashboard.js' : './usage-dashboard.html';
    res.set({
      'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
      'X-Robots-Tag':'noindex, nofollow',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    }).sendFile(fileURLToPath(new URL(file,import.meta.url)));
  });
}
app.use('/api', express.text({type:() => true,limit:'100kb'}));
function route(handler) {
  return async (req,res) => {
    const url = new URL(origin);
    const incoming = new URL(req.originalUrl, origin);
    url.pathname = incoming.pathname;
    url.search = incoming.search;
    const headers = new Headers();
    for (const name of ['authorization','content-type','origin']) {
      if (req.get(name)) headers.set(name,req.get(name));
    }
    const request = new Request(url,{method:req.method,headers,body:req.method==='POST' ? req.body : undefined});
    const result = await handler(request);
    res.status(result.status);
    result.headers.forEach((value,key) => res.set(key,value));
    res.send(await result.text());
  };
}
app.get('/api/research',route(research));
app.get('/api/reminders',route(reminders));
app.post('/api/reminders',route(reminders));
app.use(express.static(fileURLToPath(new URL('../site/',import.meta.url)),{
  setHeaders(res,path) {
    if (path.endsWith('/sw.js') || path.endsWith('/index.html')) res.set('Cache-Control','no-cache');
    if (path.endsWith('.webmanifest')) res.type('application/manifest+json');
  }
}));
let running = false;
async function tick() {
  if (running) return;
  running = true;
  try { await sendDue(origin); }
  catch { console.error('Reminder scheduler will retry.'); }
  finally { running = false; }
}
app.listen(port,'0.0.0.0',() => { void tick(); setInterval(tick,30000); });
