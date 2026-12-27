// Visits: how many people came by each shop.
//
// The owner of a listing had no way to know whether anybody ever saw it, so
// there was nothing to come back to the city for. Now each shop has a count,
// on its badge, its listing page and GET /api/plots/<slug>, and it moves.
//
// What is counted, from the 3D city at otra.city only (never an embed, a
// preview or a test run), each at most once per visitor per shop per day:
//
//   passed     walked past the shop (stood within a few metres of its front)
//   opened     opened its board in the street or its card on the map
//   followed   followed the link to the shop's own site, from the street, the
//              map card or the listing page
//
// A "visit" is one visitor on one day, whatever they did. A visitor is a
// one-way hash of their address and user-agent with a key that is different
// every day, made and thrown away inside the request: no IP address and no
// user-agent is stored, nothing is set in the browser, and the same person is
// a different hash tomorrow. Known bots and crawlers are not counted.
//
// Storage (lib/city-store.mjs): one tiny file per visitor, shop, day and kind,
// named by the hash, so a visitor who walks past twice still writes the same
// file. Every few hours the days that are over are counted into one summary
// (`visits/days.json`, 35 days kept) and their files deleted.
import { createHash } from 'node:crypto';
import { readJson } from './city-store.mjs';

// Launch events use daily deduplication but never add a public visit.
const launchEvents = ['download', 'copy', 'referred', 'launchfollow', 'packview', 'copyfailed', 'videostart', 'videoready', 'videodownload', 'videofailed', 'groupview','groupcopy','groupopen','groupvisit','groupfollow','facebookvisit', 'facebookfollow', 'linkedinvisit', 'linkedinfollow'];
export const KINDS = ['passed', 'opened', 'followed', ...launchEvents];
export const KEEP_DAYS = 35;
const RAW = 'visits/raw/';
const DAYS = 'visits/days.json';
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (day, n) => dayOf(Date.parse(`${day}T00:00:00Z`) + n * 86400e3);

// Not people. A link unfurler, a crawler or a script reading the page is not
// somebody walking down the street.
const BOT = /bot|crawl|spider|slurp|preview|fetch|curl|wget|python|node|go-http|headless|lighthouse|monitor|scan/i;
export const isBot = (ua) => !ua || BOT.test(ua);

export function visitorKey({ ip, ua, day, secret }) {
  return createHash('sha256').update(`${secret}|${day}|${ip || ''}|${ua || ''}`).digest('hex').slice(0, 16);
}

export function salt() {
  return process.env.VISITS_SALT || process.env.BLOB_READ_WRITE_TOKEN || 'otra-city-local';
}

/** Write one visit. Same visitor, shop, day and kind → the same file. */
export async function record(store, { slug, kind, ip, ua, now = Date.now(), secret = salt() }) {
  if (!SLUG_RE.test(slug || '') || !KINDS.includes(kind)) return null;
  const day = dayOf(now);
  const path = `${RAW}${day}/${slug}/${kind}~${visitorKey({ ip, ua, day, secret })}`;
  await store.write(path, '1', 'text/plain');
  return path;
}

const parseRaw = (p) => {
  const m = /^visits\/raw\/(\d{4}-\d{2}-\d{2})\/([a-z0-9-]+)\/([a-z]+)~([0-9a-f]{16})$/.exec(p);
  return m && KINDS.includes(m[3]) ? { day: m[1], slug: m[2], kind: m[3], key: m[4] } : null;
};

/** day -> slug -> { visits, passed, opened, followed } from raw paths */
export function countRaw(paths) {
  const keys = {};
  const out = {};
  for (const p of paths) {
    const r = parseRaw(p);
    if (!r) continue;
    const c = ((out[r.day] ??= {})[r.slug] ??= { visits: 0, passed: 0, opened: 0, followed: 0 });
    c[r.kind] = (c[r.kind] || 0) + 1;
    if (launchEvents.includes(r.kind)) continue;
    const seen = ((keys[r.day] ??= {})[r.slug] ??= new Set());
    if (!seen.has(r.key)) { seen.add(r.key); c.visits++; }
  }
  return out;
}

