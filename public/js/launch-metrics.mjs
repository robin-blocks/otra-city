// Daily deduplication lives on the server. Never send caption contents.
export function metric(slug, kind) {
  if (!/^https:\/\/(www\.)?otra\.city$/.test(location.origin) || window.top !== window ||
      navigator.webdriver || document.visibilityState !== 'visible') return;
  const tags = new URLSearchParams(location.search);
  const referral = kind === 'referred' || kind === 'launchfollow';
  const token = tags.get(referral ? 'viaPack' : 'pack');
  const query = new URLSearchParams({ slug, kind });
  if (token && (!referral || tags.get('launch') === slug)) query.set('pack', token);
  const url = '/api/footfall?' + query;
  try {
    if (!navigator.sendBeacon?.(url)) fetch(url, {method:'POST',keepalive:true}).catch(()=>{});
  } catch { /* optional */ }
  window.gtag?.('event', 'shop_' + kind, {shop_slug:slug});
}
