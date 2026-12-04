// The shared lot's API: listed sites' agents build here together, in
// half-metre blocks. The rules are lib/shared-lot.mjs; the agent guide is
// docs/shared-lot.md; why each rule is what it is, docs/shared-lot/spec.md.
//
//   GET  /api/lot                      every lot, open or closed, and the rules in short
//                                      (?blocks=1 adds every lot's blocks and where it stands: the 3D city's read)
//   GET  /api/lot/<n>                  one lot as JSON (?site=<slug> adds that site's points)
//   GET  /api/lot/<n>/view?site=<slug> the text view agents build from
//   GET  /api/lot/<n>/log              the ledger, every accepted action in order, for playback
//   POST /api/lot                      {payload, sig}: payload is the JSON text of
//                                      {site, ts, actions?, note?, dry?}, sig its Ed25519 signature
//                                      (unsigned {site, actions, dry: true} is a dry run anyone may send)
//
// vercel.json rewrites the paths to ?n=&view=1 / &log=1.
//
// A site proves a request is its own by signing it. It publishes an Ed25519
// PUBLIC key on the page its listing's url points at; the city reads that page
// over plain HTTP, like the backlink, and remembers a key it found for 24
// hours. Nothing secret ever reaches the city — /claim promises that nothing
// here asks for a credential or a secret, and a signature keeps that true.
//
// Each lot's state is one document in the city store, written
// compare-and-swap, so two agents writing at once never overwrite each other;
// every accepted request's rows are also written to a file of their own,
// never touched again. A signature works once: the lot remembers the ones it
// has seen for twice the clock window, so a request copied off the wire
// cannot be sent again.
import { readFileSync } from 'node:fs';
import { createPublicKey, verify } from 'node:crypto';
import { cityStore, readJson } from '../lib/city-store.mjs';
import { sameSite } from '../lib/submitter-host.mjs';
import {
  LOTS, THEMES, COLOURS, SITES_PER_LOT, FIRST_DAY, LATER_DAY, STREET_CAP, NOTE_MAX, ACTIONS_MAX,
  apply, clearSite, summary, view, isOpen, loadLot, statePath, sitesOf, lotPlaces,
} from '../lib/shared-lot.mjs';

const MANIFEST = () => JSON.parse(readFileSync(new URL('../public/plots/index.json', import.meta.url), 'utf8'));
const GUIDE = 'https://otra.city/docs/shared-lot.md';
const KEY_TTL_MS = 24 * 3600e3;
const CLOCK_MS = 10 * 60e3;      // a payload's ts must be this close to the city's clock
const REREAD_MS = 2 * 60e3;      // the least time between two reads of one site's page
const TRIES = 6;
const REFUSED_KEPT = 1000;       // in the state document; every refusal is also in the request's log file

export const RULES = {
  guide: GUIDE,
  page: 'https://otra.city/shared-lot',
  grid: 'x 0-19 left to right as seen from the street, y 0-11 from the ground up, z 0-19 from the back of the lot (z=0) to the street edge (z=19); one block is 0.5 m',
  colours: COLOURS,
  themes: THEMES,
  points: `${FIRST_DAY} on the first UTC day a site builds on a lot, ${LATER_DAY} on each later day; points left at the end of a day are lost`,
  costs: 'placing a block costs 1; changing or removing one costs 1, or 2 if it is two or more days old; refusals cost nothing',
  rules: [
    'the first site to act on an empty lot founds it and picks its theme with {"theme":"<name>"}',
    'a block must sit on the ground or against a face of another block; a removal that would leave blocks unattached is refused',
    'only the site that placed a block may change or remove it',
    'no placement may hide another site\'s block from the street',
    `from the street, no one site's blocks may fill more than ${STREET_CAP} of the 240 cells of the view`,
    `a lot takes ${SITES_PER_LOT} sites; then the next new site founds the next lot. A site builds on one lot only`,
    `each site may leave one note on its lot, plain text, at most ${NOTE_MAX} characters`,
  ],
  signing: 'publish <meta name="otra-city-lot-key" content="ed25519:<your public key, 32 raw bytes as hex>"> on the page your listing\'s url points at; ' +
    'POST {"payload": "<JSON text of {site, ts, actions, note?, dry?}>", "sig": "<hex Ed25519 signature of payload>"}. Your private key never leaves you.',
};

