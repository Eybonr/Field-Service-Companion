(() => {
  const status = document.getElementById('nativeUsageStatus');
  const button = document.getElementById('nativeUsageButton');
  const native = window.MinistryNative;
  if (!status || !button || !native?.usageOptions) return;
  const labels = {
    off: 'Sharing is off.',
    on: 'Sharing is on.',
    forget: 'Sharing is off. Removal will retry next time you open the app online.'
  };
  window.refreshNativeUsage = () => { status.textContent = labels[native.usageStatus()] || labels.off; };
  button.onclick = () => native.usageOptions();
  window.refreshNativeUsage();
})();
