// The changelog line: the newest thing a shop's project shipped, on its board
// in the street, its card on the map and its listing page.
//
// A listing is made once and then stands still, so nothing about it changes
// while the project it lists moves on. This reads the project's own feed on a
// schedule and puts the newest entry's title and date where visitors see it.
// The shop stays current with nobody coming back to resubmit, and the owner
// has a reason to keep the city in the loop.
//
// Where the line comes from, first match wins:
//
//   changelog: false            nothing — the owner turned it off
//   changelog: "<github repo>"  that repo's releases (github.com/<o>/<r>/releases.atom)
//   changelog: "<feed url>"     that RSS or Atom feed
//   url is a github repo        its releases
//   the listing's page          the first RSS or Atom feed it links with
//                               <link rel="alternate"> (comments feeds skipped)
//
// When: every three hours for every third-party shop (.github/workflows/
// sweep.yml POSTs /api/changelog), and at once for one shop on
// POST /api/plots/<slug>/refresh — the line a project can add to its deploy
// script. Anybody may call either: all a call can do is make the city read a
// public feed it was going to read anyway, at most once a minute per shop.
//
// What is kept: per shop, the feed's url, the newest entry's title (plain
// text, <= 100 chars), date and link, and when it was read. One JSON file in
// the city's private store (lib/city-store.mjs); public through
// GET /api/changelog and GET /api/plots/<slug>.
import { fetchAsset } from './fetch-asset.mjs';
import { fetchSiteMeta } from './site-meta.mjs';
import { readJson } from './city-store.mjs';

export const PATH = 'changelog/latest.json';
export const FRESH_DAYS = 30;                 // a line older than this is not news on a board
export const READ_EVERY_MS = 3 * 3600e3 - 10 * 60e3;   // the sweep's own gap, less a little slack
export const POKE_GAP_MS = 60e3;
export const DISCOVER_EVERY_MS = 24 * 3600e3;
export const TITLE_MAX = 100;
const FEED_MAX_BYTES = 1 << 20;
const SWEEP_MAX_READS = 40;
const PARALLEL = 6;

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
export const isCityOwn = (plot) => /(^|\.)otra\.city$/.test(hostOf(plot?.url));

/** github.com/<owner>/<repo>[/anything] -> its releases feed (an .atom url is kept as it is), else null */
export function githubFeed(u) {
  let url;
  try { url = new URL(u); } catch { return null; }
  if (!/^(www\.)?github\.com$/i.test(url.hostname)) return null;
  if (/\.atom$/i.test(url.pathname)) return url.href;
  const [owner, repo] = url.pathname.split('/').filter(Boolean);
  if (!owner || !repo) return null;
  return `https://github.com/${owner}/${repo.replace(/\.git$/, '')}/releases.atom`;
}

/** Which feed a plot's line is read from, or null. `discovered` is the page's own feed link. */
export function feedFor(plot, discovered = null) {
  if (!plot || plot.changelog === false) return null;
  if (typeof plot.changelog === 'string' && /^https:\/\//i.test(plot.changelog)) {
    return { url: githubFeed(plot.changelog) || plot.changelog, source: 'changelog' };
  }
  const gh = githubFeed(plot.url);
  if (gh) return { url: gh, source: 'github' };
  if (discovered) return { url: discovered, source: 'page' };
  return null;
}