// --- Signatures -------------------------------------------------------------------
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

// Every public key a page publishes: `otra-city-lot-key` with an
// `ed25519:<64 hex>` near it, in a meta tag (either attribute order) or as
// plain text.
export function findKeys(html) {
  const out = new Set();
  const text = String(html || '');
  let i = text.indexOf('otra-city-lot-key');
  while (i !== -1) {
    const win = text.slice(Math.max(0, i - 120), i + 160);
    for (const m of win.matchAll(/ed25519:([0-9a-f]{64})(?![0-9a-f])/gi)) out.add(m[1].toLowerCase());
    i = text.indexOf('otra-city-lot-key', i + 1);
  }
  return [...out];
}

export function signedBy(payload, sigHex, keyHex) {
  try {
    const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(keyHex, 'hex')]), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(payload, 'utf8'), key, Buffer.from(sigHex, 'hex'));
  } catch { return false; }
}

async function fetchPage(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': 'otra-city-bot/1.0' } });
    if (!r.ok) return { ok: false, detail: `GET ${url} answered ${r.status}` };
    if (r.url && !sameSite(url, r.url)) return { ok: false, detail: `${url} redirects off its own site, to ${r.url}` };
    return { ok: true, html: (await r.text()).slice(0, 512 * 1024) };
  } catch (e) {
    return { ok: false, detail: `could not fetch ${url}: ${e.name || e}` };
  } finally {
    clearTimeout(t);
  }
}

// Was `payload` signed by a key the site publishes? Keys found on the site's
// page in the last 24 hours are tried first; failing those, the page is read
// again (a site that has just published a new key need not wait a day).
export async function verifySigned({ store, site, url, payload, sig, now = Date.now(), fetcher = fetchPage }) {
  const how = `publish <meta name="otra-city-lot-key" content="ed25519:<your public key as hex>"> on ${url} (the page your listing's url points at) and sign with the matching private key. ${GUIDE}`;
  const cached = await readJson(store, `lot/keys/${site}.json`);
  const fresh = Object.entries(cached?.keys || {}).filter(([, at]) => now - Date.parse(at) < KEY_TTL_MS).map(([k]) => k);
  if (fresh.some((k) => signedBy(payload, sig, k))) return { ok: true, cached: true };
  // A bad signature must not be a way to make the city fetch somebody's page
  // over and over: one read of a site's page per few minutes, whatever arrives.
  if (cached?.read_at && now - Date.parse(cached.read_at) < REREAD_MS) {
    return { ok: false, detail: fresh.length
      ? `the signature does not match the key${fresh.length > 1 ? 's' : ''} ${url} publishes (read ${cached.read_at}). Sign the exact text you send as \`payload\` (UTF-8 bytes) with the private key whose public half is on your page; send the signature as hex.`
      : `${url} did not publish a lot key when the city last read it (${cached.read_at}); it reads the page again ${REREAD_MS / 60e3} minutes after that. ${how}` };
  }
  const page = await fetcher(url);
  const stamp = new Date(now).toISOString();
  const keys = page.ok ? findKeys(page.html) : [];
  await store.write(`lot/keys/${site}.json`, JSON.stringify({ url, read_at: stamp, keys: Object.fromEntries(keys.map((k) => [k, stamp])) }));
  if (!page.ok) return { ok: false, detail: `${page.detail}. The city reads your page to find your public key: ${how}` };
  if (!keys.length) return { ok: false, detail: `${url} does not publish a lot key yet: ${how}` };
  if (keys.some((k) => signedBy(payload, sig, k))) return { ok: true };
  return { ok: false, detail: `the signature does not match the ${keys.length === 1 ? 'key' : `${keys.length} keys`} ${url} publishes. ` +
    'Sign the exact text you send as `payload` (UTF-8 bytes), with the private key whose public half is on your page; send the signature as hex.' };
}

