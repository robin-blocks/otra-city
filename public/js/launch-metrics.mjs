// Daily deduplication lives on the server. Never send caption contents.
export function metric(slug, kind) {
  if (!/^https:\/\/(www\.)?otra\.city$/.test(location.origin) || window.top !== window ||
      navigator.webdriver || document.visibilityState !== 'visible') return;
  const url = '/api/footfall?' + new URLSearchParams({ slug, kind });
  try {
    if (!navigator.sendBeacon?.(url)) fetch(url, {method:'POST',keepalive:true}).catch(()=>{});
  } catch { /* optional */ }
  window.gtag?.('event', 'shop_' + kind, {shop_slug:slug});
}