// --- reading a feed -----------------------------------------------------------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  })
  // twice: a feed that escaped its HTML once ("&lt;b&gt;") leaves tags behind
  .replace(/<[^>]*>/g, ' ')
  .replace(/[\u0000-\u001f\u007f]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

export function clip(s, max = TITLE_MAX) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:–—-]+$/, '')}…`;
}

const tag = (xml, name) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return m ? m[1] : null;
};

/**
 * The newest dated entry of an RSS or Atom document, or null. Dates in the
 * future (beyond a day of clock skew) are not believed.
 */
export function parseFeed(xml, { now = Date.now() } = {}) {
  const text = String(xml || '');
  const blocks = [];
  const re = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(text)) && blocks.length < 50) blocks.push(m[2]);
  let best = null;
  for (const b of blocks) {
    const title = clip(decode(tag(b, 'title')));
    const when = decode(tag(b, 'published') || tag(b, 'updated') || tag(b, 'pubDate') || tag(b, 'dc:date') || '');
    const t = Date.parse(when);
    if (!title || !Number.isFinite(t) || t > now + 86400e3) continue;
    let link = null;
    const atom = /<link\b([^>]*)\/?>/gi;
    let a;
    while ((a = atom.exec(b))) {
      const href = /href\s*=\s*"([^"]+)"|href\s*=\s*'([^']+)'/i.exec(a[1]);
      const rel = /rel\s*=\s*["']([^"']+)["']/i.exec(a[1])?.[1] || 'alternate';
      if (href && rel === 'alternate') { link = decode(href[1] || href[2]); break; }
    }
    if (!link) link = decode(tag(b, 'link')) || null;
    if (link && !/^https?:\/\//i.test(link)) link = null;
    if (!best || t > best.t) best = { t, title, link };
  }
  return best ? { title: best.title, date: new Date(best.t).toISOString(), link: best.link } : null;
}

async function readFeed(url, fetchText, now) {
  const xml = fetchText
    ? await fetchText(url)
    // the head of the feed: newest entries come first, and a project's
    // releases feed carries every release's notes in full (three.js's is 2 MiB)
    : (await fetchAsset(url, { maxBytes: FEED_MAX_BYTES, label: 'changelog', timeoutMs: 8000, truncate: true })).toString('utf8');
  return parseFeed(xml, { now });
}

// --- the store ---------------------------------------------------------------
export async function readAll(store) {
  const all = (store && await readJson(store, PATH)) || {};
  return { updated_at: all.updated_at || null, entries: all.entries || {} };
}

/** What a reader is shown for one entry. */
export function publicEntry(e) {
  if (!e || !e.ok || !e.title) return null;
  return { title: e.title, date: e.date, link: e.link || null, source: e.source, feed: e.feed, read_at: e.read_at };
}

export async function latestFor(store, slug) {
  return publicEntry((await readAll(store)).entries[slug]);
}

export const isFresh = (e, now = Date.now()) => !!e?.date && now - Date.parse(e.date) <= FRESH_DAYS * 86400e3;

/**
 * Read the feeds that are due. With `slug`, that one shop only, if it was not
 * read in the last minute. `plots` is the street manifest's lots.
 * Injectable `fetchMeta` and `fetchText` are for the check suite.
 */
export async function sweep(store, plots, { now = Date.now(), slug = null, fetchMeta = fetchSiteMeta, fetchText = null } = {}) {
  const all = await readAll(store);
  const entries = all.entries;
  const live = new Map(plots.filter((p) => p.slug && !isCityOwn(p) && !p.notice).map((p) => [p.slug, p]));
  // a shop that left the street takes its line with it
  for (const s of Object.keys(entries)) if (!live.has(s)) delete entries[s];
  const gap = slug ? POKE_GAP_MS : READ_EVERY_MS;
  const due = [...live.values()].filter((p) => {
    if (slug && p.slug !== slug) return false;
    const e = entries[p.slug];
    if (!e) return true;
    const want = feedFor(p, e.discovered || null);
    if (want && want.url !== e.feed) return true;     // the listing changed its changelog
    return now - Date.parse(e.read_at || 0) >= gap;
  }).slice(0, SWEEP_MAX_READS);

  const out = { read: 0, updated: 0, failed: 0, none: 0, due: due.length };
  const one = async (p) => {
    const prev = entries[p.slug] || {};
    let discovered = prev.discovered || null;
    // the page is only read to find a feed when nothing else names one, and
    // at most once a day
    const explicit = p.changelog === false || typeof p.changelog === 'string' || !!githubFeed(p.url);
    if (!explicit && (!prev.discovered_at || now - Date.parse(prev.discovered_at) >= DISCOVER_EVERY_MS || slug)) {
      const meta = await fetchMeta(p.url).catch(() => null);
      discovered = meta?.feeds?.[0] || null;
      prev.discovered_at = new Date(now).toISOString();
    }
    const feed = feedFor(p, discovered);
    const base = { discovered, discovered_at: prev.discovered_at || null, read_at: new Date(now).toISOString() };
    if (!feed) {
      entries[p.slug] = { ...base, ok: false, feed: null, source: null, error: p.changelog === false ? 'off' : 'no feed' };
      out.none++;
      return;
    }
    out.read++;
    try {
      const latest = await readFeed(feed.url, fetchText, now);
      if (!latest) throw new Error('no dated entry with a title');
      if (latest.title !== prev.title || latest.date !== prev.date) out.updated++;
      entries[p.slug] = { ...base, ok: true, feed: feed.url, source: feed.source, ...latest };
    } catch (e) {
      out.failed++;
      // a feed that fails once keeps its last good line until it answers again
      entries[p.slug] = prev.ok && prev.feed === feed.url
        ? { ...prev, ...base, error: String(e.message || e).slice(0, 160) }
        : { ...base, ok: false, feed: feed.url, source: feed.source, error: String(e.message || e).slice(0, 160) };
    }
  };
  for (let i = 0; i < due.length; i += PARALLEL) await Promise.all(due.slice(i, i + PARALLEL).map(one));
  // One file, last writer wins: a refresh that lands while the scheduled
  // sweep is running can lose its reading, and the next sweep reads it again.
  await store.write(PATH, JSON.stringify({ updated_at: new Date(now).toISOString(), entries }));
  return out;
}
