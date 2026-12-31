import { mountCommunity } from './community.mjs';
import { referral } from './referral.mjs';
import { metric } from './launch-metrics.mjs';
(() => {
  const pack = document.getElementById('launch');
  const slug = pack.dataset.slug;
  const status = pack.querySelector(':scope > [role=status]');
  mountCommunity(pack.querySelector('[data-community]'), {
    slug, description:pack.dataset.description, tagline:pack.dataset.tagline, name:pack.dataset.shop, address:pack.dataset.address, lot:pack.dataset.lot,
  },'listing');
  const track = kind => metric(slug, kind);
  const tags = new URLSearchParams(location.search);
  const via = tags.get('viaPack');
  if (tags.has('pack') && via) {
    for (const field of pack.querySelectorAll('textarea:not(#owner-summary)')) field.value += '&viaPack=' + encodeURIComponent(via);
    const film = pack.querySelector('a[href*="opening.html"]');
    if (film) film.href += '&' + new URLSearchParams({pack:tags.get('pack'),viaPack:via});
  }
  const source = referral(location.search, document.referrer);
  const fromGroup = source === 'facebook' && tags.get('utm_campaign') === 'group_showcase';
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
      if (fromGroup) {
        params.set('utm_campaign','group_showcase');
        params.set('utm_medium','social');
        if (['agent','film','listing'].includes(tags.get('utm_content'))) params.set('utm_content',tags.get('utm_content'));
      }
      if (via) params.set('viaPack',via);
      walk.search = params.toString();
    }
    const arrive = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', arrive);
      track('referred');
      if (fromGroup) track('groupvisit');
      if (channel) track(channel + 'visit');
    };
    document.addEventListener('visibilitychange', arrive);
    arrive();
    website?.addEventListener('click', e => {
      if (e.isTrusted) { track('launchfollow'); if (fromGroup) track('groupfollow'); if (channel) track(channel + 'follow'); }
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
      const feedback = button.closest('.handoff')?.querySelector('[role=status]') || status;
      try {
        await navigator.clipboard.writeText(field.value);
      } catch {
        track('copyfailed');
        const preview = field.closest('details');
        if (preview) preview.open = true;
        field.focus();
        field.select();
        feedback.textContent = 'Text selected. Use your device’s Copy command.';
        return;
      }
      feedback.textContent = button.dataset.copied || (field.readOnly ? 'Link copied.' : 'Announcement copied.');
      if (e.isTrusted) track('copy');
    });
  }
})();
