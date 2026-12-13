import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
const code = readFileSync(new URL('../site/usage.js',import.meta.url),'utf8');
const storageKey = 'ministry-usage-opt-in-v1';
const drain = () => new Promise(resolve=>setImmediate(resolve));
function browser({stored=null, online=true, consent=true}={}) {
  const calls=[];
  const button={}; const status={}; const menu={hidden:true};
  const l={}; const interval={};
  const e={'#usageToggle':button,'#usageStatus':status,'#usageMenuLink':menu,'#usagePrivacy':{showModal(){}}};
  const navigator={onLine:online};
  const ctx={
    window:{confirm:()=>consent,addEventListener:(name,fn)=>l[name]=fn},
    document:{hidden:false,querySelector:s=>e[s],addEventListener:(name,fn)=>l[name]=fn},
    navigator,localStorage:{getItem:k=>{assert.equal(k,storageKey);return stored;},setItem:(k,v)=>{assert.equal(k,storageKey);stored=v;},removeItem:k=>{assert.equal(k,storageKey);stored=null;}},
    fetch:async (url, opts)=>{calls.push([url,opts]);return url==='/api/usage/status'?{ok:true,json:async()=>({enabled:true})}:{status:204};},
    crypto:globalThis.crypto,AbortSignal,
    setInterval(fn){interval.tick=fn;}
  };
  runInNewContext(code,ctx);
  return {calls,button,status,menu,navigator,l,interval,stored:()=>stored, actions:()=>calls.filter(x=>x[0]==='/api/usage').map(x=>JSON.parse(x[1].body))};
}
test('default disabled, visible opt-in, and no activity when consent is dismissed', async () => {
  const b=browser({consent:false});
  await drain();
  assert.equal(b.menu.hidden,false); assert.equal(b.stored(),null);
  b.button.onclick(); await drain();
  assert.deepEqual(b.actions(),[]);
});
test('joins only after opt-in, sends no identity fields, and no duplicates in same day',async () => {
  const b=browser(); await drain();
  b.button.onclick(); await drain();
  assert.equal(b.actions().length,1);
  assert.match(b.actions()[0].id,/^[0-9a-f]{32}$/);
  assert.deepEqual(Object.keys(b.actions()[0]).sort(),['action','id']);
  await b.interval.tick(); assert.equal(b.actions().length,1);
  b.button.onclick(); await drain();
  assert.equal(b.actions()[1].action,'forget');
  assert.equal(b.actions()[1].id,b.actions()[0].id);
  assert.equal(b.stored(),null);
  await b.interval.tick(); assert.equal(b.actions().length,2);
});
test('offline opt-out never sends an active ping when connectivity resumes', async () => {
  const b=browser({online:false,stored:JSON.stringify({id:'d'.repeat(32),mode:'on'})});
  await drain(); b.button.onclick(); await drain();
  assert.deepEqual(b.actions(),[]);
  assert.match(b.status.textContent,/Sharing is off/);
  b.navigator.onLine=true;
  await b.l.online(); await drain();
  assert.deepEqual(b.actions().map(x=>x.action),['forget']);
  assert.equal(b.stored(),null);
});