/**
 * Count every finished day into the summary and delete its files. Safe to run
 * twice: a day already counted is never counted again, only cleaned up.
 */
export async function rollup(store, { now = Date.now() } = {}) {
  const today = dayOf(now);
  const summary = (await readJson(store, DAYS)) || { rolled_through: null, days: {} };
  const raw = await store.list(RAW);
  const done = raw.filter((p) => { const r = parseRaw(p); return r && r.day < today; });
  const counted = countRaw(done.filter((p) => !summary.rolled_through || parseRaw(p).day > summary.rolled_through));
  for (const [day, slugs] of Object.entries(counted)) summary.days[day] = slugs;
  const yesterday = addDays(today, -1);
  if (!summary.rolled_through || summary.rolled_through < yesterday) summary.rolled_through = yesterday;
  const oldest = addDays(today, -KEEP_DAYS);
  for (const day of Object.keys(summary.days)) if (day < oldest) delete summary.days[day];
  summary.updated_at = new Date(now).toISOString();
  await store.write(DAYS, JSON.stringify(summary));
  // stray names (anything that does not parse) go too, so the prefix stays clean
  const strays = raw.filter((p) => !parseRaw(p));
  await store.remove([...done, ...strays]);
  return { days_counted: Object.keys(counted).length, files_removed: done.length + strays.length, rolled_through: summary.rolled_through };
}

// The summary is read on every badge and listing page, so an instance keeps
// it for a few minutes.
let cache = null;
const CACHE_MS = 5 * 60e3;
async function days(store, now) {
  if (cache && now - cache.at < CACHE_MS) return cache.value;
  const value = (await readJson(store, DAYS)) || { rolled_through: null, days: {} };
  cache = { at: now, value };
  return value;
}
export function forgetCache() { cache = null; }

const zero = () => ({ visits: 0, passed: 0, opened: 0, followed: 0 });
const add = (a, b) => { for (const k of Object.keys(a)) a[k] += b?.[k] || 0; return a; };

/**
 * One shop's numbers: the last 7 days and the last 30, today included.
 * `since` is the first day the city has numbers for, so a reader can tell
 * "nobody came" from "counting started yesterday".
 */
export async function visitsFor(store, slug, { now = Date.now() } = {}) {
  if (!SLUG_RE.test(slug || '')) return null;
  const today = dayOf(now);
  const s = await days(store, now);
  const week = zero();
  const previous = zero();
  const previousFrom = addDays(today, -13);
  const month = zero();
  const weekFrom = addDays(today, -6);
  const monthFrom = addDays(today, -29);
  for (const [day, slugs] of Object.entries(s.days || {})) {
    if (day < monthFrom || day > today) continue;
    add(month, slugs[slug]);
    if (day >= weekFrom) add(week, slugs[slug]);
    else if (day >= previousFrom) add(previous, slugs[slug]);
  }
  // the days not rolled up yet: normally today, and yesterday early on
  for (let day = s.rolled_through ? addDays(s.rolled_through, 1) : weekFrom; day <= today; day = addDays(day, 1)) {
    if (day < monthFrom) continue;
    const live = countRaw(await store.list(`${RAW}${day}/${slug}/`))[day]?.[slug];
    add(month, live);
    if (day >= weekFrom) add(week, live);
    else if (day >= previousFrom) add(previous, live);
  }
  const known = Object.keys(s.days || {}).sort();
  return { week, month, previous_week: known[0] <= previousFrom ? previous : null, through: today, since: known[0] || s.rolled_through || today };
}

/** "21 visits this week" — or null when there is nothing honest to say yet */
export function badgeLine(v) {
  const n = v?.week?.visits || 0;
  if (!n) return null;
  return `${n} visit${n === 1 ? '' : 's'} this week`;
}