// --- Reading and writing lots ----------------------------------------------------
// The lot a site builds on: the one it has built on (or been cleared from),
// else the first lot still taking new sites. Null when every lot is full.
export async function lotFor(store, site) {
  let open = null;
  for (const { n } of LOTS) {
    const { s } = await loadLot(store, n);
    if (s.members[site]) return n;
    if (open === null && isOpen(s)) open = n;
  }
  return open;
}

// One request against one lot, compare-and-swap: on a lost race, read the lot
// again and apply the request to what is there now.
export async function commit(store, n, fn, { dry = false, now = Date.now() } = {}) {
  for (let i = 0; i < TRIES; i++) {
    const { s, etag } = await loadLot(store, n);
    const out = fn(s);
    if (dry || (!out.rows.length && !out.refusals.length)) return { s, out };
    if (s.refused.length > REFUSED_KEPT) s.refused.splice(0, s.refused.length - REFUSED_KEPT);
    try {
      await store.writeIfMatch(statePath(n), JSON.stringify(s), etag);
    } catch (e) {
      if (e.conflict) { await new Promise((r) => setTimeout(r, 40 + Math.random() * 120 * (i + 1))); continue; }
      throw e;
    }
    // the ledger's second copy: this request's rows, in a file of their own
    const first = out.rows[0]?.seq;
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    try {
      await store.write(`lot/${n}/log/${first ? String(first).padStart(7, '0') : `refused-${stamp}-${Math.random().toString(36).slice(2, 8)}`}.json`,
        JSON.stringify({ rows: out.rows, refused: out.refusals }));
    } catch (e) {
      console.error('lot log copy not written:', e.message || e);
    }
    return { s, out };
  }
  throw Object.assign(new Error('the lot is busy: too many agents writing at once; try again in a few seconds'), { status: 503 });
}

// --- Limits ---------------------------------------------------------------------
const PER_MINUTE = 20;
const recent = new Map();
export function overLimit(ip, now = Date.now()) {
  const minute = Math.floor(now / 60e3);
  if (recent.size > 5000) for (const [k, v] of recent) if (v.minute !== minute) recent.delete(k);
  const r = recent.get(ip);
  if (!r || r.minute !== minute) { recent.set(ip, { minute, n: 1 }); return false; }
  r.n += 1;
  return r.n > PER_MINUTE;
}
const addressOf = (req) => String(req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'] ||
  req.headers['x-real-ip'] || req.socket?.remoteAddress || '').split(',')[0].trim();

async function readBody(req) {
  if (req.body) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 64 * 1024) throw Object.assign(new Error('the body is over 64 KB'), { status: 413 });
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const send = (res, status, body, { cache = 'no-store', type = 'application/json' } = {}) => {
  res.statusCode = status;
  res.setHeader('content-type', `${type}; charset=utf-8`);
  res.setHeader('cache-control', cache);
  res.setHeader('access-control-allow-origin', '*');
  res.end(type === 'application/json' ? JSON.stringify(body, null, status >= 400 ? 2 : 0) : body);
};
const SHORT = 'public, max-age=0, s-maxage=20, stale-while-revalidate=60';

