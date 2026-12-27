// Pass only a short source label along internal links. No persistent identifiers.
export function referral(search, from = '') {
  const tags = new URLSearchParams(search);
  const value = (tags.get('ref') || tags.get('utm_source') || '').trim().toLowerCase();
  if (!value) {
    // Classify known senders only. Never retain the referring URL or click ID.
    if (tags.has('fbclid')) return 'facebook';
    if (tags.has('li_fat_id')) return 'linkedin';
    try {
      const host = new URL(from).hostname;
      for (const partner of ['facebook.com','linkedin.com','tracert.site','promptfrenzy.com']) {
        if (host === partner || host.endsWith('.' + partner)) return partner.replace(/^(facebook|linkedin)\.com$/, '$1');
      }
    } catch { /* direct visit */ }
    return '';
  }
  if (!/^[a-z0-9][a-z0-9.-]{0,39}$/.test(value)) return '';
  if (value === 'facebook.com' || value === 'linkedin.com') return value.split('.')[0];
  if (value === 'promptfrenzy') return 'promptfrenzy.com';
  if (value === 'tracert') return 'tracert.site';
  return value;
}

export function carryReferral(root) {
  const ref = referral(location.search, document.referrer);
  if (!ref) return;
  for (const link of root.querySelectorAll('a[href]')) {
    if (link.origin !== location.origin || !/^\/(claim|directory|recent|about|road\/[^/]+|lot\/[^/]+(?:\/walk)?|s\/[^/]+)?$/.test(link.pathname)) continue;
    const params = new URLSearchParams(link.search);
    if (params.has('ref') || params.has('launch')) continue;
    params.set('ref',ref);
    link.search=params.toString();
  }
}
