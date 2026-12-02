// The changelog line every shop shows (lib/changelog.mjs has the why).
//
//   GET  /api/changelog                 every shop's newest entry: { entries: { <slug>: {title, date, link, source} } }
//   POST /api/changelog                 read the feeds that are due (.github/workflows/sweep.yml, every 3 h)
//   POST /api/changelog?slug=<slug>     read that shop's feed now — also at POST /api/plots/<slug>/refresh,
//                                       the one line a project can add to its deploy script
//   GET  /api/plots/<slug>/refresh      what that POST does, and the line it would show now
//
// No key for any of it: a call can only make the city read a public feed it
// was going to read anyway, and one shop is read at most once a minute.
import { readFileSync } from 'node:fs';
import { cityStore } from '../lib/city-store.mjs';
import { readAll, publicEntry, sweep, FRESH_DAYS } from '../lib/changelog.mjs';

const MANIFEST = () => JSON.parse(readFileSync(new URL('../public/plots/index.json', import.meta.url), 'utf8'));
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

const WHAT = 'Each shop\'s board, map card and listing page show the newest entry of its changelog: the `changelog` url in its ' +
  'plot.json (an RSS or Atom feed, or a GitHub repo for its releases), else its GitHub repo\'s releases, else the feed its page links. ' +
  `Read every 3 hours; a line older than ${FRESH_DAYS} days stays on the listing page but leaves the board. ` +
  'POST https://otra.city/api/plots/<slug>/refresh to have one shop read now. https://otra.city/docs/submission.md#changelog';

export default async function handler(req, res, { store = cityStore(), manifest = null, sweepOpts = {} } = {}) {
  res.setHeader('content-type', 'application/json');
  res.setHeader('access-control-allow-origin', '*');
  const url = new URL(req.url, 'http://x');
  const slug = (url.searchParams.get('slug') || '').toLowerCase() || null;
  if (slug && !SLUG_RE.test(slug)) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: 'invalid slug' }));
    return;
  }
  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      const all = await readAll(store);
      res.setHeader('cache-control', slug ? 'no-store' : 'public, s-maxage=300, stale-while-revalidate=3600');
      const body = slug
        ? { slug, latest: publicEntry(all.entries[slug]), refresh: `POST https://otra.city/api/plots/${slug}/refresh`, what: WHAT }
        : { updated_at: all.updated_at, fresh_days: FRESH_DAYS,
          entries: Object.fromEntries(Object.entries(all.entries)
            .map(([s, e]) => [s, publicEntry(e)]).filter(([, e]) => e)
            .map(([s, e]) => [s, { title: e.title, date: e.date, link: e.link, source: e.source }])),
          what: WHAT };
      res.statusCode = 200;
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body, null, 2));
      return;
    }
    res.setHeader('cache-control', 'no-store');
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('allow', 'GET, POST');
      res.end(JSON.stringify({ error: 'GET for the lines, POST to read the feeds (?slug=<slug> for one)', what: WHAT }));
      return;
    }
    if (!store) {
      res.statusCode = 200;
      res.end(JSON.stringify({ note: 'this deployment has no store' }));
      return;
    }
    const lots = (manifest || MANIFEST()).lots || [];
    if (slug && !lots.some((l) => l.slug === slug)) {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: `"${slug}" is not on the street — see https://otra.city/api/plots/${slug}` }));
      return;
    }
    const out = await sweep(store, lots, { slug, ...sweepOpts });
    console.log('CHANGELOG ' + JSON.stringify({ at: new Date().toISOString(), slug, ...out }));
    const body = { ...(slug ? { slug } : {}), ...out };
    if (slug) {
      const e = (await readAll(store)).entries[slug];
      body.latest = publicEntry(e);
      body.note = !out.due ? 'read less than a minute ago — this is that reading'
        : body.latest ? 'read now; the board and listing page show it within a few minutes'
          : e?.error === 'off' ? 'this listing sent "changelog": false'
            : e?.error === 'no feed' ? 'no feed found: send `changelog` (an RSS or Atom feed, or your GitHub repo) with your listing, or link a feed from your page'
              : `the feed could not be read: ${e?.error || 'unknown'}`;
    }
    res.statusCode = 200;
    res.end(JSON.stringify(body, null, 2));
  } catch (e) {
    console.error('changelog failed:', e.message || e);
    res.statusCode = 500;
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
}
