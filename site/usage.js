(() => {
  const button = document.querySelector('#usageToggle');
  const status = document.querySelector('#usageStatus');
  const menu = document.querySelector('#usageMenuLink');
  const dialog = document.querySelector('#usagePrivacy');
  if (!button || !status || !menu || !dialog) return;
  menu.onclick = () => dialog.showModal();
  // The disabled deployment exposes no opt-in to new users.
  fetch('/api/usage/status', {credentials:'omit', cache:'no-store'})
    .then(r => r.ok ? r.json() : null)
    .then(s => { if (s?.enabled === true) menu.hidden = false; }).catch(() => {});
  const key = 'ministry-usage-opt-in-v1';
  let busy = false;
  let state = {};
  let storageOk = true;
  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '{}');
      return value && /^[0-9a-f]{32}$/.test(value.id ?? '') && ['on', 'forget'].includes(value.mode) ? value : {};
    } catch { storageOk = false; return {}; }
  }
  function put(value) {
    try {
      if (value.id) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
      state = value;
      return true;
    } catch { storageOk = false; return false; }
  }
  function render() {
    button.disabled = busy || !storageOk;
    button.textContent = state.mode === 'on' ? 'Stop sharing' : 'Share usage count';
    status.textContent = !storageOk ? 'This browser cannot save your preference. Sharing is off.' :
      state.mode === 'on' ? 'Sharing is on.' :
      state.mode === 'forget' ? 'Sharing is off. Removal will retry when the app is online.' : 'Sharing is off.';
  }
  function randomId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
  }
  const utcDay = () => new Date().toISOString().slice(0, 10);
  let retryAfter = 0;
  async function sync() {
    if (busy || !storageOk || !state.id || !navigator.onLine || document.hidden || Date.now() < retryAfter) return;
    const snapshot = state;
    const day = utcDay();
    if (snapshot.mode === 'on' && snapshot.sent === day) return;
    busy = true;
    render();
    try {
      const result = await fetch('/api/usage', {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: snapshot.mode === 'on' ? 'active' : 'forget', id: snapshot.id }),
        signal: AbortSignal.timeout(10000)
      });
      if (result.status === 204) {
        const current = read();
        if (current.id === snapshot.id && current.mode === snapshot.mode) {
          put(snapshot.mode === 'on' ? { ...snapshot, sent: day } : {});
        } else state = current;
      } else retryAfter = Date.now() + 60000;
    } catch { retryAfter = Date.now() + 60000; }
    finally { busy = false; render(); }
  }
  state = read();
  if (state.id) menu.hidden = false;
  button.onclick = () => {
    state = read();
    if (!storageOk) return render();
    if (state.mode === 'on') {
      retryAfter = 0;
      if (!put({ id: state.id, mode: 'forget' })) return render();
    } else {
      if (!window.confirm('Share an anonymous installation count? The app will send a random code while you’re online, at most once a day. No names, visits, studies, searches or notes are sent. You can stop sharing at any time.')) return;
      retryAfter = 0;
      if (!put({ id: state.id || randomId(), mode: 'on' })) return render();
    }
    render();
    void sync();
  };
  window.addEventListener('online', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) { state = read(); render(); void sync(); }
  });
  setInterval(sync, 60000);
  render();
  void sync();
})();
