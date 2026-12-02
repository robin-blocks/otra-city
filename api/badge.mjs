// GET /badge/<slug>.svg — the badge a listing pastes on its own site
// (lib/badge.mjs has the why). vercel.json rewrites /badge/:file here.
//
// Always an image, never an error page: a README that embeds a slug which is
// not live yet, was mistyped, or was taken down still shows the generic badge
// instead of a broken-image icon. The address appears once the slug is on the
// street, read from the manifest deployed alongside this function — so the
// CDN copy is only ever as stale as the deployment it belongs to.
//
// Once people have come by, a third segment says how many this week
// (lib/footfall.mjs). It is the one number an owner sees without coming to
// look, on their own page, and it moves. Reading it may not hold the image
// up: if the store is slow or missing, the badge goes out without it.
import { readFileSync } from 'node:fs';
import { renderBadge, SLUG_RE } from '../lib/badge.mjs';
import { cityStore, within } from '../lib/city-store.mjs';
import { visitsFor, badgeLine } from '../lib/footfall.mjs';

const MANIFEST = () => JSON.parse(readFileSync(new URL('../public/plots/index.json', import.meta.url), 'utf8'));

export function addressFor(slug, manifest) {
  if (!SLUG_RE.test(slug)) return null;
  return (manifest.lots || []).find((l) => l.slug === slug)?.address || null;
}

export default async function handler(req, res, { store = cityStore() } = {}) {
  const url = new URL(req.url, 'http://x');
  const slug = (url.searchParams.get('file') || '').toLowerCase().replace(/\.svg$/, '');
  let address = null;
  try { address = slug ? addressFor(slug, MANIFEST()) : null; } catch (e) { console.error('badge manifest:', e.message || e); }
  const visits = address && store ? await within(800, visitsFor(store, slug)) : null;
  res.statusCode = 200;
  res.setHeader('content-type', 'image/svg+xml; charset=utf-8');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('access-control-allow-origin', '*');
  // short for viewers and image proxies (GitHub's camo honours it), so a
  // badge pasted before going live picks up its address within minutes; the
  // CDN keeps it an hour, so the week's count is never more than an hour old
  res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  res.end(renderBadge(address, badgeLine(visits)));
}
