import { browserSteps, recordStart, startId } from '../lib/onboarding.mjs';
// POST /api/footfall?slug=<slug>&kind=passed|opened|followed — one visit to a
// shop, sent by the 3D city (navigator.sendBeacon) and by the listing page's
// outbound link (<a ping>). Always answers 204: a beacon has nobody to read an
// error, and a count must never be what breaks a page.
//
// POST /api/footfall?rollup=1 — count the finished days into the summary and
// delete their files (lib/footfall.mjs). .github/workflows/sweep.yml calls it
// every three hours; nobody needs a key, because all it can do is a job the
// city was going to do anyway, and it does nothing if it ran in the last ten
// minutes.
//
// What is counted and what is kept is in lib/footfall.mjs, and published at
// /about#visits.
import { actions, mark, pruneMarketing, verify } from '../lib/marketing.mjs';
import { launchPack } from '../lib/launch-pack.mjs';
import { readFileSync } from 'node:fs';
import { cityStore, readJson } from '../lib/city-store.mjs';
import { record, rollup, isBot, KINDS } from '../lib/footfall.mjs';

const MANIFEST = () => JSON.parse(readFileSync(new URL('../public/plots/index.json', import.meta.url), 'utf8'));
const OURS = /^https:\/\/(www\.)?otra\.city$/;
const ROLLUP_GAP_MS = 10 * 60e3;

// One address may write this many visits a minute (per instance). A person
// walking the whole street passes a shop every few seconds; a script that
// changes its user-agent on every request to look like many people does not
// get to fill the store. The address is a key in this instance's memory for
// the current minute, and is never written anywhere.
const PER_MINUTE = 40;
const recent = new Map();
export function overLimit(ip, now = Date.now()) {
  const minute = Math.floor(now / 60e3);
  if (recent.size > 5000) for (const [k, v] of recent) if (v.minute !== minute) recent.delete(k);
  const r = recent.get(ip);
  if (!r || r.minute !== minute) { recent.set(ip, { minute, n: 1 }); return false; }
  r.n += 1;
  return r.n > PER_MINUTE;
}

// The first address in the chain is the visitor's, as the platform saw it.
// It is hashed with the day's key and dropped; it is never written anywhere.
const addressOf = (req) => String(req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'] ||
  req.headers['x-real-ip'] || req.socket?.remoteAddress || '').split(',')[0].trim();

// A beacon from a page that is not the city's own is not a visit to the city:
// a browser says where a request came from, so another site cannot count its
// own visitors as ours. (A script can lie; it can also only add one visit per
// address per day.)
export function fromTheCity(headers) {
  const site = headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  const origin = headers.origin;
  if (origin && origin !== 'null' && !OURS.test(origin)) return false;
  return true;
}

export default async function handler(req, res, { store = cityStore(), manifest = null, now = Date.now() } = {}) {
  res.setHeader('cache-control', 'no-store');
  const url = new URL(req.url, 'http://x');
  const params = url.searchParams;
  if (params.has('asset') || params.has('ack')) {
    const asset = params.get('asset');
    const slug = params.get('slug');
    const id = verify(slug, params.get('handoff'), asset ? 'asset' : 'agent');
    const pack = slug && launchPack((manifest || MANIFEST()).lots.find(l => l.slug === slug));
    const target = asset === 'mp4' ? pack?.video.mp4 : asset === 'poster' ? pack?.image_url : null;
    if (!pack || (asset ? !target : !id || params.get('ack') !== '1')) {
      res.statusCode = 404;
    } else if (asset ? !['GET','HEAD'].includes(req.method) : req.method !== 'POST') {
      res.statusCode = 405;
    } else {
      // Even an expired tracking signature must not break a saved asset URL.
      if (asset) res.setHeader('location',target);
      res.statusCode = asset ? 307 : 204;
      const preview = /preview|bot|crawl|spider|unfurl/i.test(req.headers['user-agent'] || '');
      if (id && req.method !== 'HEAD' && !preview && fromTheCity(req.headers) && !overLimit(addressOf(req),now))
        await mark(store,slug,id,asset || 'acknowledged',now);
    }
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('allow', 'POST');
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'POST ?slug=<slug>&kind=' + KINDS.join('|') + ' — the city sends these itself. ' +
      'A shop\'s numbers are at GET https://otra.city/api/plots/<slug>' }));
    return;
  }
  if (url.searchParams.get('rollup') === '1') {
    res.setHeader('content-type', 'application/json');
    if (!store) { res.statusCode = 200; res.end(JSON.stringify({ note: 'this deployment has no store' })); return; }
    try {
      const last = (await readJson(store, 'visits/days.json'))?.updated_at;
      if (last && now - Date.parse(last) < ROLLUP_GAP_MS) {
        res.statusCode = 200;
        res.end(JSON.stringify({ skipped: `ran at ${last}` }));
        return;
      }
      const out = await rollup(store, { now });
      await pruneMarketing(store,now).catch(() => console.warn('Marketing cleanup failed'));
      console.log('VISITS ' + JSON.stringify({ at: new Date(now).toISOString(), ...out }));
      res.statusCode = 200;
      res.end(JSON.stringify(out));
    } catch (e) {
      console.error('visits rollup failed:', e.message || e);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(e.message || e) }));
    }
    return;
  }
  res.statusCode = 204;
  try {
    const slug = (url.searchParams.get('slug') || '').toLowerCase();
    const kind = url.searchParams.get('kind') || '';
    const ua = String(req.headers['user-agent'] || '');
    if (params.has('start')) {
      const step = params.get('step');
      const id = startId(params.get('start'));
      if (store && id && browserSteps.includes(step) && OURS.test(req.headers.origin || '') &&
          fromTheCity(req.headers) && !isBot(ua) && !overLimit(addressOf(req),now)) {
        await recordStart(store,id,step,now);
      }
      res.end();
      return;
    }
    if (!store || (!KINDS.includes(kind) && !actions.includes(kind)) || isBot(ua) || !fromTheCity(req.headers)) { res.end(); return; }
    const live = (manifest || MANIFEST()).lots?.some((l) => l.slug === slug);
    if (!live) { res.end(); return; }
    const ip = addressOf(req);
    if (overLimit(ip, now)) { res.end(); return; }
    const scope = ['referred','launchfollow'].includes(kind) ? 'share' : 'owner';
    const id = actions.includes(kind) && verify(slug, params.get('pack'), scope);
    await Promise.all([
      KINDS.includes(kind) && record(store, { slug, kind, ip, ua, now }),
      id && mark(store,slug,id,kind,now),
    ]);
  } catch (e) {
    console.error('visit not recorded:', e.message || e);
  }
  res.end();
}
