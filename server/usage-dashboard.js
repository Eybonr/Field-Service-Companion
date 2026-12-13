(() => {
  const form = document.getElementById('access');
  const input = document.getElementById('token');
  const status = document.getElementById('status');
  const groups = {
    androidWeek:'androidActive7Days', androidMonth:'androidActive30Days',
    webWeek:'webActive7Days', webMonth:'webActive30Days'
  };
  const counters = Object.entries(groups).map(([id,key]) => [document.getElementById(id),key]);
  const downloads = document.getElementById('downloads');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    for (const [el] of counters) el.textContent = '—';
    downloads.textContent = '—';
    const token = input.value.trim();
    input.value = '';
    form.querySelector('button').disabled = true;
    try {
      if (!/^[0-9a-f]{64}$/i.test(token)) throw new Error('Enter the owner access token from your server settings.');
      const r = await fetch('/api/owner/usage', {
        credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(10000)
      });
      if (r.status === 401) throw new Error('That owner access token wasn’t accepted.');
      if (!r.ok) throw new Error('The usage service isn’t available.');
      const counts = await r.json();
      for (const [el,key] of counters) el.textContent = counts[key].toLocaleString();
      downloads.textContent = counts.androidDownloadStarts.toLocaleString();
      status.textContent = 'Updated. Date ranges use UTC.';
    } catch (error) { status.textContent = error instanceof TypeError ? 'Could not reach the usage service.' : error.message; }
    finally { form.querySelector('button').disabled = false; }
  });
})();
