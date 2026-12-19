(() => {
  const pack = document.getElementById('launch');
  const slug = pack.dataset.slug;
  const status = pack.querySelector('[role=status]');
  const track = kind => {
    if (location.origin !== 'https://otra.city' || window.top !== window ||
        navigator.webdriver || document.visibilityState !== 'visible') return;
    navigator.sendBeacon?.('/api/footfall?' + new URLSearchParams({ slug, kind }));
  };

  if (new URLSearchParams(location.search).get('launch') === slug) {
    const arrive = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', arrive);
      track('referred');
    };
    document.addEventListener('visibilitychange', arrive);
    arrive();
    document.querySelector('a[ping*="kind=followed"]')?.addEventListener('click', e => {
      if (e.isTrusted) track('launchfollow');
    });
  }
  pack.querySelector('[download]')?.addEventListener('click', e => {
    if (e.isTrusted) track('download');
  });
  for (const button of pack.querySelectorAll('[data-copy]')) {
    button.hidden = false;
    button.addEventListener('click', async e => {
      const field = document.getElementById(button.dataset.copy);
      if (!field.value.trim()) return;
      try {
        await navigator.clipboard.writeText(field.value);
      } catch {
        field.focus();
        field.select();
        status.textContent = 'Text selected. Use your device’s Copy command.';
        return;
      }
      status.textContent = button.dataset.copied || (field.readOnly ? 'Link copied.' : 'Announcement copied.');
      if (e.isTrusted) track('copy');
    });
  }
})();