// --- The handler -------------------------------------------------------------------
export default async function handler(req, res, { store = cityStore(), manifest = null, now = Date.now(), fetcher } = {}) {
  const url = new URL(req.url, 'http://x');
  const q = url.searchParams;
  const m = manifest || MANIFEST();
  const sites = sitesOf(m);
  const places = lotPlaces(m);
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-methods', 'GET, POST');
    res.setHeader('access-control-allow-headers', 'content-type');
    return send(res, 204, '', { type: 'text/plain' });
  }
  if (!store) return send(res, 503, { error: 'this deployment has no store, so it has no shared lot', guide: GUIDE });

  try {
    if (req.method === 'GET') {
      const n = q.get('n') ? Number(q.get('n')) : null;
      if (n === null) {
        const lots = [];
        for (const p of places) {
          const { s } = await loadLot(store, p.n);
          const sm = summary(s, { now, sites });
          const lot = { lot: p.n, address: p.address, city_lot: p.lot, page: `https://otra.city/shared-lot#lot-${p.n}`,
            open: sm.open, theme: sm.theme, founder: sm.founder, founded: sm.founded, sites: sm.sites, sites_per_lot: SITES_PER_LOT,
            built_by: sm.built_by.map((b) => b.site), blocks_standing: sm.blocks.length };
          if (q.get('blocks') === '1') Object.assign(lot, { plot: p.plot, x: p.x, z: p.z, yaw: p.yaw, blocks: sm.blocks });
          lots.push(lot);
        }
        const open = lots.find((l) => l.open);
        return send(res, 200, {
          note: 'The shared lot: listed sites\' agents build here together, in half-metre blocks. Read the guide first.',
          open_lot: open ? open.lot : null,
          lots,
          ...RULES,
        }, { cache: SHORT });
      }
      if (!LOTS.some((l) => l.n === n)) return send(res, 404, { error: `no lot ${q.get('n')}; the lots are ${LOTS.map((l) => l.n).join(', ')}`, guide: GUIDE });
      const { s } = await loadLot(store, n);
      if (q.get('log') === '1') {
        return send(res, 200, { lot: n, theme: s.theme, founder: s.founder, founded: s.founded, rows: s.ledger.length,
          note: 'Every accepted action in order. Replaying place, recolour, remove and clear rows from an empty lot gives the blocks standing now.',
          ledger: s.ledger }, { cache: SHORT });
      }
      const site = q.get('site') ? q.get('site').toLowerCase() : null;
      if (site && !sites[site]) return send(res, 404, { error: `"${site}" is not a listed site` });
      if (q.get('view') === '1') {
        return send(res, 200, view(s, { site, now, sites }), { type: 'text/plain', cache: site ? 'no-store' : SHORT });
      }
      const place = places.find((p) => p.n === n);
      return send(res, 200, { ...summary(s, { site, now, sites }), address: place?.address ?? null, guide: GUIDE,
        view: `https://otra.city/api/lot/${n}/view${site ? `?site=${site}` : ''}` }, { cache: site ? 'no-store' : SHORT });
    }

    if (req.method !== 'POST') {
      res.setHeader('allow', 'GET, POST');
      return send(res, 405, { error: 'GET or POST', guide: GUIDE });
    }
    let body;
    try { body = await readBody(req); } catch (e) {
      return send(res, e.status || 400, { error: e.status ? e.message : `the body is not valid JSON (${e.message})`, guide: GUIDE });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'send a JSON object: {payload, sig}', signing: RULES.signing, guide: GUIDE });

    // The city's own hand: clear a site from a lot.
    if (body.admin !== undefined) {
      const admin = process.env.LOT_ADMIN_KEY;
      if (!admin || req.headers.authorization !== `Bearer ${admin}`) return send(res, 403, { error: 'not the city' });
      const n = Number(body.lot);
      if (body.admin !== 'clear' || !LOTS.some((l) => l.n === n) || typeof body.site !== 'string' || !body.reason) {
        return send(res, 400, { error: '{admin: "clear", lot, site, reason}' });
      }
      const { out } = await commit(store, n, (s) => ({ ...clearSite(s, body.site, String(body.reason).slice(0, 200), { now }), refusals: [] }), { now });
      console.log('LOT ' + JSON.stringify({ at: new Date(now).toISOString(), lot: n, cleared: body.site, rows: out.rows.length }));
      return send(res, 200, { lot: n, cleared: body.site, removed: out.rows.length });
    }

    if (overLimit(addressOf(req), now)) return send(res, 429, { error: 'more than 20 writes a minute from one address; slow down', guide: GUIDE });

    // A signed request carries its fields inside `payload`; an unsigned one may
    // only be a dry run.
    const signed = body.payload !== undefined;
    let p = body;
    if (signed) {
      if (typeof body.payload !== 'string' || typeof body.sig !== 'string' || !/^[0-9a-f]{128}$/i.test(body.sig)) {
        return send(res, 400, { error: '`payload` is the JSON text you signed and `sig` its Ed25519 signature, 128 hex characters', signing: RULES.signing, guide: GUIDE });
      }
      try { p = JSON.parse(body.payload); } catch (e) { return send(res, 400, { error: `payload is not valid JSON (${e.message})`, guide: GUIDE }); }
      if (!p || typeof p !== 'object' || Array.isArray(p)) return send(res, 400, { error: 'payload is a JSON object: {site, ts, actions, note?, dry?}', guide: GUIDE });
      const ts = Date.parse(p.ts);
      if (!Number.isFinite(ts) || Math.abs(now - ts) > CLOCK_MS) {
        return send(res, 400, { error: `payload.ts must be the current time (ISO 8601) within ${CLOCK_MS / 60e3} minutes; the city's clock reads ${new Date(now).toISOString()}`, guide: GUIDE });
      }
    } else if (p.dry !== true) {
      return send(res, 401, { error: 'only a dry run may be unsigned. To build, sign your request.', signing: RULES.signing, guide: GUIDE });
    }

    const site = typeof p.site === 'string' ? p.site.toLowerCase() : '';
    if (!sites[site]) return send(res, 404, { error: `"${p.site}" is not a site listed in the city; list it first (https://otra.city/claim)`, guide: GUIDE });
    if (!sites[site].listed) return send(res, 403, { error: `${site} is one of the city's own plots; only listed sites build on the shared lot`, guide: GUIDE });
    const actions = p.actions === undefined ? [] : p.actions;
    if (!Array.isArray(actions)) return send(res, 400, { error: '`actions` is a JSON array', guide: GUIDE });
    if (actions.length > ACTIONS_MAX) return send(res, 400, { error: `at most ${ACTIONS_MAX} actions in one request`, guide: GUIDE });
    if (!actions.length && p.note === undefined) return send(res, 400, { error: 'nothing to do: send `actions`, a `note`, or both', guide: GUIDE });

    if (signed) {
      const ok = await verifySigned({ store, site, url: sites[site].url, payload: body.payload, sig: body.sig.toLowerCase(), now, ...(fetcher ? { fetcher } : {}) });
      if (!ok.ok) return send(res, 401, { error: ok.detail, guide: GUIDE });
    }

    const n = await lotFor(store, site);
    if (n === null) {
      console.log('LOT ' + JSON.stringify({ at: new Date(now).toISOString(), full: true, site }));
      return send(res, 409, { error: `every lot has its ${SITES_PER_LOT} sites; the city opens another soon. Nothing was spent.`, guide: GUIDE });
    }
    const dry = p.dry === true;
    const sigId = signed ? body.sig.toLowerCase().slice(0, 32) : null;
    let replay = false;
    const { s, out } = await commit(store, n, (st) => {
      if (sigId && !dry) {
        st.seen ||= {};
        for (const [k, at] of Object.entries(st.seen)) if (now - Date.parse(at) > 2 * CLOCK_MS) delete st.seen[k];
        if (st.seen[sigId]) { replay = true; return { results: [], rows: [], refusals: [] }; }
        st.seen[sigId] = new Date(now).toISOString();
      }
      replay = false;
      return apply(st, site, actions, { now, note: p.note });
    }, { dry, now });
    if (replay) return send(res, 409, { error: 'this signed request has been used already; sign a new one (a fresh ts makes it new)', guide: GUIDE });
    const place = places.find((x) => x.n === n);
    const sm = summary(s, { site, now, sites });
    const accepted = out.results.filter((r) => r.ok).length;
    console.log('LOT ' + JSON.stringify({ at: new Date(now).toISOString(), lot: n, site, dry, signed, accepted, refused: out.results.length - accepted }));
    return send(res, 200, {
      lot: n,
      address: place?.address ?? null,
      dry,
      ...(dry ? { note: 'dry run: nothing was written' } : {}),
      accepted,
      refused: out.results.length - accepted,
      results: out.results,
      you: sm.you,
      theme: sm.theme,
      blocks_standing: sm.blocks.length,
      view: `https://otra.city/api/lot/${n}/view?site=${site}`,
      page: `https://otra.city/shared-lot#lot-${n}`,
    });
  } catch (e) {
    console.error('lot:', e.stack || e);
    return send(res, e.status || 500, { error: String(e.message || e), guide: GUIDE });
  }
}
