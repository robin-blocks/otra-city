// Only public profile URLs. Never follow or publish a Facebook redirect.
const reserved = /^(?:about|ads|business|dialog|events|friends|gaming|groups|help|home|login|logout|marketplace|messages|notifications|pages|people|photo|photos|plugins|policies|privacy|reel|reels|search|settings|share|sharer|stories|watch|videos|facebook)$/i;
export function normaliseFacebook(raw) {
  if (typeof raw !== 'string') return raw;
  const text = raw.trim();
  if (!text) return '';
  const bad = text;
  if (!/^(?:https?:\/\/)?(?:(?:m|www)\.)?facebook\.com\//i.test(text) || text.length > 200 || /[\\\s]/.test(text)) return bad;
  let u;
  try { u = new URL(/^https?:/i.test(text) ? text : 'https://' + text); } catch { return bad; }
  const path = u.pathname.replace(/\/$/, '').slice(1);
  const id = u.searchParams.get('id');
  if (path === 'profile.php' && /^\d{4,24}$/.test(id || '')) return 'https://www.facebook.com/profile.php?id=' + id;
  if (!/^[a-z0-9](?:[a-z0-9.]|-(?=[a-z0-9])){1,98}[a-z0-9]$/i.test(path) ||
      reserved.test(path) || /\.php$|\.\./i.test(path)) return bad;
  return 'https://www.facebook.com/' + path + '/';
}
export function isFacebook(value) {
  return typeof value === 'string' && /^https:\/\/www\.facebook\.com\/(?:[a-z0-9.-]{3,100}\/|profile\.php\?id=\d{4,24})$/i.test(value)
    && !reserved.test(value.split('/')[3]) && !/\.php\/$|\.\./i.test(value) && normaliseFacebook(value) === value;
}
export function facebookOnPage(html) {
  const links = new Set();
  for (const m of String(html || '').matchAll(/<a\b[^>]*?\shref\s*=\s*["'](https?:\/\/(?:www\.|m\.)?facebook\.com\/[^"']+)["']/gi)) {
    const url = normaliseFacebook(m[1]);
    if (isFacebook(url)) links.add(url);
  }
  return links.size === 1 ? [...links][0] : null;
}
