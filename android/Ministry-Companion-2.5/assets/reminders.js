(() => {
  const bridge = window.MinistryNative;
  const list = document.getElementById('alertList');
  const button = document.getElementById('toggleAlerts');
  const status = document.getElementById('alertStatus');
  if (!bridge || !list || !button || !status) return;
  const details = list.closest('details');
  button.textContent = 'Notification permissions';
  button.onclick = () => bridge.askAlerts();
  function option(label, click) {
    const b = document.createElement('button'); b.type='button'; b.textContent=label;
    b.className='ml-2 mt-2 rounded-xl px-3 py-2 border text-sm'; b.onclick=click;
    button.insertAdjacentElement('afterend',b);
    return b;
  }
  const test = option('Test offline reminder',()=>{
    if (!bridge.test()) { status.textContent='Allow notifications before running a test.'; return; }
    status.textContent=bridge.exactEnabled()?'Test scheduled for about 15 seconds from now.':'Test scheduled. Android may delay it until you allow exact reminders.';
  });
  const exact = option('Allow exact reminders',()=>bridge.askExact());
  function appointments(now) {
    const rows = [
      ...state.students.map(record=>({ record, id:String(record.id), kind:'study', at:Date.parse(record.studyReminder) })),
      ...state.returnVisits.map(record=>({ record, id:String(record.id), kind:'visit', at:record.nextVisit && record.visitTime ? Date.parse(record.nextVisit+'T'+record.visitTime) : NaN }))
    ];
    return rows.filter(e=>Number.isFinite(e.at)&&e.at>now).sort((a,b)=>a.at-b.at);
  }
  function sync(){
    const now=Date.now();
    const rows=appointments(now);
    const allowed=bridge.alertsEnabled(), precise=bridge.exactEnabled();
    const saved=bridge.saveEvents(JSON.stringify(rows.map(({id,kind,at})=>({id,kind,at}))));
    exact.hidden=precise;
    test.disabled=!allowed;
    status.textContent=!saved?'Reminders could not be saved. Reopen the app and try again.':
      !allowed?'Allow Android notifications to receive reminders.':
      !precise?'Works offline, but Android may delay alerts until you allow exact reminders.':
      'Reminders are scheduled on this phone and work offline.';
    list.replaceChildren();
    for(const event of rows){
      const row=document.createElement('li');
      const open=document.createElement('button');open.type='button';open.className='text-left underline';
      open.textContent=(event.kind==='study'?'Bible study':'Return visit')+' · '+event.record.name+' · '+new Date(event.at).toLocaleString();
      open.onclick=()=>event.kind==='study'?openStudentModal(event.record.id):openVisitModal(event.record.id);
      const note=document.createElement('p');note.className='text-xs text-slate-500';
      note.textContent=event.at-3600000<=now?'Reminder window has started.':'Reminder · '+new Date(event.at-3600000).toLocaleString();
      row.append(open,note);list.append(row);
    }
    if(!rows.length)list.textContent='No upcoming reminders. Add a date and time to a study or return visit.';
  }
  function showPanel(){if(location.hash==='#reminders'&&details){details.open=true;details.scrollIntoView();}}
  window.refreshNativeReminders=sync;
  window.addEventListener('records-saved',sync);
  window.addEventListener('hashchange',showPanel);
  sync();showPanel();
})();
