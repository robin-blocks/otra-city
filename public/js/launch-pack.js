import { referral } from './referral.mjs';
import { metric } from './launch-metrics.mjs';
(() => {
  const pack = document.getElementById('launch');
  const slug = pack.dataset.slug;
  const status = pack.querySelector('[role=status]');
  const track = kind => metric(slug, kind);
  const tags = new URLSearchParams(location.search);
  const source = referral(location.search, document.referrer);
  const channel = ['linkedin','facebook'].includes(source) ? source : null;
  let visible = false;
  const viewed = () => {
    if (!visible || document.hidden) return;
    track('packview');
    observer.disconnect();
    document.removeEventListener('visibilitychange', viewed);
  };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    viewed();
  });
  observer.observe(pack.querySelector('h2'));
  document.addEventListener('visibilitychange', viewed);
  const website = document.querySelector('a[ping*="kind=followed"]');
  website?.addEventListener('click', e => {
    if (e.isTrusted) track('followed'); // fallback for browsers disabling link pings
  });
  if (tags.get('launch') === slug) {
    const walk = document.querySelector('a.cta[href*="/walk"]');
    if (walk) {
      const params = new URLSearchParams({launch:slug});
      if (source && !channel) params.set('ref',source);
      if (channel) params.set('utm_source',channel);
      walk.search = params.toString();
    }
    const arrive = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', arrive);
      track('referred');
      if (channel) track(channel + 'visit');
    };
    document.addEventListener('visibilitychange', arrive);
    arrive();
    website?.addEventListener('click', e => {
      if (e.isTrusted) { track('launchfollow'); if (channel) track(channel + 'follow'); }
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
        track('copyfailed');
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
