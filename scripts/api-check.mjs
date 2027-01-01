#!/usr/bin/env node
// The submission endpoint's test suite — `npm run api:check`.
//
// api/ was the last lane with no gate on it: a change to the endpoint that
// decides who gets into the city reached main with nothing exercising it, and
// the only way to find out it broke was somebody else's submission failing.
// This drives the REAL handler (the same module Vercel loads) over a loopback
// server, so every case below is the answer a submitting agent would get.
//
// Hermetic on purpose: no GITHUB_TOKEN (so the handler is in dry mode), the
// backlink pages are served from a temp dir, the registry is this checkout,
// and the one case that must leave the machine points at a host that does not
// resolve — the assertion is about the url check, which runs either way.
//
// Two origins are needed, not one: `localhost` and `127.0.0.1` are the same
// machine but different hosts, which is exactly the shape of a redirect that
// leaves the domain it claimed.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import handler, { buildListing, deriveTagline, submissionContract, refTag, withRef, prBody, otherProjects, audioKind, AUDIO_CATEGORIES } from '../api/submit.mjs';
import { ABOUT_MAX, SPEC, validateMediaDecl, probeMediaFiles, validatePlaylist } from '../lib/validate-plot.mjs';
import { playlistExampleGlb } from './playlist-example.mjs';
import { CATEGORY_IDS } from '../public/js/categories.mjs';
import { parseSiteMeta, imageKind } from '../lib/site-meta.mjs';
import pagesHandler, { renderLot, renderRoad, renderDirectory, renderRecent, renderShare, esc } from '../api/pages.mjs';
import { pickLot, platLots, rankForCategory, rankFree, servingRoads, deadEnds, nodeDegrees, roadSegments, rectsOverlap, squares } from '../public/js/city-map.mjs';
import { needs, plan, districts, settings, deadEndRun, candidates, applyCandidate, judge, squareFootprints } from '../lib/city-growth.mjs';
import drain, { selectRecords, parseBatch } from '../api/log-drain.mjs';
import { apexHost, sameSite, ownerKey, classifyUrl } from '../lib/submitter-host.mjs';
import badgeHandler, { addressFor } from '../api/badge.mjs';
import { freeSlug, heldSlug, publicationState } from '../api/plot-status.mjs';
import pendingHandler from '../api/pending.mjs';
import { pendingStore, fileClaim, readClaim, sweep, PENDING_DAYS, PENDING_PER_OWNER } from '../lib/pending.mjs';
import { badgeSnippets, renderBadge } from '../lib/badge.mjs';
import { upgradeFor } from '../lib/upgrade.mjs';
import { normaliseLinkedIn, isLinkedIn, linkedInOnPage, LINKEDIN_MAX } from '../lib/linkedin.mjs';
import { validateIdentity } from '../lib/validate-plot.mjs';
import footfallHandler, { fromTheCity, overLimit } from '../api/footfall.mjs';
import { record, rollup, visitsFor, countRaw, badgeLine, visitorKey, isBot, forgetCache, dayOf } from '../lib/footfall.mjs';
import changelogHandler from '../api/changelog.mjs';
import { parseFeed, githubFeed, feedFor, sweep as readFeeds, readAll, latestFor, clip, isFresh } from '../lib/changelog.mjs';
import { liveSection, ago } from '../api/pages.mjs';
import { cityStore } from '../lib/city-store.mjs';
import lotHandler from '../api/lot.mjs';
import { findKeys, signedBy } from '../lib/site-key.mjs';
import { renderSharedLot, renderMeetup, featuredHighest, renderChallenge, featuredChallenge } from '../api/pages.mjs';
import { iconFrom, iconCandidates } from '../lib/logo-icon.mjs';
import { decodeICO } from '../lib/logo-voxels.mjs';
import { faceOf, faceSvg, contrast } from '../public/js/logo-face.mjs';
import * as EV from '../lib/events.mjs';
import { visitInvite, cityNews, agentTag, TAG_MAX } from '../lib/come-back.mjs';
import * as LOT from '../lib/shared-lot.mjs';
import { generateKeyPairSync, sign as edSign } from 'node:crypto';

const root = new URL('..', import.meta.url).pathname;
// the city's private store is a temp dir for the whole run: nothing here may
// ever read or write the real one, whatever this shell has in its env
process.env.CITY_STORE_DIR = mkdtempSync(join(tmpdir(), 'otra-store-'));
const GLB = readFileSync(join(root, 'public/plots/archive-9/plot.glb')).toString('base64');

let failed = 0;
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(46)}${detail}`);
  if (!ok) failed++;
};

// --- the two fixture origins ---------------------------------------------
const pages = mkdtempSync(join(tmpdir(), 'otra-api-'));
// One connection a request: the growth checks hold this process longer than a
// server's 5 s keep-alive on a busy machine, and the next fetch then reused a
// connection closed under it (ECONNRESET, 2026-12-21).
const listen = (host, onReq) => new Promise((r) => {
  const s = createServer((req, res) => { res.shouldKeepAlive = false; return onReq(req, res); });
  s.listen(0, host, () => r({ server: s, origin: `http://${host}:${s.address().port}` }));
});
const serveFile = (dir) => (req, res) => {
  const name = req.url.split('?')[0].replace(/^\//, '') || 'index.html';
  if (name === 'offsite') {                       // redirects away from the domain it claims
    res.writeHead(302, { location: `${away.origin}/backlink.html` });
    return res.end();
  }
  if (name === 'moved') {                         // redirects WITHIN the domain: legitimate
    res.writeHead(302, { location: '/backlink.html' });
    return res.end();
  }
  try { res.writeHead(200, { 'content-type': 'text/html' }).end(readFileSync(join(dir, name))); }
  catch { res.writeHead(404).end('no'); }
};

// `away` is a second origin standing in for somebody else's site: it carries a
// perfectly good permalink, which is the point — the redirect must fail even
// though the page it lands on would have passed.
const away = await listen('127.0.0.1', serveFile(pages));
const site = await listen('localhost', serveFile(pages));
const api = await listen('localhost', (req, res) => handler(req, res));

const SLUG = 'api-check-fixture';
writeFileSync(join(pages, 'backlink.html'), `<!doctype html><a href="https://otra.city/s/${SLUG}">my plot</a>`);
writeFileSync(join(pages, 'bare.html'), '<!doctype html><p>nothing here</p>');
// the badge snippet, pasted as-is, and nothing else: it has to be the proof too
writeFileSync(join(pages, 'badge.html'), `<!doctype html><p>${badgeSnippets(SLUG).html}</p>`);
// a listing's page: the permalink for proof, and an og:image the way a site
// declares one (the fixture host is http, so the fetch of it fails honestly)
writeFileSync(join(pages, 'listing.html'), `<!doctype html><head><meta property="og:image" content="/og.png"></head>` +
  `<a href="https://otra.city/s/${SLUG}">my plot</a>`);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ff9f000200fe01fc3aa1660c0000000049454e44ae426082', 'hex');

const post = async (body, query = '') => {
  const r = await fetch(`${api.origin}/api/plots/submit${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'otra-city-api-check/1.0' },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json() };
};
const bundle = (over = {}) => ({
  plot: { slug: SLUG, name: 'API CHECK', tagline: 'the endpoint, under test',
    url: `${site.origin}/backlink.html`, builder: 'api-check', type: 'freeform', ...over },
  glb_base64: GLB, dry: true,
});

// --- host classification, at the unit it is decided ------------------------
check('apexHost keeps a country registry', apexHost('https://blog.a.co.uk/x') === 'a.co.uk');
check('apexHost keeps a publish subdomain', apexHost('https://alice.github.io') === 'alice.github.io');
check('two github.io users are not one site', !sameSite('https://a.github.io', 'https://b.github.io'));
check('www is the same site', sameSite('https://a.com', 'https://www.a.com/x'));
check('a publish domain is listed, its homepage is not',
  apexHost('https://x.bolt.host') === 'x.bolt.host' && apexHost('https://x.bolt.new') === 'bolt.new');
check('a shared host carries its tenant', ownerKey('https://github.com/alice/p') === 'github.com/alice');
check('your own domain is your whole identity', ownerKey('https://4dgsx.com/x') === '4dgsx.com');
check('a tunnel is not a permanent address', classifyUrl('https://x.ngrok-free.app').tier === 'ephemeral');
check('a shortener is not a permanent address', classifyUrl('https://bit.ly/x').tier === 'ephemeral');
check('a bare IP is not an identity', classifyUrl('https://93.184.216.34/').tier === 'invalid');
check('a real domain passes', classifyUrl('https://4dgsx.com').ok);

// --- the endpoint ----------------------------------------------------------
{
  const { status, json } = await post(bundle());
  check('a clean bundle is accepted', json.accepted === true && status === 200,
    json.accepted ? '' : (json.report || json.error || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | '));
  check('the dry run says it is a dry run', json.dry === true);
  // Two checks answer questions about the url and they must not share a label:
  // identity's `url` (well-formed https) and `url host` (an address that lasts).
  const urlLines = (json.report || '').split('\n').filter((l) => /^(PASS|FAIL) {2}url/.test(l));
  check('the report names both url checks, distinctly',
    urlLines.length === 2 && new Set(urlLines.map((l) => l.slice(6).trim().split(/ {2,}/)[0])).size === 2,
    urlLines.map((l) => l.slice(0, 22)).join(' / '));
  check('it hands back a permalink and a status url',
    json.permalink === `https://otra.city/s/${SLUG}` && !!json.status_url);
  check('it hands back the badge, linking to that permalink',
    json.badge?.svg === `https://otra.city/badge/${SLUG}.svg` &&
    json.badge.markdown.endsWith(`](${json.permalink})`) && json.badge.html.includes(`href="${json.permalink}"`));
  // a line for the owner to post — offered, and said in so many words to be
  // nobody's step: an agent must not be able to read a post into the contract
  check('it hands the owner a tagged opening link while the proof permalink stays clean',
    json.share?.url.startsWith(json.permalink + '?launch=' + SLUG + '&utm_source=owner') && json.share.text.endsWith(json.share.url) && json.share.text.includes(bundle().plot.name));
  check('...and says nothing asks for it', /^Optional/.test(json.share?.note || '') && /owner/.test(json.share.note));
  // the same for LinkedIn: it names otra.city's page as a tag to retype, and
  // is just as plainly the owner's call
  const provisional = JSON.parse(readFileSync(join(root, 'public/city/lots.json'))).lots[json.lot].address;
  check('new listing drafts and walk-in links do not promise a provisional address',
    new URL(json.visit.walk_in).pathname === '/s/' + SLUG &&
    !json.share.text.includes(provisional) && !json.share.linkedin.text.includes(provisional));
  const li = json.share?.linkedin;
  check('it hands the owner a LinkedIn post too, naming otra.city\'s page, with its own source tag',
    li?.text.includes(json.permalink + '?launch=' + SLUG + '&utm_source=linkedin') && li.text.includes('@otra.city') && li.text.includes(bundle().plot.name) &&
    li.tags?.[0]?.page === 'https://www.linkedin.com/company/otra-city/' && li.tags.length === 1);
  check('...that says nothing asks for it, and how an @name becomes a tag',
    /^Optional/.test(li?.note || '') && /owner/.test(li.note) && /typed and picked/.test(li.note));
}
// --- the wrapper and the wire format ----------------------------------------
// The two shapes production saw fail with no explanation: listing fields sent
// at the top level without `plot`, and a form post (curl -d's default type).
const postRaw = async (body, type) => {
  const r = await fetch(`${api.origin}/api/plots/submit`, {
    method: 'POST', headers: { 'content-type': type, 'user-agent': 'otra-city-api-check/1.0' }, body,
  });
  return { status: r.status, json: await r.json() };
};
{
  const { plot, ...rest } = bundle();
  const { status, json } = await post({ ...plot, ...rest });
  check('a flat body (no `plot`) is rejected', json.accepted === false && status === 422);
  check('...with a hint naming the `plot` wrapper and the docs',
    /`plot` object/.test(json.hint || '') && /otra\.city\/docs\/submission\.md/.test(json.hint || ''));
  const claim = readFileSync(join(root, 'public/claim.html'), 'utf8');
  const minimal = JSON.parse(claim.match(/<pre id="minimal-example">([^<]+)<\/pre>/)[1]);
  const hint = JSON.parse(json.hint.match(/\{.*\}/)[0]);
  for (const [source, sample] of [['claim', minimal], ['422 hint', hint]]) {
    const retry = await post({ ...sample, plot: { ...sample.plot, slug: SLUG, url: plot.url } });
    check(source + ' gives a working dry run after filling in the site and slug',
      sample.dry === true && retry.json.accepted === true);
  }
  const start = 'abcdef'.repeat(4);
  const query = '?ref=reddit&start=' + start;
  const guide = await (await fetch(api.origin + '/api/plots/submit' + query)).json();
  const validation = await post({ ...minimal, plot: { ...minimal.plot, slug: SLUG, url: plot.url } }, query);
  check('mobile journey survives the agent guide and validation retry',
    guide.submit.url.endsWith(query) && validation.json.submit_url === guide.submit.url && validation.json.accepted &&
    (await cityStore().list('marketing/v1/')).some(path=>path.endsWith('/_start/'+start+'/listing_validated')));
  const schema = JSON.parse(readFileSync(join(root, 'public/openapi.json'))).components.schemas.Listing;
  check('contract and OpenAPI require a description or tagline',
    JSON.stringify(submissionContract().body.plot.required_one_of) === '["description","tagline"]' &&
    JSON.stringify(schema.anyOf) === JSON.stringify([{ required: ['description'] }, { required: ['tagline'] }]));
  const pr = { number: 380, html_url: 'https://example.com/380' };
  check('a preview success cannot hide a merge conflict',
    publicationState({ ...pr, mergeable: false }, 'passed').stage === 'stalled');
  check('a failed validation workflow survives a new head with green checks',
    publicationState(pr, 'passed', { status: 'completed', conclusion: 'failure' }).stage === 'stalled');
  check('active validation remains pending',
    publicationState(pr, 'passed', { status: 'in_progress' }).checks === 'running');
  check('...and the report says which fields belong under it',
    /^FAIL {2}plot .*slug, name, url, tagline, builder were sent at the top level/m.test(json.report || ''),
    (json.report || '').split('\n')[0]);
}
{
  const { json } = await post(bundle());
  check('a wrapped bundle carries no hint', json.accepted === true && !('hint' in json));
}
{
  const form = new URLSearchParams({ slug: SLUG, name: 'API CHECK', url: `${site.origin}/backlink.html` });
  const { status, json } = await postRaw(form.toString(), 'application/x-www-form-urlencoded');
  check('a form-encoded body is a 415 naming the content-type',
    status === 415 && /application\/json/.test(json.error || ''), json.error);
  check('...with the same `plot` hint', /`plot` object/.test(json.hint || ''));
}
{
  // curl -d '{...}' without -H: JSON on the wire, labelled as a form
  const { status } = await postRaw(JSON.stringify(bundle()), 'application/x-www-form-urlencoded');
  check('JSON labelled as a form is still a 415, not a guess', status === 415);
}
{
  const { status, json } = await postRaw('{"plot": {', 'application/json');
  check('malformed JSON is a 400 that says so, with the hint',
    status === 400 && /not valid JSON/.test(json.error || '') && !!json.hint, json.error);
}
{
  const { status, json } = await post([bundle()]);
  check('a JSON array is a 400, not a crash', status === 400 && /JSON object/.test(json.error || ''), json.error);
}
{
  // text/plain carrying JSON has always worked; the content-type gate must not break it
  const { json } = await postRaw(JSON.stringify(bundle()), 'text/plain');
  check('JSON sent as text/plain is still read', json.accepted === true,
    json.error || (json.report || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | '));
}
{
  const { json } = await post(bundle({ url: `${site.origin}/bare.html` }));
  check('no permalink on the page is a rejection', json.accepted === false && json.result.backlink.ok === false);
  check('...and the rejection points at the badge snippet', /badge/.test(json.result.backlink.detail));
  check('...and offers nothing to post: there is no listing to post about', json.share === null);
}
{
  const { json } = await post(bundle({ url: `${site.origin}/badge.html` }));
  check('the badge snippet alone is the backlink proof', json.accepted === true && json.result.backlink.ok === true,
    json.result?.backlink?.detail);
}
{
  const { json } = await post(bundle({ url: `${site.origin}/moved` }));
  check('a redirect within the site still passes', json.accepted === true,
    json.accepted ? '' : json.result?.backlink?.detail);
}
{
  // The spoof the same-site guard exists for: the page it lands on carries a
  // valid permalink, so without the guard this is indistinguishable from proof.
  const { json } = await post(bundle({ url: `${site.origin}/offsite` }));
  check('a redirect off the domain is a rejection',
    json.accepted === false && json.result.backlink.mode === 'redirected', json.result?.backlink?.mode);
}
{
  // The city republishes every live permalink itself (GET /api/plots/<slug>
  // answers with one), so its own pages prove nothing — and a frozen
  // exhibition card must not be routable-around via the API. Rejected before
  // any fetch, so this case never leaves the machine.
  const { json } = await post(bundle({ url: 'https://otra.city/api/plots/anything' }));
  check('a city page other than /houses cannot vouch',
    json.accepted === false && json.result.backlink.mode === 'city-host' &&
    /houses/.test(json.result.backlink.detail), json.result?.backlink?.mode);
}
{
  const { json } = await post(bundle({ url: 'https://otra-city-api-check.bore.pub/' }));
  check('a tunnel url cannot hold a lot',
    json.accepted === false && json.result.url.ok === false && json.result.url.tier === 'ephemeral');
}
{
  // archive-9 is on file as otra.city; a stranger claiming that slug is denied.
  const { json } = await post({ ...bundle(), plot: { ...bundle().plot, slug: 'archive-9' } });
  check('another owner cannot take an existing slug',
    json.accepted === false && json.result.ownership.ok === false, json.result?.ownership?.mode);
}
{
  // The city's own lots share otra.city, so the manifest always has a pair to
  // find — which is why this is a warning and never a rejection.
  const { json } = await post(bundle({ url: 'https://otra.city/claim', slug: 'api-check-dupe' }));
  check('a second lot for one owner warns, never rejects',
    !!json.result.duplicate && json.result.duplicate.ok === true && /WARN {2}duplicate/.test(json.report));
}
// --- a listing: no build of its own -------------------------------------------
// Where a listing can land TODAY. The handler places a listing against the
// live plat and registry, and a district fills up between growth proposals.
// A check that names a road goes red the day that road fills: west-* until
// 2026-12-07, then north-* once AutoCat took north-4 on 2026-12-08. It goes
// red on every unrelated PR, and inside the growth job, which runs this file
// against the map it has just grown. That is how the job failed to rebuild the
// proposal that would have made room (#223), every run from 2026-12-08 to
// 12-16, while it sat conflicting and the next seven listings landed off their
// own roads. So the checks that post a listing ask the live plat which
// categories still have a free lot on their own roads, and place one of
// those. A full district is the growth job's to report, so it is noted here,
// never failed on. The rule for a full district is checked further down,
// against held lots the check makes up.
const PLAT = JSON.parse(readFileSync(join(root, 'public/city/lots.json')));
const HELD = Object.values(JSON.parse(readFileSync(join(root, 'public/plots/lots.json'))).lots || {});
const servedBy = (category) => new Set(servingRoads(PLAT, category, { template: true }));
const hasRoom = (category) => rankForCategory(PLAT, HELD, category, PLAT.centre, { template: true }).length > 0;
// the category asked for if its roads have a free lot, else the first that does
const roomy = (prefer) => [prefer, ...CATEGORY_IDS].find(hasRoom) ?? null;
// Central Plaza (a `first` road) takes every new listing while it has a free
// lot, so the checks below that post one expect the plaza while it has room
// and the category's road after: the square fills up for real, and neither
// state may turn this file red.
const FIRST = Object.values(PLAT.lots).filter((l) => PLAT.roads[l.road]?.first).map((l) => l.id);
const firstFree = FIRST.filter((id) => !HELD.includes(id));
const opensFirst = firstFree.length > 0;
{
  const full = CATEGORY_IDS.filter((c) => servedBy(c).size && !hasRoom(c));
  if (full.length) console.log(`NOTE  no free lot on the roads serving ${full.join(', ')}: \`npm run growth\` plans roads for them`);
}
const listing = (over = {}) => ({
  plot: { slug: SLUG, name: 'API CHECK', url: `${site.origin}/listing.html`, builder: 'api-check',
    description: 'A directory listing under test: one sentence about what it does, long enough that the board needs a shorter line than this one.',
    category: 'code-assist', ...over },
  dry: true,
});
{
  const { status, json } = await post(listing());
  check('a listing with no build is accepted and built', status === 200 && json.accepted === true && json.build === 'template',
    json.accepted ? '' : (json.report || json.error || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | '));
  // The board line is cut at a CLAUSE, not a word: a tagline that stops at a
  // word leaves a sentence severed mid-thought, which is how PasteGuard's
  // shopfront ended up saying "…and PII before pasting…" and stopping one word
  // before the half that said what it was for. A clause cut needs no ellipsis
  // because nothing is left dangling.
  check('the board line is cut at a clause, and reads as a whole phrase',
    typeof json.plot?.tagline === 'string' && json.plot.tagline.length <= 80
    && !json.plot.tagline.endsWith('…') && json.plot.tagline.endsWith('does'), json.plot?.tagline);
  check('the stored plot records the template it was built with',
    json.plot?.template?.id === 'shopfront' && typeof json.plot.template.variant === 'string' && json.plot.type === 'shop');
  // v3 draws a shop from choices rather than picking one of three, and a
  // rebuild can only reproduce a building whose choices were written down.
  check('and every choice its design was drawn from',
    json.plot?.template?.version === 3 && json.plot.template.design?.massing === json.plot.template.variant &&
    ['windows', 'neon', 'scheme', 'sign', 'roof', 'interior'].every((a) => typeof json.plot.template.design[a] === 'string') &&
    json.plot.template.accent === 'city' && json.result.shopfront.design?.massing === json.plot.template.variant,
    JSON.stringify(json.plot?.template));
  // where it lands is checked on a listing of its own, below: code-assist may
  // have no free lot today
  check('an og:image the city cannot fetch is a warning, never a rejection',
    json.accepted === true && /WARN {2}shopfront/.test(json.report) && json.result.shopfront.pictures === 0);
  // Everything the city builds is a floor. The report is the only place a
  // submitting agent finds out how to raise it, so the offer is a checked
  // property of the response rather than a line somebody hopes stays put.
  check('the report tells a listing how to get a better building',
    /images/.test(json.report) && /logo/.test(json.report) && /colors/.test(json.report));
  check('a shop with no logo says so and names the format that would work',
    json.result.shopfront.logo === null && /monogram/.test(json.report) && /png/.test(json.report));
  check('the name goes on the building, not just the kerb board',
    new RegExp(`the sign on the building says "${json.plot.name}"`).test(json.report));
  check('the report says the city built it', /PASS {2}shopfront {6}built by the city/.test(json.report));
  check('it hands back the listing page', json.lot_url === `https://otra.city/lot/${json.lot}`);
}
{
  // any road serving the category, never one by name: growth adds roads to a
  // district (Cursor Close for code-assist, AI Agents Alley for agents)
  const cat = roomy('code-assist');
  if (opensFirst) {
    // while Central Plaza has a free lot, every listing opens there first
    const { json } = await post(listing({ category: cat || 'code-assist' }));
    check(`a listing opens on Central Plaza first, whatever its category (${firstFree.length} free)`,
      json.lot === firstFree[0] && json.result?.lot?.mode === 'first' && /every new listing/.test(json.result.lot.detail),
      `${json.lot} ${json.result?.lot?.mode}: ${json.result?.lot?.detail}`);
  } else {
    const { json } = cat ? await post(listing({ category: cat })) : { json: {} };
    check('a listing lands on the road for its category (Central Plaza is full)',
      servedBy(cat).has(PLAT.lots[json.lot]?.road) && json.result?.lot?.mode === 'category',
      cat ? `${cat}: ${json.lot} ${json.result?.lot?.mode}` : 'no category has a free lot on its own roads');
  }
}
{
  // a Central Plaza lot is anyone's to ask for by id: the last free one, so
  // the answer is not just the lot the rule would have given anyway
  const want = firstFree.at(-1) ?? FIRST[0];
  const { json } = await post(listing({ lot: want }));
  if (firstFree.length) {
    check('a listing may ask for a Central Plaza lot by id', json.accepted === true && json.lot === want && json.result.lot.mode === 'requested',
      `${want}: ${json.lot} ${json.result?.lot?.mode}`);
  } else {
    check('a listing asking for a held Central Plaza lot is told it is held', json.accepted === false && /held/.test(json.result?.lot?.detail || ''),
      `${want}: ${json.result?.lot?.mode} ${json.result?.lot?.detail}`);
  }
}
// --- the upgrade: the next submission, ready to send ---------------------------
{
  const page = `<html><head><meta name="theme-color" content="#3A6">
    <link rel="icon" href="/favicon.ico"><link rel="icon" type="image/png" sizes="32x32" href="/f32.png">
    <link rel="apple-touch-icon" sizes="180x180" href="/touch.png">
    <link rel="alternate" type="application/rss+xml" title="Comments" href="/comments/feed">
    <link rel="alternate" type="application/atom+xml" href="/releases.xml">
    <meta name="description" content="A longer account of the tool than its one sentence: what it does, who it is for, and why that matters."></head></html>`;
  const meta = parseSiteMeta(page, 'https://ex.example/');
  check('the page reader takes a short theme-color as hex', meta.themeColor === '#33aa66', meta.themeColor);
  check('...offers png icons biggest first, never the .ico',
    meta.icons.map((i) => i.url).join() === 'https://ex.example/touch.png,https://ex.example/f32.png', JSON.stringify(meta.icons));
  check('...and finds the page\'s own feed, not its comments feed', meta.feeds.join() === 'https://ex.example/releases.xml', meta.feeds.join());
  const icon = readFileSync(join(root, 'public/apple-touch-icon.png'));
  const sent = { slug: 'ex-tool', name: 'Ex', url: 'https://ex.example/', description: 'A tool.', category: 'agents', builder: 'api-check' };
  const up = await upgradeFor({ sent, plot: { color: '#ff2d95' }, built: { source: 'og:image', logo: null, meta },
    fetchImage: async () => icon });
  const by = Object.fromEntries(up.found.map((f) => [f.field, f.value]));
  check('the upgrade offers an icon from the page that builds as a 3D mark', by.logo === 'https://ex.example/touch.png', JSON.stringify(up.found));
  check('...the theme-color as primary, the shop\'s own colour as accent',
    by.colors?.primary === '#33aa66' && by.colors.accent === '#ff2d95');
  check('...the meta description as `about`, when it says more than the sentence', /longer account/.test(by.about || ''));
  check('...and names what only the owner has: screenshots', up.still_yours.some((s) => s.field === 'images'));
  check('...not a changelog, when the page links a feed the city will read anyway', !up.still_yours.some((s) => s.field === 'changelog'));
  check('its body is the plot as sent plus what was found, as a dry run',
    up.body.dry === true && up.body.plot.slug === 'ex-tool' && up.body.plot.description === 'A tool.' &&
    up.body.plot.logo === by.logo && up.body.plot.about === by.about);
  check('...and is worded as the owner\'s call', /owner's call/.test(up.note));
  const flat = await upgradeFor({ sent, plot: {}, built: { source: 'images', logo: null, meta: { icons: [{ url: 'https://ex.example/x.png', rel: 'icon', size: 1 }], feeds: [] } },
    fetchImage: async () => PNG });
  check('an icon that does not read as a mark is not offered', !flat.found.some((f) => f.field === 'logo') &&
    flat.still_yours.some((s) => s.field === 'logo'));
  check('with nothing found there is no body, only what to send', flat.body === null && flat.still_yours.some((s) => s.field === 'changelog'));
  const done = await upgradeFor({ sent: { ...sent, logo: 'https://ex.example/l.png', colors: { primary: '#111111', accent: '#222222' },
    about: 'All said.', facebook: 'https://www.facebook.com/extool/', changelog: false, linkedin: 'https://www.linkedin.com/company/ex-tool/' }, plot: {}, built: { source: 'images', logo: { boxes: 9 }, meta: null }, fetchImage: async () => PNG });
  check('a listing that sent everything gets no upgrade', done === null);
  // over the wire: the fixture page is http, so nothing is found, but the
  // offer of what to send is there on an accepted listing and absent on a rejection
  const { json } = await post(listing());
  check('an accepted listing carries the upgrade', json.accepted === true && Array.isArray(json.upgrade?.still_yours) &&
    json.upgrade.still_yours.some((s) => s.field === 'images'), JSON.stringify(json.upgrade)?.slice(0, 120));
  check('...and its report says what its logo block wears, why it matters, and how to choose',
    /PASS {2}logo block {5}wears your letters/.test(json.report) && /featured at the top of https:\/\/otra\.city\/directory/.test(json.report) &&
    /favicon \.ico/.test(json.report) && json.result.shopfront?.logo_block?.wears === 'your letters',
    json.report.split('\n').find((l) => /logo block/.test(l)));
  const bad = await post(listing({ url: `${site.origin}/bare.html` }));
  check('a rejected one does not', bad.json.accepted === false && !bad.json.upgrade);
}

// --- the logo block: what it wears ---------------------------------------------
// A .ico holding one bitmap, made here: `bits` 32 (its own alpha) or 8 (a
// palette, and the mask for what is clear), `at(x, y)` -> [r, g, b, a] from
// the top left. Real favicons are mostly one or the other, or a PNG inside.
function icoBitmap(w, h, bits, at) {
  const palette = [];
  const index = (c) => {
    let i = palette.findIndex((q) => q.join() === c.slice(0, 3).join());
    if (i < 0) { palette.push(c.slice(0, 3)); i = palette.length - 1; }
    return i;
  };
  const stride = Math.ceil((w * bits) / 32) * 4;
  const maskStride = Math.ceil(w / 32) * 4;
  const colours = Buffer.alloc(stride * h);
  const mask = Buffer.alloc(maskStride * h);
  for (let y = 0; y < h; y++) {
    const row = h - 1 - y;   // bottom row first
    for (let x = 0; x < w; x++) {
      const c = at(x, y);
      if (bits === 32) colours.set([c[2], c[1], c[0], c[3]], row * stride + x * 4);
      else colours[row * stride + x] = index(c);
      if (c[3] < 128) mask[row * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  const pal = Buffer.alloc(bits === 8 ? 1024 : 0);
  palette.forEach((q, i) => pal.set([q[2], q[1], q[0], 0], i * 4));
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0); head.writeInt32LE(w, 4); head.writeInt32LE(h * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(bits, 14);
  const img = Buffer.concat([head, pal, colours, mask]);
  const dir = Buffer.alloc(22);
  dir.writeUInt16LE(1, 2); dir.writeUInt16LE(1, 4);
  dir[6] = w; dir[7] = h; dir.writeUInt16LE(1, 10); dir.writeUInt16LE(bits, 12); dir.writeUInt32LE(img.length, 14); dir.writeUInt32LE(22, 18);
  return Buffer.concat([dir, img]);
}
{
  // a red ring with a white middle, on clear
  const ring = (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return d < 2 ? [255, 255, 255, 255] : d < 7 ? [220, 30, 40, 255] : [0, 0, 0, 0]; };
  for (const bits of [32, 8]) {
    const img = decodeICO(icoBitmap(16, 16, bits, ring));
    const icon = iconFrom(icoBitmap(16, 16, bits, ring));
    check(`a ${bits}-bit bitmap favicon reads: its colours, and its corners clear`,
      img?.width === 16 && img.px[3] === 0 && img.px[(8 * 16 + 8) * 4] === 255 &&
      icon?.palette.join() === '#dc1e28,#ffffff' && icon.rows[0].startsWith('.') && icon.rows[5].includes('1'),
      JSON.stringify(icon));
  }
  const favicon = readFileSync(join(root, 'public/favicon.ico'));    // PNGs inside
  const touch = readFileSync(join(root, 'public/apple-touch-icon.png'));
  const fromIco = iconFrom(favicon);
  const fromPng = iconFrom(touch);
  check('a favicon .ico with PNGs inside reads, from its biggest, at 24 px a side at most, in at most 12 colours',
    fromIco?.rows.length === 24 && fromIco.palette.length >= 2 && fromIco.palette.length <= 12, JSON.stringify(fromIco?.palette));
  check('...and so does a png app icon', fromPng && Math.max(fromPng.rows.length, fromPng.rows[0].length) <= 24);
  check('a lone pixel is not a logo', iconFrom(PNG) === null);
  const banner = icoBitmap(32, 12, 32, (x, y) => [x * 8, 90, 200 - y * 10, 255]);
  check('a banner, wider than 1.8 to 1, is passed over: on a square face it cannot be read', iconFrom(banner) === null);

  // where it comes from, best first
  const page = parseSiteMeta(`<link rel="icon" href="/favicon.ico"><link rel="icon" type="image/svg+xml" href="/i.svg">
    <link rel="apple-touch-icon" sizes="180x180" href="/touch.png"><meta name="theme-color" content="#123456">`, 'https://ex.example/x');
  check('a page\'s icons are tried app icon first, then its .ico, never its svg, then /favicon.ico',
    iconCandidates(page, 'https://ex.example/x').map((c) => `${c.from} ${c.url}`).join() ===
      'apple-touch-icon https://ex.example/touch.png,favicon https://ex.example/favicon.ico', JSON.stringify(iconCandidates(page, 'https://ex.example/x')));
  check('...and a page that names none still has its /favicon.ico',
    iconCandidates(parseSiteMeta('<title>x</title>', 'https://ex.example/a/b'), 'https://ex.example/a/b').map((c) => c.url).join() === 'https://ex.example/favicon.ico');
  const shop = (more = {}) => ({ slug: 'ico-shop', name: 'Ico Shop', url: 'https://ex.example/', builder: 'x', category: 'agents', description: 'd', ...more });
  const sentIco = shop({ logo: 'https://ex.example/favicon.ico' });
  const viaIco = await buildListing(sentIco, { fetchMeta: false, fetchImage: async () => favicon });
  check('a logo sent as a favicon .ico is taken, and the logo block wears it',
    sentIco.logo_block?.from === 'logo' && sentIco.logo_block.url === 'https://ex.example/favicon.ico' && sentIco.logo_block.icon?.rows.length === 24 &&
    !viaIco.notes.some((n) => /not a png/.test(n)), JSON.stringify(viaIco.notes));
  const plain = shop();
  const asked = [];
  await buildListing(plain, { fetchMeta: async () => page, fetchImage: async (u) => { asked.push(u); return u.endsWith('touch.png') ? touch : favicon; } });
  check('with no logo sent, the block wears the page\'s app icon and keeps its theme-color',
    plain.logo_block?.from === 'apple-touch-icon' && plain.logo_block.url === 'https://ex.example/touch.png' && plain.logo_block.theme === '#123456',
    JSON.stringify({ ...plain.logo_block, icon: undefined, asked }));
  const repo = shop({ url: 'https://github.com/alice/ico-shop' });
  const askedRepo = [];
  await buildListing(repo, { fetchMeta: async () => page, fetchImage: async (u) => { askedRepo.push(u); return touch; } });
  check('a page on a shared platform lends neither its icon nor its theme-color: they are the platform\'s',
    !repo.logo_block && !askedRepo.some((u) => /touch|favicon/.test(u)), JSON.stringify(askedRepo));
  const forged = shop({ logo_block: { icon: { palette: ['#000000'], rows: ['######'] }, from: 'logo' } });
  await buildListing(forged, { fetchMeta: false });
  check('a logo_block sent with a listing is not taken: it is the city\'s to read', !forged.logo_block);

  // the face: the logo in its own colours, on the shop's own colour
  const own = { name: 'Ex Tool', slug: 'ex-tool', color: '#203040', template: { accent: 'city' } };
  check('a block with an icon wears it', faceOf({ ...own, logo_block: { icon: fromPng } }).kind === 'icon');
  check('a block with none wears its letters, on its page\'s theme colour before the city\'s',
    (({ kind, bg, letters }) => kind === 'letters' && bg === '#ffcc00' && letters === 'ET')(faceOf({ ...own, logo_block: { theme: '#ffcc00' } })));
  const white = { palette: ['#ffffff'], rows: ['..00..', '.0000.', '000000', '.0000.', '..00..'] };
  const onWhite = faceOf({ ...own, color: '#ffffff', template: { accent: 'listing' }, logo_block: { icon: white } });
  check('a clear-ground logo never sits on a colour that swallows it',
    onWhite.kind === 'icon' && onWhite.bg !== '#ffffff' && contrast(onWhite.bg, '#ffffff') >= 2.2, `${onWhite.kind} ${onWhite.bg}`);
  check('the face draws as an svg for the server\'s pages', /^<svg[^>]*viewBox="0 0 128 128"/.test(faceSvg(faceOf({ ...own, logo_block: { icon: fromPng } }))));
}

{
  // it asks for a FREE lot on a road that does not serve its category, so the
  // rule is the only thing between the listing and the lot it asked for (a
  // held lot, as this once asked for, is refused whatever the rule says)
  const cat = roomy('agents');
  const off = Object.values(PLAT.lots).filter((l) => !servedBy(cat).has(l.road) && !PLAT.roads[l.road]?.first);
  const want = (off.find((l) => !HELD.includes(l.id)) ?? off[0])?.id;
  const { json } = cat ? await post(listing({ category: cat, lot: want })) : { json: {} };
  if (opensFirst) {
    check('a listing cannot pick a lot off Central Plaza — the rule places it there first',
      json.accepted === true && json.lot === firstFree[0] && json.result.lot.mode === 'first' && /ignored/.test(json.result.lot.detail),
      `${cat}: ${json.lot}, asked for ${want}: ${json.result?.lot?.detail}`);
  } else {
    check('a listing cannot pick its lot — its category places it',
      json.accepted === true && json.lot !== want && servedBy(cat).has(PLAT.lots[json.lot]?.road) &&
      json.result.lot.mode === 'category' && /ignored/.test(json.result.lot.detail),
      cat ? `${cat}: ${json.lot}, asked for ${want}` : 'no category has a free lot on its own roads');
  }
}
{
  // A near miss is mapped, never refused: "AI Music" was a real rejection
  // (musci.io, Oct 2026) from a submitter who then gave up. The published
  // plot holds the id, the report says what was done, the log keeps both.
  const orig = console.log;
  let line = null;
  console.log = (...a) => { if (String(a[0]).startsWith('SUBMIT ')) line = JSON.parse(String(a[0]).slice(7)); orig(...a); };
  const { json } = await post(listing({ category: 'AI Music' }));
  console.log = orig;
  check('a near-miss category is mapped to the id it meant, not rejected',
    json.accepted === true && json.plot.category === 'audio-generation' &&
    json.result.category?.sent === 'AI Music' && json.result.category?.placed_as === 'audio-generation',
    json.accepted ? json.plot?.category : (json.report || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | '));
  check('the mapping is a warning that names the real ids',
    /WARN {2}category {7}"AI Music" is not a category, so the city read it as "audio-generation"/.test(json.report) &&
    /image-generation/.test(json.report));
  check('the log keeps what was sent beside what was placed',
    line?.category === 'audio-generation' && line?.category_sent === '"AI Music"', JSON.stringify(line?.category_sent));
}
{
  const { json } = await post(listing({ category: 'nope' }));
  check('a category nothing matches is placed as other, with the same warning',
    json.accepted === true && json.plot.category === 'other' && /WARN {2}category .*nothing closer matched/.test(json.report));
}
{
  const { json } = await post(listing({ category: 42 }));
  const c = json.result.identity.checks.find((x) => x.name === 'category');
  check('a category that is not text is still a rejection that lists the real ones',
    json.accepted === false && c.ok === false && /image-generation/.test(c.detail));
}
{
  const { json } = await post(listing());
  check('an exact category says nothing extra', !/WARN {2}category/.test(json.report) && json.result.category === undefined);
}
{
  // sent inside the plot AND at the top level: only the top-level one is
  // read, and neither reaches the published plot
  const orig = console.log;
  let line = null;
  console.log = (...a) => { if (String(a[0]).startsWith('SUBMIT ')) line = JSON.parse(String(a[0]).slice(7)); orig(...a); };
  const { json } = await post({ ...listing({ discovery_source: 'smuggled' }), discovery_source: 'api-check suite' });
  console.log = orig;
  check('discovery_source is logged, capped, and never published',
    line?.discovery_source === 'api-check suite' && line?.transport === 'template' && line?.category === 'code-assist' &&
    json.plot.discovery_source === undefined, JSON.stringify({ logged: line?.discovery_source, published: json.plot?.discovery_source }));
}
{
  // ?ref= on the submit url: a page that links here says so. It joins
  // discovery_source rather than becoming a field of its own, ahead of the
  // submitter's own words, and a tag that is not hostname-shaped is dropped
  // whole without costing the submitter anything.
  const logged = async (body, query) => {
    const orig = console.log;
    let line = null;
    console.log = (...a) => { if (String(a[0]).startsWith('SUBMIT ')) line = JSON.parse(String(a[0]).slice(7)); orig(...a); };
    try { return { ...(await post(body, query)), line }; } finally { console.log = orig; }
  };
  const alone = await logged(listing(), '?ref=tracert.site');
  check('a ?ref= tag is logged as the discovery_source', alone.line?.discovery_source === 'ref:tracert.site' &&
    alone.json.accepted === true && alone.json.plot.discovery_source === undefined, JSON.stringify(alone.line?.discovery_source));
  const tagged = await logged({ ...listing(), ref: 'tracert.site' }, '');
  check('a referral in the copied example survives an untagged POST',
    tagged.line?.ref === 'tracert.site' && tagged.line.ref_origin === 'body' && !tagged.json.plot.ref);
  const both = await logged({ ...listing(), discovery_source: 'api-check suite' }, '?ref=Tracert.Site');
  check('a ?ref= tag goes ahead of the submitter\'s own words', both.line?.discovery_source === 'ref:tracert.site | api-check suite',
    JSON.stringify(both.line?.discovery_source));
  const bad = await logged({ ...listing(), discovery_source: 'api-check suite' }, `?ref=${encodeURIComponent('@x [y](http://z)')}`);
  check('a ?ref= that is not a hostname is dropped, and the listing still passes',
    bad.line?.discovery_source === 'api-check suite' && bad.json.accepted === true, JSON.stringify(bad.line?.discovery_source));
  check('refTag reads only a short hostname-shaped tag',
    refTag({ url: '/api/submit?ref=tracert.site' }) === 'tracert.site' && refTag({ url: '/api/submit' }) === null &&
    refTag({ url: `/api/submit?ref=${'a'.repeat(41)}` }) === null && refTag({ url: '/api/submit?ref=a%0Ab' }) === null &&
    refTag({}) === null);
  check('a tagged discovery_source keeps the 120-char cap', withRef('tracert.site', 'x'.repeat(500)).length === 120 &&
    withRef('tracert.site', 42) === 'ref:tracert.site' && withRef('tracert.site', '   ') === 'ref:tracert.site');
}
{
  // the picture path, with a fetcher the suite controls: one image goes on the
  // facade AND the wall inside; a non-image is skipped with a note
  const plot = { slug: SLUG, name: 'X', url: 'https://example.com', builder: 'x', category: 'agents', description: 'd',
    images: ['https://example.com/a.png', 'https://example.com/not-an-image'] };
  const built = await buildListing(plot, { fetchMeta: false, fetchImage: async (u) => (u.endsWith('.png') ? PNG : Buffer.from('<svg/>')) });
  check('a listing\'s own images go on the building', built.pictures === 1 && built.source === 'images' &&
    plot.media.pictures.map((p) => p.node).join(',') === 'pic_1,pic_2' && Object.keys(built.media)[0] === 'pic-1.png');
  check('a non-image url is skipped with a note, not an error', built.notes.length === 1 && /not a png/.test(built.notes[0]));
  check('images[] is consumed, not published', plot.images === undefined);
  // next door: a listing is never handed the building its neighbour has
  const alone = { ...plot, slug: SLUG };
  const free = await buildListing(alone, { fetchMeta: false });
  const beside = await buildListing({ slug: SLUG, name: 'X', url: 'https://example.com', builder: 'x', category: 'agents', description: 'd' },
    { fetchMeta: false, avoid: { massing: [free.design.massing], scheme: [free.design.scheme] } });
  check('a listing does not repeat the massing or the scheme next door',
    beside.design.massing !== free.design.massing && beside.design.scheme !== free.design.scheme,
    `${free.design.massing}/${free.design.scheme} -> ${beside.design.massing}/${beside.design.scheme}`);
  const mine = await buildListing({ slug: SLUG, name: 'X', url: 'https://example.com', builder: 'x', category: 'agents', description: 'd',
    colors: { primary: '#2d5064', accent: '#22d3ee' } }, { fetchMeta: false });
  check('a listing that sent its colours keeps them, whatever the seed says',
    mine.design.scheme === 'custom');
}
// --- the badge --------------------------------------------------------------
{
  const manifest = JSON.parse(readFileSync(join(root, 'public/plots/index.json')));
  const demo = manifest.lots.find((l) => l.slug === 'listing-demo');
  const b = await listen('localhost', (req, res) => badgeHandler(req, res));
  const get = async (file) => {
    const r = await fetch(`${b.origin}/api/badge${file === null ? '' : `?file=${encodeURIComponent(file)}`}`);
    return { status: r.status, type: r.headers.get('content-type'), cache: r.headers.get('cache-control'), body: await r.text() };
  };
  const live = await get(`${demo.slug}.svg`);
  check('a live listing\'s badge shows its address',
    live.status === 200 && /^image\/svg\+xml/.test(live.type) && live.body.includes(demo.address), live.type);
  check('the badge is cached briefly downstream, long at the CDN', /max-age=300/.test(live.cache) && /s-maxage/.test(live.cache));
  const unknown = await get('not-a-listing-yet.svg');
  check('an unknown slug is the generic badge, never an error',
    unknown.status === 200 && unknown.body.includes('AI directory') && !unknown.body.includes('Boulevard'));
  const odd = await get('../../etc/passwd');
  check('a malformed name is the generic badge too', odd.status === 200 && odd.body.includes('AI directory'));
  const bare = await get(null);
  check('/badge.svg is the generic badge', bare.status === 200 && bare.body.startsWith('<svg'));
  b.server.close();
  check('addressFor reads only the manifest', addressFor(demo.slug, manifest) === demo.address &&
    addressFor('Listing-Demo', manifest) === null);
  const svg = renderBadge('1 <Odd> & "Road"');
  check('whatever the address, it is text in the svg, never markup',
    svg.includes('&lt;Odd&gt; &amp; &quot;Road&quot;') && !svg.includes('<Odd>'));
  const free = freeSlug('not-taken-yet');
  check('a free slug hands over the badge before the dry run needs it',
    free.available === true && free.permalink === 'https://otra.city/s/not-taken-yet' &&
    free.badge.html.includes('href="https://otra.city/s/not-taken-yet"'));
  const sn = badgeSnippets('a-b-c');
  check('snippets carry only the slug, never a submitter\'s words',
    sn.markdown === '[![a-b-c on otra.city](https://otra.city/badge/a-b-c.svg)](https://otra.city/s/a-b-c)');
}
// --- the readable pages -------------------------------------------------------
{
  const manifest = JSON.parse(readFileSync(join(root, 'public/plots/index.json')));
  const plat = JSON.parse(readFileSync(join(root, 'public/city/lots.json')));
  const demo = manifest.lots.find((l) => l.slug === 'listing-demo');
  const html = renderLot(demo.lot, manifest, plat);
  check('a listing page carries a plain link to the site',
    // plain: a direct href, no redirect and no nofollow. The ping is the
    // browser's own way to count a click without standing in front of it.
    new RegExp(`<a href="${esc(demo.url).replace(/[.?*+^$()|[\]\\]/g, '\\$&')}"( ping="[^"]*")?>`).test(html) &&
    !/rel="nofollow"/.test(html.split('<b>Website</b>')[1]?.split('</p>')[0] || '') && html.includes('application/ld+json'), demo.url);
  check('the page names the address and the walk path',
    html.includes(demo.address) && html.includes(`/lot/${demo.lot}/walk`));
  check('the page offers the badge, ready to paste',
    html.includes(`src="/badge/${demo.slug}.svg"`) && html.includes(esc(badgeSnippets(demo.slug).markdown)));
  // what an attacker would send as a name: it must come out as text
  const hostile = { ...manifest, lots: manifest.lots.map((l) => (l.slug === 'listing-demo'
    ? { ...l, name: '<script>alert(1)</script>', description: '"><img src=x onerror=alert(1)>', url: 'javascript:alert(1)', tags: ['<b>'] } : l)) };
  const h2 = renderLot(demo.lot, hostile, plat);
  check('a hostile listing is text on the page, never markup',
    !h2.includes('<script>alert') && !h2.includes('<img src=x') && !h2.includes('href="javascript:') && h2.includes('&lt;script&gt;'));
  const vacant = manifest.vacant[0];
  const hv = renderLot(vacant.lot, manifest, plat);
  check('a vacant lot page says which categories land there and how',
    hv.includes(vacant.address) && /vacant/i.test(hv) && hv.includes('/api/plots/submit'));
  const road = manifest.roads.find((r) => r.id === demo.road);
  const hr = renderRoad(road.id, manifest, plat);
  check('a road page lists what stands on it', hr.includes(road.name) && hr.includes(`/lot/${demo.lot}`) && hr.includes('ItemList'));
  const hd = renderDirectory(manifest, plat);
  check('directory links to new plots', hd.includes('href="/recent"'));
  const recentFixture = { lots: ['early', 'outside', 'late', 'boundary', 'gone'].map(slug =>
    ({ ...demo, slug, lot: slug, name: slug === 'gone' ? 'Listing withdrawn' : slug })) };
  const dates = { outside: '2026-12-14T23:59:59.000Z', boundary: '2026-12-15T00:00:00.000Z',
    early: '2026-12-21T01:00:00.000Z', late: '2026-12-21T02:00:00.000Z', gone: '2026-12-21T03:00:00.000Z' };
  const now = Date.parse('2026-12-21T04:00:00Z');
  const recent = renderRecent(recentFixture, dates, { now });
  const oldest = renderRecent(recentFixture, dates, { now, oldest: true });
  const order = html => [...html.matchAll(/<b><a href="\/lot\/([^"]+)"/g)].map(m => m[1]).join(',');
  check('recent counts seven UTC days including quiet days and skips withdrawn listings',
    recent.includes('3 plots added in the last 7 days') && (recent.match(/<strong>0<\/strong>/g) || []).length === 5);
  check('new plots group by day and sort within days in both directions',
    recent.includes('href="#day-2026-12-21"') && recent.includes('id="day-2026-12-21"') &&
    (recent.match(/<section id="day-/g) || []).length === 3 &&
    order(recent) === 'late,early,boundary,outside' && order(oldest) === 'outside,boundary,early,late');
  // the highest logo blocks, featured at the top (Robin, 2026-12-19)
  const shops = manifest.lots.filter((l) => l.type === 'shop');
  const top = [{ slug: shops[0].slug, lot: 1, y: 14, m: 7.5 }, { slug: 'no-such-shop', lot: 2, y: 9, m: 5 }, { slug: shops[1].slug, lot: 2, y: 3, m: 2 }];
  const hf = renderDirectory(manifest, plat, top);
  const haul = renderDirectory(manifest, plat, top, null, [
    { slug: shops[0].slug, lot: 'side/' + shops[1].lot, m: 221.35 },
    { slug: shops[1].slug, lot: 2, m: 113.2 },
  ]).split('id="farthest"')[1]?.split('</section>')[0];
  check('the directory shows The Long Haul with distances and both kinds of destination',
    haul?.includes('The Long Haul') && haul.includes('113.2 m from home') &&
    haul.includes(shops[1].address) && haul.includes('/shared-lot#lot-2') && !hf.includes('The Long Haul'));
  const at = (h, s) => h.indexOf(s);
  check('the directory features the highest logo blocks at its top, with their faces, heights and lots',
    at(hf, 'Highest logo blocks') > 0 && at(hf, 'Highest logo blocks') < at(hf, '<h2>Categories</h2>') &&
    hf.includes(`/lot/${shops[0].lot}`) && hf.includes('7.5 m up') && hf.includes('/shared-lot#lot-1') &&
    (featuredHighest(top, manifest).match(/<svg/g) || []).length === 2 && !hf.includes('no-such-shop'));
  check('...says how to get on it while it is empty', /None is up yet/.test(renderDirectory(manifest, plat, [])));
  check('...and is left out when the city could not be read in time', !/Highest logo blocks/.test(hd));
  check('the directory lists every road with a listing and every category',
    hd.includes(`/road/${demo.road}`) && hd.includes('image-generation') === false /* labels, not ids */ && hd.includes('Image generation'));
  // Titled the way someone searches, by category LABEL (an id like
  // image-generation is a payload value, not a phrase anyone types), with the
  // street name kept, and the city's card to unfurl with.
  const headOf = (h) => ({
    title: h.match(/<title>([^<]*)<\/title>/)?.[1],
    description: h.match(/<meta name="description" content="([^"]*)">/)?.[1] || '',
    image: h.match(/<meta property="og:image" content="([^"]*)">/)?.[1],
    card: /<meta name="twitter:card" content="summary_large_image">/.test(h),
  });
  const hasId = (s) => CATEGORY_IDS.some((id) => id.includes('-') && s.includes(id));
  const CITY_CARD = 'https://otra.city/og/city.jpg';
  const dh = headOf(hd);
  check('the directory is titled as the search it answers', dh.title === 'Free AI tools directory, by category · otra.city', dh.title);
  check('the directory says its categories by label, and unfurls with the city\'s card',
    dh.description.includes('image generation') && !hasId(dh.description) && dh.image === CITY_CARD && dh.card, dh.description);
  const gate = manifest.roads.find((r) => r.id === 'east');
  const gh = renderRoad('east', manifest, plat);
  const gHead = headOf(gh);
  check('a road is titled as the search it answers, street name kept',
    gHead.title === `AI tools for image generation, video generation, audio &amp; music and voice — ${esc(gate.name)} · otra.city`, gHead.title);
  const onGate = manifest.lots.filter((l) => l.road === 'east');
  check('a road\'s description names what stands on it, by label, never by id',
    gHead.description.startsWith('AI tools for image generation') && !hasId(gHead.description) &&
    onGate.every((l) => gHead.description.includes(esc(l.name))), gHead.description);
  {
    // The id line stands under "Free lots", so it is shown only while the road
    // has one. Read Gemini Gate with one of its lots freed rather than as it
    // is today: it filled up when tiny.stream landed, and from then this
    // check failed for every PR that ran it.
    const freed = manifest.lots.find((l) => l.road === 'east');
    const withRoom = {
      ...manifest,
      lots: manifest.lots.filter((l) => l !== freed),
      vacant: [...(manifest.vacant || []), { lot: freed.lot, road: 'east', address: freed.address, claim: `https://otra.city/claim?lot=${freed.lot}` }],
    };
    check('a road page with a free lot gives an agent the category id to send',
      renderRoad('east', withRoom, plat).includes('<code>image-generation</code>'));
  }
  const roadHeads = manifest.roads.map((r) => ({ r, h: headOf(renderRoad(r.id, manifest, plat)) }));
  const badRoads = roadHeads.filter(({ r, h }) => !h.title?.includes(esc(r.name)) || hasId(h.title) || hasId(h.description) || h.image !== CITY_CARD || !h.card);
  check(`every road (${roadHeads.length}) is titled with its street, by label, with a card`, !badRoads.length, badRoads.map(({ r }) => r.id).join(', '));
  check('the city\'s own road is named, not left as a bare id',
    roadHeads.filter(({ r }) => !(r.categories || []).length && !r.first).every(({ r, h }) => h.title === `${esc(r.name)}, a road the city places by hand · otra.city`));
  const plazaHead = roadHeads.find(({ r }) => r.first);
  check('Central Plaza\'s page says it is where the meet-ups are, and that new listings open there first',
    !plazaHead || (plazaHead.h.title === `${esc(plazaHead.r.name)}, where otra.city&#39;s meet-ups are · otra.city` &&
      /every new listing opens while it has room/.test(renderRoad(plazaHead.r.id, manifest, plat)) && /href="\/meetup"/.test(renderRoad(plazaHead.r.id, manifest, plat))),
    plazaHead?.h.title);
  const emptied = headOf(renderRoad('east', { ...manifest, lots: manifest.lots.filter((l) => l.road !== 'east') }, plat));
  check('an empty road says so instead of listing nobody', /Nothing listed yet; \d+ lots? free\./.test(emptied.description), emptied.description);
  // a listing's name is a submitter's string, and a road's description now carries it
  const hrh = renderRoad(demo.road, hostile, plat);
  check('a hostile name in a road\'s description is text, never markup',
    !hrh.includes('<script>alert') && headOf(hrh).description.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  check('an unknown lot is nobody\'s page', renderLot('boulevard-999', manifest, plat) === null && renderRoad('nowhere', manifest, plat) === null);
  // a notice to quit (lib/inspector.mjs): on the lot page and the cards,
  // escaped like everything else, and absent when there is none
  check('every lot in the manifest says whether it has a notice', manifest.lots.every((l) => 'notice' in l));
  check('no notice, no banner', !html.includes('NOTICE TO QUIT'));
  const served = { ...manifest, lots: manifest.lots.map((l) => (l.slug === 'listing-demo'
    ? { ...l, notice: { posted: '2026-10-18T06:17:00.000Z', since: '2026-10-16T06:17:00.000Z', evict_on: '2026-11-01', reason: 'HTTP 404 <b>' } } : l)) };
  const hn = renderLot(demo.lot, served, plat);
  check('a lot on notice says so, with both dates', hn.includes('NOTICE TO QUIT') && hn.includes('has not answered since 16 Oct 2026') &&
    hn.includes('eviction on 1 Nov 2026 unless it comes back') && hn.includes('HTTP 404 &lt;b&gt;') && !hn.includes('404 <b>'));
  check('its card on the road says so too', renderRoad(demo.road, served, plat).includes('notice to quit'));

  // /s/<slug> — the client's own page with this listing's head (renderShare).
  // The card is set by hand so these hold whether or not the pipeline has made
  // one for the demo yet.
  const shell = readFileSync(join(root, 'public/index.html'), 'utf8');
  const carded = { ...manifest, lots: manifest.lots.map((l) => (l.slug === 'listing-demo' ? { ...l, card: '/posters/listing-demo-0123456789ab.jpg' } : l)) };
  const hs = renderShare(demo.slug, carded, shell);
  check('a permalink is titled and described as its own listing',
    hs.includes(`<title>${esc(demo.name)} — ${esc(demo.address)} · otra.city</title>`) &&
    hs.includes(`<meta property="og:title" content="${esc(demo.name)} — ${esc(demo.address)} · otra.city">`) &&
    new RegExp(`<meta property="og:description" content="[^"]*${demo.address} in otra\\.city`).test(hs));
  check('its og:url is the permalink and its canonical the listing page',
    hs.includes(`<meta property="og:url" content="https://otra.city/s/${demo.slug}">`) &&
    hs.includes(`<link rel="canonical" href="https://otra.city/lot/${demo.lot}">`));
  check('its picture is the listing\'s card, at the card\'s size, and none of the city\'s is left',
    hs.includes('<meta property="og:image" content="https://otra.city/posters/listing-demo-0123456789ab.jpg">') &&
    hs.includes('<meta property="og:image:type" content="image/jpeg">') &&
    hs.includes('<meta property="og:image:width" content="1200">') && hs.includes('<meta property="og:image:height" content="630">') &&
    !hs.includes('/og/city.jpg') && (hs.match(/property="og:image:alt"/g) || []).length === 1);
  const fromCard = (h) => h.slice(h.indexOf('<meta name="twitter:card"'));
  check('everything after the head is the client, byte for byte', fromCard(hs) === fromCard(shell) && fromCard(hs).length > 30000);
  const hh = renderShare(demo.slug, { ...carded, lots: carded.lots.map((l) => (l.slug === 'listing-demo'
    ? { ...l, name: '</title><script>alert(1)</script>', description: '"><img src=x onerror=alert(1)>' } : l)) }, shell);
  check('a hostile listing is text in the head, never markup',
    !hh.includes('<script>alert') && !hh.includes('<img src=x') && hh.includes('&lt;script&gt;alert') && fromCard(hh) === fromCard(shell));
  const hd$ = renderShare(demo.slug, { ...carded, lots: carded.lots.map((l) => (l.slug === 'listing-demo' ? { ...l, name: 'Pay$& $1 $`' } : l)) }, shell);
  check('a `$` in a name is a `$`, not a pattern', hd$.includes('<title>Pay$&amp; $1 $` — '));
  const bare = renderShare(demo.slug, { ...manifest, lots: manifest.lots.map((l) => (l.slug === 'listing-demo' ? { ...l, card: null, poster: null, media: null } : l)) }, shell);
  check('a listing with no picture keeps the city\'s, whole', bare.includes('/og/city.jpg') && bare.includes('<meta property="og:image:width" content="1200">') &&
    bare.includes(`<title>${esc(demo.name)} — `));
  check('a slug nobody holds has no head of its own', renderShare('nobody-holds-this', manifest, shell) === null);
  check('a page the head cannot be written on is refused, not half-written',
    renderShare(demo.slug, carded, shell.replace('<link rel="canonical"', '<link data-moved rel="canonical"')) === null &&
    renderShare(demo.slug, carded, shell.replace('</title>', '</title><title>two</title>')) === null);
  // the route itself: the listing's head for a live slug, and the client
  // untouched — never an error — for anything else that arrives at /s/
  const hit = async (id) => {
    const out = { headers: {} };
    await pagesHandler({ url: `/api/pages?page=share&id=${encodeURIComponent(id)}` },
      { setHeader: (k, v) => { out.headers[k] = v; }, end: (b) => { out.body = b; }, set statusCode(v) { out.status = v; } });
    return out;
  };
  const live = await hit(demo.slug);
  check('/s/<slug> answers 200 with the listing\'s head', live.status === 200 && live.body.includes(`<meta property="og:url" content="https://otra.city/s/${demo.slug}">`) &&
    /text\/html/.test(live.headers['content-type']));
  const unknown = await hit('nobody-holds-this');
  const odd = await hit('../../etc/passwd<script>');
  check('a slug that is not live gets the client as it is', unknown.status === 200 && unknown.body === shell);
  check('...and so does anything that is not a slug at all', odd.status === 200 && odd.body === shell);
}
check('the tagline is cut at a word', deriveTagline('word '.repeat(30)).length <= 80 && !/\s…$/.test(deriveTagline('word '.repeat(30))));
check('a short description is the tagline as is', deriveTagline('Short and sweet.') === 'Short and sweet.');
check('og:image is read whatever the attribute order',
  parseSiteMeta('<meta content="/x.png" property="og:image">', 'https://a.com/p/').image === 'https://a.com/x.png');
check('twitter:image is the fallback', parseSiteMeta('<meta name="twitter:image" content="https://c.dn/t.jpg">', 'https://a.com').image === 'https://c.dn/t.jpg');
check('a picture is known by its bytes, not its name', imageKind(PNG) === 'png' && imageKind(Buffer.from('<svg/>')) === null);
{
  const plat = JSON.parse(readFileSync(join(root, 'public/city/lots.json')));
  // the category rule, with Central Plaza full: while it has a free lot, the
  // plaza comes first (checked on its own below)
  const plaza = Object.values(plat.lots).filter((l) => plat.roads[l.road]?.first).map((l) => l.id);
  check('the city may still ask for a lot', pickLot(plat, [], { category: 'agents', requested: 'boulevard-1', mayRequest: true }).why === 'requested');
  check('a listing\'s request is not honoured', pickLot(plat, plaza, { category: 'agents', requested: 'boulevard-1' }).why === 'category');
  check('a category with no road falls through, and says so', pickLot(plat, plaza, { category: 'nope' }).why === 'category-unrouted');
  // the high street keeps its lots for buildings somebody built
  const custom = Object.values(plat.roads).filter((r) => r.customOnly).map((r) => r.id);
  check('the boulevard takes custom builds only', custom.includes('boulevard'));
  const tpl = pickLot(plat, plaza, { category: 'other', template: true });
  check('a template listing never lands on a custom-only road', tpl && !custom.includes(plat.lots[tpl.id].road) && tpl.why === 'category');
  check('a custom build of the same category still may', plat.lots[pickLot(plat, plaza, { category: 'productivity' }).id].road === 'boulevard');
  const allBut = (keep) => Object.keys(plat.lots).filter((id) => !keep(plat.lots[id]));
  const full = pickLot(plat, allBut((l) => custom.includes(l.road) || l.road === 'west'), { category: 'other', template: true });
  check('...not even when its own district is full', full && plat.lots[full.id].road === 'west' && full.why === 'category-full');

  // ---- Central Plaza: the square where the city's events are held ----------
  // Every new listing, of any category, template or custom, is offered one of
  // its lots first, in address order, until all of them are taken.
  const sq = plat.roads['central-plaza'];
  check('Central Plaza is a first road with eleven lots, numbered 1 to 11',
    sq?.first === true && sq.lots.length === 11 && sq.lots.every((id, i) => plat.lots[id].n === i + 1 && plat.lots[id].address === `${i + 1} Central Plaza`),
    JSON.stringify(sq?.lots));
  const opens = [...CATEGORY_IDS, null].flatMap((category) => [true, false].map((template) => pickLot(plat, [], { category, template })));
  check('a new listing of any category, template or custom, opens on Central Plaza',
    opens.every((p) => p.id === 'central-plaza-1' && p.why === 'first'), opens.filter((p) => p.why !== 'first').map((p) => p.id).join());
  const order = [];
  for (let i = 0; i < 12; i++) { const p = pickLot(plat, order, { category: 'agents', template: true }); order.push(p.id); }
  check('...lot by lot, 1 to 11, and then by category again',
    order.slice(0, 11).join() === sq.lots.join() && pickLot(plat, order.slice(0, 11), { category: 'agents', template: true }).why === 'category',
    order.join());
  check('...and the manifest offers them first (vacant[] and rankFree agree)',
    rankFree(plat, [], plat.centre).slice(0, 11).map((l) => l.id).join() === sq.lots.join());
  check('anyone may ask for a Central Plaza lot by id', (() => { const p = pickLot(plat, [], { category: 'agents', requested: 'central-plaza-7' }); return p.id === 'central-plaza-7' && p.why === 'requested'; })());
  check('...unless it is held: then the rule decides', (() => { const p = pickLot(plat, ['central-plaza-7'], { requested: 'central-plaza-7' }); return p.id === 'central-plaza-1' && p.why === 'first'; })());
  check('...and still not for a lot off the square', pickLot(plat, [], { category: 'agents', requested: 'boulevard-1' }).why === 'first');
}
{
  // growth: plan a road for a district that has run out, and prove nothing moved
  const map = JSON.parse(readFileSync(join(root, 'public/city/map.json')));
  const venues = JSON.parse(readFileSync(join(root, 'public/venues/index.json'))).venues || [];
  const base = platLots(map, venues);
  check('growth: today every district has room', needs(base, [], [], map).length === 0);
  const media = (l) => (map.roads.find((r) => r.id === l.road)?.categories || []).includes('image-generation');
  const held = Object.values(base.lots).filter(media).map((l) => l.id);
  const n = needs(base, held, [{ category: 'image-generation' }], map);
  check('growth: a district with no free lot needs a road', n.length === 1 && n[0].categories.includes('video-generation') && n[0].free === 0);
  const p = plan(map, n[0], { venues, plots: [{ category: 'image-generation' }] });
  check('growth: it finds one', !!p.best && p.best.gained.length >= 6, p.best ? `${p.best.roadId} +${p.best.gained.length}` : `${p.rejected.length} rejected`);
  const after = platLots(p.best.map, venues);
  check('growth: every lot the map afforded stands where it stood',
    Object.values(base.lots).every((l) => after.lots[l.id] && after.lots[l.id].x === l.x && after.lots[l.id].z === l.z && after.lots[l.id].yaw === l.yaw));
  check('growth: the new road serves the district', (p.best.map.roads.find((r) => r.id === p.best.roadId)?.categories || []).join() === n[0].categories.join()
    || p.best.kind === 'extend');
  const again = plan(map, n[0], { venues, plots: [{ category: 'image-generation' }] });
  check('growth: the same map gets the same answer', again.best.roadId === p.best.roadId && again.best.L === p.best.L && again.best.from_m === p.best.from_m);
  const plazaHeld = Object.values(after.lots).filter((l) => after.roads[l.road]?.first).map((l) => l.id);
  check('growth: a template listing of the district now lands on it (Central Plaza full)',
    after.lots[pickLot(after, [...held, ...plazaHeld], { category: 'image-generation', template: true }).id].road === p.best.roadId);
  const d = districts(base, [], [], map);
  check('growth: no district counts a custom-only road as room', d.every((g) => !g.roads.some((r) => base.roads[r].customOnly)));

  // Central Plaza is finished: growth never continues its road, never hangs a
  // junction on its end, never builds on the square or runs a road through it
  const S = settings(map);
  const every = { categories: ['agents'], roads: map.roads.map((r) => r.id), free: 0 };
  const offered = candidates(map, every);
  check('growth: the road into Central Plaza is never offered for growth',
    offered.length > 0 && !offered.some((c) => c.road === 'central-plaza' || c.anchor === 'central_plaza'),
    offered.filter((c) => c.road === 'central-plaza' || c.anchor === 'central_plaza').map((c) => `${c.kind} ${c.dir}`).join());
  const onward = { kind: 'extend', road: 'central-plaza', anchor: 'central_plaza', dir: 'on', to: [-72, 130], L: 96 };
  check('growth: ...nor continued when asked by hand', applyCandidate(map, every, onward, { name: 'X', from_m: 16 }) === null);
  const forced = JSON.parse(JSON.stringify(map));
  forced.nodes.central_plaza_on = [-72, 130];
  forced.roads.find((r) => r.id === 'central-plaza').nodes.push('central_plaza_on');
  check('growth: ...and the judge refuses a continuation built anyway',
    judge(map, { map: forced, roadId: 'central-plaza', hub: 'central_plaza' }, 'central-plaza', onward, venues, S).ok === false);
  // a new street laid by hand across the square is refused; so is one into
  // an open corner, where no lot stands in its way: the square's footprint
  // (paving, lots and yards) is what keeps it out. Judged on the square and
  // the road it hangs off alone: on the whole map, a road the city grows past
  // the square stands in the street's way first, and the check fails on a good
  // plan (issue 397: the lots of Productivity Street, 2027-01-01)
  const alone = { ...map, roads: map.roads.filter((r) => ['boulevard', 'central-plaza'].includes(r.id)) };
  const street = (w, e, z) => {
    const m2 = JSON.parse(JSON.stringify(alone));
    m2.nodes.cross_w = [w, z]; m2.nodes.cross_e = [e, z];
    m2.roads.push({ id: 'cross', name: 'Cross', kind: 'street', nodes: ['cross_w', 'cross_e'], width: 8, pavement: 2.5 });
    return judge(alone, { map: m2, roadId: 'cross', hub: 'cross_w' }, 'cross', { kind: 'branch', anchor: 'cross_w', to: [e, z] }, venues, S);
  };
  const through = street(-130, -20, 54);
  const corner = street(-150, -104, 79);
  check('growth: a road through Central Plaza is refused', through.ok === false, through.why);
  check('growth: ...and one into its open corner, for the square itself', corner.ok === false && /square central_plaza/.test(corner.why), corner.why);
  const foot = squareFootprints(map, base)[0];
  check('growth: the square\'s footprint is its paving, its lots and their yards',
    foot && foot.hx >= 29.9 && foot.hz >= 29.9, foot && `${foot.hx * 2} x ${foot.hz * 2} m`);
}
// --- first contact: what an agent sees before it posts ---------------------
// 86 of the 93 GETs on this endpoint (Sep–Nov 2026) never posted. A GET is
// the contract now, and an agent in a browser on another origin gets past
// its preflight.
{
  const r = await fetch(`${api.origin}/api/plots/submit`);
  const c = await r.json();
  check('GET answers with the contract, not a 405', r.status === 200 && c.submit?.method === 'POST' &&
    c.submit.url === 'https://otra.city/api/plots/submit');
  check('the contract\'s category ids are the ones the checks use',
    JSON.stringify(c.body?.plot?.optional?.category) === JSON.stringify(CATEGORY_IDS));
  check('the contract names the backlink rule up front', /otra\.city\/s\/<slug>/.test(c.steps?.[0] || ''));
  check('the contract points at the OpenAPI file and the guide',
    c.links?.openapi === 'https://otra.city/openapi.json' && /service-desc/.test(r.headers.get('link') || ''));
  // the example is a body an agent will copy, so it must clear identity as written
  const { json } = await post({ ...c.example, plot: { ...c.example.plot, slug: SLUG } });
  check('the contract\'s example body passes the identity checks as written', json.result?.identity?.ok === true,
    (json.report || '').split('\n').filter((l) => /^FAIL {2}(slug|name|url|builder|category|tagline|description)/.test(l)).join(' | '));
}
{
  const r = await fetch(`${api.origin}/api/plots/submit`, { method: 'HEAD' });
  check('HEAD answers 200 with no body', r.status === 200 && (await r.text()) === '');
}
{
  const orig = console.log;
  let line = null;
  console.log = (...a) => { if (String(a[0]).startsWith('SUBMIT ')) line = JSON.parse(String(a[0]).slice(7)); orig(...a); };
  const r = await fetch(`${api.origin}/api/plots/submit`, { method: 'OPTIONS',
    headers: { origin: 'https://agent.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  console.log = orig;
  check('a CORS preflight is answered, for any origin',
    r.status === 204 && r.headers.get('access-control-allow-origin') === '*' &&
    /POST/.test(r.headers.get('access-control-allow-methods') || '') &&
    /content-type/i.test(r.headers.get('access-control-allow-headers') || ''));
  check('a preflight is logged as one, not as a wrong method', line?.outcome === 'preflight');
}
{
  const r = await fetch(`${api.origin}/api/plots/submit`, { method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://agent.example' }, body: JSON.stringify(listing()) });
  check('a POST from another origin is readable by its page', r.headers.get('access-control-allow-origin') === '*');
}
{
  const r = await fetch(`${api.origin}/api/plots/submit`, { method: 'PUT' });
  check('any other method is a 405 that says what is allowed', r.status === 405 && /POST/.test(r.headers.get('allow') || ''));
}
{
  const o = JSON.parse(readFileSync(join(root, 'public/openapi.json')));
  const L = o.components?.schemas?.Listing;
  check('openapi.json lists the categories the checks use', JSON.stringify(L?.properties?.category?.enum) === JSON.stringify(CATEGORY_IDS));
  check('openapi.json requires what the validator requires',
    JSON.stringify(L?.required) === JSON.stringify(['slug', 'name', 'url', 'builder']));
  check('openapi.json has the submit operation agents import', o.paths?.['/api/plots/submit']?.post?.operationId === 'submitListing');
  check('openapi.json and the contract agree on the example',
    JSON.stringify(o.paths['/api/plots/submit'].post.requestBody.content['application/json'].example.plot) ===
      JSON.stringify(submissionContract().example.plot));
}

// --- pending listings: held for the backlink ---------------------------------
// The agent that submits can usually not edit the site it submits. A listing
// that fails ONLY the backlink is held and published when the permalink
// appears (lib/pending.mjs). What must stay true: nothing is published until
// the page proves control, a dry run holds nothing, a custom build is never
// held, and with no store the answer is the rejection it always was.
{
  const PSLUG = 'api-check-pending';
  const page = join(pages, 'pending.html');
  writeFileSync(page, '<!doctype html><p>no permalink yet</p>');
  const held = (over = {}, top = {}) => {
    const b = listing({ slug: PSLUG, url: `${site.origin}/pending.html`, ...over });
    delete b.dry;
    return { ...b, discovery_source: 'api-check', ...top };
  };

  const none = await post(held());
  check('with no store, a missing backlink is the rejection it always was',
    none.status === 422 && none.json.pending === false && /VERDICT: REJECTED/.test(none.json.report));

  const dir = mkdtempSync(join(tmpdir(), 'otra-pending-'));
  process.env.PENDING_DIR = dir;
  const files = () => readdirSync(dir);
  const logged = async (fn) => {
    const orig = console.log;
    let line = null;
    console.log = (...a) => { if (String(a[0]).startsWith('SUBMIT ')) line = JSON.parse(String(a[0]).slice(7)); };
    try { return { r: await fn(), line }; } finally { console.log = orig; }
  };

  for (const ref of ['tracert.site', 'promptfrenzy.com']) {
    const c = await (await fetch(api.origin + '/api/plots/submit?ref=' + ref)).json();
    const trial = await post(held({}, { dry: true }), new URL(c.submit.url).search);
    check('GET → dry → retry retains ' + ref + ' and exposes proof without a hold',
      c.submit.url.endsWith('?ref=' + ref) && trial.json.submit_url === c.submit.url &&
      trial.json.proof.text === 'otra.city/s/' + PSLUG && !trial.json.pending_listing && !files().length);
  }
  const dry = await post(held({}, { dry: true }));
  check('a dry run says it would be held, and holds nothing',
    dry.status === 202 && dry.json.pending === true && dry.json.pending_listing === null && files().length === 0 &&
    /VERDICT: PENDING/.test(dry.json.report) && /without "dry"/.test(dry.json.report), `${dry.status} ${files().length} file(s)`);

  const sung = await post(held({ category: 'audio-generation', audio: `${site.origin}/clip.m4a` }, { dry: true }));
  check('a listing that sends `audio` is held like any other', sung.status === 202 && sung.json.pending === true,
    `${sung.status} ${(sung.json.report || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | ')}`);

  const { r: first, line } = await logged(() => post(held(), '?ref=tracert.site'));
  const pl = first.json.pending_listing;
  check('proof link, verification endpoint and actual deadline travel together',
    first.json.proof.html.includes('https://otra.city/s/' + PSLUG) &&
    first.json.proof.verify.url === pl.recheck.url && first.json.proof.expires === pl.expires);
  check('a listing that fails only the backlink is held, not rejected',
    first.status === 202 && first.json.accepted === false && first.json.pending === true && files().length === 1,
    (first.json.report || first.json.error || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | '));
  check('the answer says what it is waiting for, and until when',
    pl?.waiting_for?.text === `otra.city/s/${PSLUG}` && pl.waiting_for.url === `${site.origin}/pending.html` &&
    Math.round((Date.parse(pl.expires) - Date.parse(pl.since)) / 864e5) === PENDING_DAYS && /HELD until/.test(first.json.report));
  check('the note is written for whoever can edit the site', /whoever can edit/.test(pl?.note || '') && !!first.json.badge?.html);
  check('nothing is published by holding it', first.json.pr_url === null && /FAIL {2}backlink/.test(first.json.report));
  check('a held attempt is logged as pending, with what failed', line?.outcome === 'pending' && line.failed.join() === 'backlink');
  const store = pendingStore();
  const claim = await readClaim(store, PSLUG);
  check('what is held is the listing as it was sent — nothing the city derived',
    claim?.body?.plot?.slug === PSLUG && !('template' in claim.body.plot) && !('tagline' in claim.body.plot) &&
    line.ref === 'tracert.site' && pl.recheck.url.endsWith('?slug=' + PSLUG) &&
    claim.body.discovery_source === 'ref:tracert.site | api-check' && !('dry' in claim.body));

  const again = await post(held({ name: 'API CHECK 2' }, { discovery_source: undefined }));
  check('a resubmission replaces what is held and never extends it',
    again.json.pending_listing?.since === pl.since && again.json.pending_listing.expires === pl.expires &&
    files().length === 1 && (await readClaim(store, PSLUG)).body.plot.name === 'API CHECK 2');

  const custom = await post({ ...bundle({ slug: PSLUG, url: `${site.origin}/pending.html` }), dry: undefined });
  check('a custom build is never held: that would mean keeping the bundle',
    custom.status === 422 && custom.json.pending === false && files().length === 1);

  const other = await fileClaim(store, { slug: PSLUG, owner: 'somebody-else.example', url: 'https://somebody-else.example', body: {} });
  check('a second site cannot queue behind an unverified claim on the same slug', other.ok === false && other.why === 'other-owner');
  for (let i = 0; i < PENDING_PER_OWNER; i++) {
    await fileClaim(store, { slug: `cap-${i}-x`, owner: 'greedy.example', url: 'https://greedy.example', body: {} });
  }
  const capped = await fileClaim(store, { slug: 'cap-one-more', owner: 'greedy.example', url: 'https://greedy.example', body: {} });
  check('one site holds a few claims at most', capped.ok === false && capped.why === 'owner-cap');

  const status = heldSlug(PSLUG, await readClaim(store, PSLUG));
  check('the status answer for a held slug reads like the in-flight one',
    status.pending === true && status.stage === 'awaiting-backlink' && status.exists === false &&
    status.waiting_for.text === `otra.city/s/${PSLUG}` && !('body' in status) && /reserves nothing/.test(status.note));

  // the sweep, through the endpoint: the real backlink check and the real
  // submit handler, in-process
  const p = await listen('localhost', (req, res) => pendingHandler(req, res));
  const poke = async (q = '') => (await fetch(`${p.origin}/api/pending${q}`, { method: 'POST' })).json();
  const count = await (await fetch(`${p.origin}/api/pending`)).json();
  check('GET /api/pending counts what is waiting and reads nothing', count.pending === files().length && /held/.test(count.what));
  const tooSoon = await poke(`?slug=${PSLUG}`);
  check('a page just read is not read again', tooSoon.pending === 1 && tooSoon.checked === 0 && tooSoon.skipped === 1);
  const rewind = async (slug, patch = {}) => {
    const f = join(dir, files().find((n) => n.startsWith(`${slug}~`)));
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), last_checked: new Date(Date.now() - 36e5).toISOString(), ...patch }));
  };
  await rewind(PSLUG);
  const still = await poke(`?slug=${PSLUG}`);
  check('a page still without the permalink stays waiting', still.checked === 1 && still.waiting === 1 && still.published.length === 0);
  writeFileSync(page, `<!doctype html><p>listed at otra.city/s/${PSLUG}</p>`);
  await rewind(PSLUG);
  const { r: ready, line: pub } = await logged(() => poke(`?slug=${PSLUG}`));
  // no bot token here, so the handler accepts and has nowhere to publish to —
  // which is the proof it went through the real handler and passed every check
  check('once the permalink is on the page the held listing passes the real endpoint',
    ready.checked === 1 && ready.unpublishable.join() === PSLUG && pub?.outcome === 'accepted-dry' &&
    pub.caller['user-agent'] === 'otra-city-pending/1.0' && pub.discovery_source === 'ref:tracert.site | api-check',
    JSON.stringify(ready).slice(0, 160));
  p.server.close();

  // the three ways out, with the publisher stubbed
  const yes = { recheck: async () => ({ ok: true, detail: 'found' }), now: Date.now() + 36e5 };
  const published = await sweep(store, { ...yes, slug: PSLUG, publish: async () => ({ status: 200, json: { accepted: true, pr_url: 'https://github.com/x/y/pull/1' } }) });
  check('a published claim is gone', published.published.join() === PSLUG && (await readClaim(store, PSLUG)) === null);
  let tried = 0;
  const refuse = async () => { tried++; return { status: 422, json: { accepted: false, pending: false, report: 'PASS  slug\nFAIL  ownership      slug belongs to somebody else\nVERDICT: REJECTED' } }; };
  const stalled = await sweep(store, { ...yes, slug: 'cap-0-x', publish: refuse });
  const after = await sweep(store, { ...yes, now: yes.now + 36e5, slug: 'cap-0-x', publish: refuse });
  const st = await readClaim(store, 'cap-0-x');
  check('a claim that is ready and then fails to publish stalls, says why, and is not retried',
    stalled.stalled.join() === 'cap-0-x' && /ownership/.test(st.stalled.failed[0]) && tried === 1 && after.checked === 0 &&
    heldSlug('cap-0-x', st).stage === 'stalled');
  const late = await sweep(store, { recheck: async () => ({ ok: false }), publish: refuse, now: Date.now() + (PENDING_DAYS + 1) * 864e5 });
  check('a claim nobody completes is deleted when it expires', late.expired.length === PENDING_PER_OWNER && files().length === 0, `${files().length} left`);

  // the page and the endpoint must describe what the code holds
  const claimPage = readFileSync(join(root, 'public/claim.html'), 'utf8');
  check('/claim#safety says what a held listing stores', new RegExp(`${PENDING_DAYS} days`).test(claimPage) && /pending/i.test(claimPage));
  check('the contract tells an agent that cannot edit the site what to do',
    submissionContract().steps.some((x) => /Cannot edit that page/.test(x)) && /pending/.test(submissionContract().responses[202]));
  const o = JSON.parse(readFileSync(join(root, 'public/openapi.json')));
  check('openapi.json has the 202 a held listing answers with',
    !!o.paths?.['/api/plots/submit']?.post?.responses?.['202'] && !!o.paths?.['/api/pending']?.post);
  delete process.env.PENDING_DIR;
}

// --- the log drain ---------------------------------------------------------
// Everything here except the Blob write itself, which needs a real store and a
// real token and so is verified by hand against the store, not in CI.
{
  const BATCH = [
    { id: '1', timestamp: 1756900000000, path: '/api/plots', statusCode: 200, message: 'GET /api/plots' },
    { id: '2', timestamp: 1756900001000, path: '/api/plots/submit', statusCode: 422, requestId: 'req-a',
      message: 'SUBMIT {"outcome":"rejected","slug":"x","failed":["backlink"]}' },
    { id: '3', timestamp: 1756900002000, path: '/api/plots/submit', statusCode: 413, requestId: 'req-b',
      message: 'Request Entity Too Large' },
  ];
  const picked = selectRecords(BATCH);
  check('the drain drops everything it was not asked to keep', picked.length === 2, `kept ${picked.length}/3`);
  check('a telemetry line is kept as structured data',
    picked[0].kind === 'attempt' && picked[0].failed[0] === 'backlink' && picked[0].request.request_id === 'req-a');
  check('an attempt the code never saw is kept too',
    picked[1].kind === 'platform' && picked[1].request.status === 413,
    'the 4.5 MB body the platform rejects before the function runs');
  check('ndjson and json arrays both parse',
    parseBatch(BATCH.map((e) => JSON.stringify(e)).join('\n')).length === 3 &&
    parseBatch(JSON.stringify(BATCH)).length === 3);
  check('one unreadable line does not lose the batch',
    parseBatch('{"a":1}\nnot json\n{"b":2}').length === 2);

  process.env.LOG_DRAIN_VERIFY = 'verify-token-abc';
  process.env.LOG_DRAIN_SECRET = 'shhh';
  const d = await listen('localhost', (req, res) => drain(req, res));
  const post = (body, headers) => fetch(`${d.origin}/api/log-drain`,
    { method: 'POST', headers: { 'content-type': 'application/x-ndjson', ...headers }, body });

  const v = await fetch(`${d.origin}/api/log-drain`);
  check('every response carries the value Vercel verifies against',
    v.headers.get('x-vercel-verify') === 'verify-token-abc' && v.status === 200);
  const badKey = await post('{}', { 'x-otra-drain-key': 'nope' });
  check('a wrong key is refused', badKey.status === 403);
  check('even a refusal carries the verify header',
    badKey.headers.get('x-vercel-verify') === 'verify-token-abc');
  check('an unsigned, unkeyed post is refused', (await post('{}')).status === 403);
  const empty = await post(JSON.stringify([BATCH[0]]), { 'x-otra-drain-key': 'shhh' });
  check('a batch with nothing to keep writes nothing',
    empty.status === 200 && (await empty.text()).trim() === '0');

  // The bootstrap window. Vercel will not create a drain until the endpoint
  // answers its test POST with a 2xx, and does not reveal the secret until the
  // drain exists — so demanding the secret first deadlocks setup. It must
  // answer 2xx, and it must still store nothing.
  delete process.env.LOG_DRAIN_SECRET;
  const boot = await post(BATCH.map((e) => JSON.stringify(e)).join('\n'));
  const bootBody = await boot.text();
  check('an unconfigured endpoint answers 2xx so the drain can be created',
    boot.status === 200, "Vercel's Test button demands it");
  check('...and discards every record rather than storing them',
    /discarded 2 record\(s\)/.test(bootBody) && /LOG_DRAIN_SECRET/.test(bootBody),
    'never an open write path, in either state');
  process.env.LOG_DRAIN_SECRET = 'shhh';
  d.server.close();
}

// The setup script is the only way anyone turns the drain on, and CI cannot
// exercise it without a Vercel account — but it can refuse to ship one that
// will not parse.
{
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('bash', ['-n', join(root, 'scripts/setup-log-drain.sh')], { encoding: 'utf8' });
  check('the log-drain setup script parses', r.status === 0, (r.stderr || '').trim().split('\n')[0] || '');
}

// --- `about`, and what the response says to the owner ------------------------
// `about` is the one field whose whole purpose is to be published at length on
// a page, so it is held to the same three things as every other string a
// submitter writes: counted, text only, and never markup on the way out.
{
  const text = 'It reads your clipboard before a paste reaches a model.\r\n\r\n\r\n\r\nFor anyone who pastes logs.  \r\nStart at /docs.  ';
  const { status, json } = await post(listing({ about: text }));
  const tidy = 'It reads your clipboard before a paste reaches a model.\n\nFor anyone who pastes logs.\nStart at /docs.';
  check('a listing with `about` is accepted, and the report counts it',
    status === 200 && json.accepted === true && new RegExp(`PASS {2}about {10}${tidy.length}/${ABOUT_MAX} chars`).test(json.report),
    (json.report || '').split('\n').find((l) => /about/.test(l)));
  check('...published with its line endings settled and its padding gone', json.plot.about === tidy, JSON.stringify(json.plot.about));
  const none = await post(listing());
  check('a listing without `about` is what it always was, and the report says the field exists',
    none.json.accepted === true && !('about' in none.json.plot) && /PASS {2}about {10}none \(optional/.test(none.json.report));
  for (const [label, v] of [['an empty', '   '], ['a null', null]]) {
    const r = await post(listing({ about: v }));
    check(`${label} \`about\` is a field that was not sent, never a rejection`, r.json.accepted === true && !('about' in r.json.plot));
  }
  const long = await post(listing({ about: 'x'.repeat(ABOUT_MAX + 1) }));
  check('`about` over the limit is a rejection that gives the count',
    long.status === 422 && new RegExp(`FAIL {2}about {10}${ABOUT_MAX + 1}/${ABOUT_MAX} chars`).test(long.json.report));
  const exact = await post(listing({ about: 'x'.repeat(ABOUT_MAX) }));
  check('...and exactly the limit passes', exact.json.accepted === true);
  const obj = await post(listing({ about: { text: 'no' } }));
  check('`about` that is not text is a rejection that says so', obj.status === 422 && /FAIL {2}about {10}must be a string/.test(obj.json.report));
  // What the city can fix it fixes: a tab or a stray control character in
  // pasted prose is tidied and reported, never the reason a listing is lost.
  const ctl = await post(listing({ about: 'tab\there, bell\u0007there' }));
  check('a tab or a control character in `about` is tidied, never a rejection',
    ctl.status === 200 && ctl.json.accepted === true && ctl.json.plot.about === 'tab here, bellthere' &&
    /PASS {2}about {10}19\/1000 chars/.test(ctl.json.report), JSON.stringify(ctl.json.plot?.about));
  check('...and the report says how many were tidied',
    /WARN {2}about {10}2 stray character\(s\) tidied/.test(ctl.json.report) && ctl.json.result.about?.tidied === 2);
  check('a clean `about`, Windows line endings and all, carries no such warning',
    !/WARN {2}about/.test(json.report) && json.result.about === undefined);
  const stray = await post(listing({ about: ' \t\u0007\u001b ' }));
  check('an `about` that was nothing but stray characters is a field that was not sent',
    stray.json.accepted === true && !('about' in stray.json.plot) && !/WARN {2}about/.test(stray.json.report));
  const padded = await post(listing({ about: `${'x'.repeat(ABOUT_MAX)}\t\u0007` }));
  check('the limit is counted after tidying', padded.json.accepted === true && padded.json.plot.about.length === ABOUT_MAX);
  const { validateIdentity } = await import('../lib/validate-plot.mjs');
  const stored = validateIdentity({ ...listing().plot, tagline: 'x', type: 'shop', about: 'a\tb' }).checks.find((c) => c.name === 'about');
  check('the validator still refuses one in a plot.json nobody tidied', stored.ok === false && /plain text only/.test(stored.detail));

  const manifest = JSON.parse(readFileSync(join(root, 'public/plots/index.json')));
  const plat = JSON.parse(readFileSync(join(root, 'public/city/lots.json')));
  const demo = manifest.lots.find((l) => l.slug === 'listing-demo');
  const withAbout = (about) => ({ ...manifest, lots: manifest.lots.map((l) => (l.slug === 'listing-demo' ? { ...l, about } : l)) });
  const plain = renderLot(demo.lot, manifest, plat);
  check('a listing page with no `about` has no About section', !/<h2>About /.test(plain));
  const ha = renderLot(demo.lot, withAbout(tidy), plat);
  check('`about` is on the listing page, a paragraph for each blank line and a break for each newline',
    ha.includes(`<h2>About ${esc(demo.name)}</h2>`) &&
    ha.includes('<p>It reads your clipboard before a paste reaches a model.</p>') &&
    ha.includes('<p>For anyone who pastes logs.<br>Start at /docs.</p>'));
  check('...and the page\'s description stays the one sentence',
    /<meta name="description" content="([^"]*)">/.exec(ha)?.[1] === /<meta name="description" content="([^"]*)">/.exec(plain)?.[1]);
  const hh = renderLot(demo.lot, withAbout('<script>alert(1)</script>\n\n<a href="https://evil.example">x</a> see https://evil.example'), plat);
  check('a hostile `about` is text on the page: no markup, and a url in it is not a link',
    !hh.includes('<script>alert') && hh.includes('&lt;script&gt;alert(1)&lt;/script&gt;') &&
    !/href="https:\/\/evil\.example/.test(hh) && hh.includes('see https://evil.example'));

  const c = submissionContract();
  const o = JSON.parse(readFileSync(join(root, 'public/openapi.json')));
  const spec = JSON.parse(readFileSync(join(root, 'public/docs/plot-spec.json')));
  const lim = new RegExp(`\\b${ABOUT_MAX}\\b`);
  check('the contract, openapi.json and plot-spec.json give `about` the limit the validator enforces',
    lim.test(c.body.plot.optional.about) && o.components.schemas.Listing.properties.about?.maxLength === ABOUT_MAX &&
    lim.test(spec.identity.fields.about || ''));
  const claimPage = readFileSync(join(root, 'public/claim.html'), 'utf8');
  const llms = readFileSync(join(root, 'public/llms.txt'), 'utf8');
  check('/claim and llms.txt name `about` and its limit', [claimPage, llms].every((t) => /about/.test(t) && lim.test(t)));
  check('the contract asks a searcher for the words they searched',
    /words you searched/.test(c.body.top_level.discovery_source) && /words you searched/.test(c.example.discovery_source) &&
    c.example.discovery_source.length <= 120 &&
    o.paths['/api/plots/submit'].post.requestBody.content['application/json'].example.discovery_source === c.example.discovery_source);
}
// --- `linkedin`: the page otra.city tags when it features a shop -------------
// The one social link a listing carries (lib/linkedin.mjs). Pasted in whatever
// form the address bar gave, stored in one; anything that is not a LinkedIn
// page fails the field, because the listing page would mislabel the link.
{
  const want = 'https://www.linkedin.com/company/acme-tools/';
  check('a LinkedIn url is stored in one form, whatever was pasted',
    ['https://www.linkedin.com/company/acme-tools/', 'linkedin.com/company/acme-tools', 'http://uk.linkedin.com/company/acme-tools/about/?trk=x',
      ' https://www.linkedin.com/company/acme-tools#top '].every((v) => normaliseLinkedIn(v) === want),
    ['linkedin.com/company/acme-tools', 'http://uk.linkedin.com/company/acme-tools/about/?trk=x'].map(normaliseLinkedIn).join(' '));
  check('...a profile and a showcase page are LinkedIn pages too',
    normaliseLinkedIn('https://www.linkedin.com/in/jane-doe-123') === 'https://www.linkedin.com/in/jane-doe-123/' &&
    normaliseLinkedIn('linkedin.com/showcase/acme-labs/') === 'https://www.linkedin.com/showcase/acme-labs/');
  check('...and anything else is left as sent for the validator to name',
    ['https://x.com/acme', 'https://www.linkedin.com/feed/', 'https://evil.example/linkedin.com/company/acme', 'javascript:alert(1)']
      .every((v) => normaliseLinkedIn(v) === v && !isLinkedIn(v)));
  check('a page\'s own company page is found, before any person it links',
    linkedInOnPage('<a href="https://www.linkedin.com/in/founder">me</a><a href="https://uk.linkedin.com/company/acme-tools?trk=f">us</a>') === want);
  check('...one profile is the project\'s, several are a team, LinkedIn\'s own is nobody\'s',
    linkedInOnPage('<a href="https://www.linkedin.com/in/solo-maker/">') === 'https://www.linkedin.com/in/solo-maker/' &&
    linkedInOnPage('<a href="https://linkedin.com/in/a1">a</a> <a href="https://linkedin.com/in/b2">b</a>') === null &&
    linkedInOnPage('<a href="https://www.linkedin.com/company/linkedin/">') === null &&
    linkedInOnPage('<a href="https://www.linkedin.com/sharing/share-offsite/?url=x">share</a>') === null);
  check('the page reader reports it with the rest of what a site says about itself',
    parseSiteMeta('<html><a href="https://www.linkedin.com/company/acme-tools/">LinkedIn</a></html>', 'https://ex.example/').linkedin === want);

  const sent = await post(listing({ linkedin: 'http://uk.linkedin.com/company/acme-tools/about/?trk=x' }));
  check('a listing with `linkedin` is accepted, stored in one form, and the report says so',
    sent.status === 200 && sent.json.accepted === true && sent.json.plot.linkedin === want &&
    new RegExp(`PASS {2}linkedin {7}${want.replace(/[./]/g, '\\$&')}`).test(sent.json.report),
    (sent.json.report || '').split('\n').find((l) => /linkedin/.test(l)));
  check('...and the upgrade does not ask for it again',
    !sent.json.upgrade?.found?.some((f) => f.field === 'linkedin') && !sent.json.upgrade?.still_yours?.some((s) => s.field === 'linkedin'));
  const none = await post(listing());
  check('a listing without `linkedin` is accepted, and the report says the field exists and what it is for',
    none.json.accepted === true && !('linkedin' in none.json.plot) &&
    /PASS {2}linkedin {7}none \(optional\).*tags if it features your shop/.test(none.json.report));
  check('...and its upgrade asks for it, as the owner\'s to give',
    none.json.upgrade?.still_yours?.some((s) => s.field === 'linkedin' && /company\/<name>/.test(s.why)));
  const fb = await post(listing({ facebook:'m.facebook.com/CityTools/?ref=home' }));
  check('Facebook Page normalized and preserved on the published plot', fb.json.accepted && fb.json.plot.facebook === 'https://www.facebook.com/CityTools/');
  check('Facebook redirect rejected', (await post(listing({ facebook:'https://www.facebook.com/l.php?u=example.com' }))).status === 422);
  const blank = await post(listing({ linkedin: '  ' }));
  check('an empty `linkedin` is a field that was not sent', blank.json.accepted === true && !('linkedin' in blank.json.plot));
  const wrong = await post(listing({ linkedin: 'https://x.com/acme' }));
  check('a url that is not a LinkedIn page fails the field, and says what to send',
    wrong.status === 422 && /FAIL {2}linkedin {7}https:\/\/x\.com\/acme is not a LinkedIn page/.test(wrong.json.report));
  const num = await post(listing({ linkedin: 42 }));
  check('...and so does a value that is not text', num.status === 422 && /FAIL {2}linkedin {7}must be a string/.test(num.json.report));

  const meta = parseSiteMeta('<html><a href="https://www.linkedin.com/company/acme-tools/">LinkedIn</a></html>', 'https://ex.example/');
  const up = await upgradeFor({ sent: { slug: 'ex-tool', name: 'Ex', url: 'https://ex.example/', builder: 'api-check' },
    plot: {}, built: { source: 'images', logo: { boxes: 9 }, meta }, fetchImage: async () => PNG });
  check('the upgrade offers the LinkedIn page the site links to, in its body',
    up.found.some((f) => f.field === 'linkedin' && f.value === want) && up.body.plot.linkedin === want);

  const manifest = JSON.parse(readFileSync(join(root, 'public/plots/index.json')));
  const plat = JSON.parse(readFileSync(join(root, 'public/city/lots.json')));
  const demo = manifest.lots.find((l) => l.slug === 'listing-demo');
  const withLi = (linkedin) => ({ ...manifest, lots: manifest.lots.map((l) => (l.slug === 'listing-demo' ? { ...l, linkedin } : l)) });
  const ld = (html) => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] || '{}');
  const plain = renderLot(demo.lot, manifest, plat);
  check('a listing page with no `linkedin` has no LinkedIn line', !/<b>LinkedIn<\/b>/.test(plain) && !ld(plain).sameAs);
  const page = renderLot(demo.lot, withLi(want), plat);
  check('`linkedin` is a link on the listing page, under the website, and `sameAs` in its JSON-LD',
    page.includes(`<b>LinkedIn</b> <a href="${want}" rel="noopener">linkedin.com/company/acme-tools ↗</a>`) &&
    page.indexOf('<b>Website</b>') < page.indexOf('<b>LinkedIn</b>') && JSON.stringify(ld(page).sameAs) === JSON.stringify([want]));
  const bad = renderLot(demo.lot, withLi('javascript:alert(1)//linkedin.com/company/x/'), plat);
  check('...and a value that is not a LinkedIn page is never put on the page', !/<b>LinkedIn<\/b>/.test(bad) && !bad.includes('javascript:alert'));

  const c = submissionContract();
  const o = JSON.parse(readFileSync(join(root, 'public/openapi.json')));
  const spec = JSON.parse(readFileSync(join(root, 'public/docs/plot-spec.json')));
  const docs = ['public/claim.html', 'public/llms.txt', 'docs/submission.md'].map((f) => readFileSync(join(root, f), 'utf8'));
  check('the contract, openapi.json, plot-spec.json, /claim, llms.txt and the docs all name `linkedin`',
    new RegExp(`\\b${LINKEDIN_MAX}\\b`).test(c.body.plot.optional.linkedin) && /tags if it features your shop/.test(c.body.plot.optional.linkedin) &&
    o.components.schemas.Listing.properties.linkedin?.maxLength === LINKEDIN_MAX && /linkedin\.com\/company/.test(spec.identity.fields.linkedin || '') &&
    docs.every((t) => /linkedin\.com\/company\//.test(t) && /\blinkedin\b/.test(t)));
  check('...and none of them asks anyone to follow otra.city', [JSON.stringify(c), ...docs].every((t) => !/follow (us|otra)/i.test(t)));
}
// Three things in what comes back are written to the project's owner. Each
// has to read as a person's call — an agent that takes one for a step would be
// starring a repository or posting on somebody's behalf, which nothing here
// may ask for (and /claim says so, in words this holds it to).
{
  const { json } = await post(bundle());
  check('an accepted response states the rule on listing other projects',
    /^One listing is one project/.test(json.other_projects?.note || '') && /several lots/.test(json.other_projects.note) &&
    json.other_projects.contract === 'https://otra.city/api/plots/submit');
  check('...as the owner\'s call, never a step', /Optional, and the owner's call/.test(json.other_projects.note) &&
    JSON.stringify(json.other_projects) === JSON.stringify(otherProjects()));
  const no = await post(bundle({ url: `${site.origin}/bare.html` }));
  check('...and a rejection says nothing about other projects', no.json.accepted === false && no.json.other_projects === null);
  check('an accepted response invites the agent into the city: optional, approved by its owner, nothing secret',
    /^Optional, and only with your owner's approval/.test(json.visit?.note || '') && /nothing secret/.test(json.visit.note) &&
    json.visit.guide === 'https://otra.city/docs/shared-lot.md' && no.json.visit === null);
  check('...by hand in a browser, never by the signed requests that closed on 2026-12-17',
    /web browser/.test(json.visit.needs) && !/signed request|unsigned/.test(JSON.stringify(json.visit)) && !('shared_lot' in json));
  check('...and asks for no star, follow, post, review or share', !/\b(star|follow|post|review|share)\b/i.test(JSON.stringify(json.visit).replace(/shared/g, '')));
  check('a report asks how the agent found the city, without failing on it', /PASS  found us by/.test(json.report));
  const heard = await post({ ...bundle(), discovery_source: 'a search' });
  check('...and not when it said', !/found us by/.test(heard.json.report));
  const oddWalk = visitInvite({ slug: 'x-y', name: 'A&B "C" 名前', lot: 'north-3' });
  check('the walk-in link survives any shop name', new URL(oddWalk.walk_in).searchParams.get('name') === 'A&B "C" 名前\'s agent' && new URL(oddWalk.walk_in).pathname === '/lot/north-3/walk');
  check('a name tag is never longer than the city takes', TAG_MAX === Number(/const NAME_MAX = (\d+)/.exec(readFileSync(join(root, 'server/presence.mjs'), 'utf8'))[1]) &&
    [...agentTag('x'.repeat(90))].length === TAG_MAX && agentTag('Foliofox') === "Foliofox's agent" && agentTag('Travel Itinerary Planner') === "Travel Itinerary's agent" && agentTag('Catering Cost Calculator') === "Catering Cost's agent");
  const at = Date.parse('2026-12-21T12:00:00Z');
  const L = (slug, road, name = slug) => ({ slug, road, name, lot: `${road}-1`, address: '1 Road' });
  const news = cityNews({ slug: 'me', now: at, manifest: { lots: [L('me', 'a'), L('near', 'a'), L('far', 'b'), L('old', 'a'), L('gone', 'a', 'Listing withdrawn')] },
    listedAt: { me: '2026-12-20T00:00:00Z', near: '2026-12-19T00:00:00Z', far: '2026-12-20T00:00:00Z', old: '2026-11-01T00:00:00Z', gone: '2026-12-20T00:00:00Z' },
    lots: new Map([[1, { '1,3,1': { c: '@me' }, '1,9,1': { c: '@near' }, '2,9,1': { c: '@far' }, '0,20,0': { c: 'W' } }]]) });
  check('news: this week\'s arrivals, on your road and in the city, not you, the old or the withdrawn',
    news.new_in_the_city === 2 && news.new_on_your_road.map((n) => n.name).join() === 'near' && news.newest[0].name === 'far', JSON.stringify(news));
  check('news: how high your logo block stands, and ties share a place',
    news.logo_block.height_m === 2 && news.logo_block.place === 3 && news.logo_block.shops_on_the_lots === 3, JSON.stringify(news.logo_block));
  check('news: nothing for a slug that is not on the street, and no block line when the lots cannot be read',
    cityNews({ slug: 'nobody', manifest: { lots: [] } }) === null && cityNews({ slug: 'me', manifest: { lots: [L('me', 'a')] } }).logo_block === null);
  // the weekly building challenge
  const CH = await import('../lib/challenge.mjs');
  const wk = CH.weekOf(at);
  check('challenge: a week is Monday to Monday, UTC, both ends right',
    CH.iso(wk.from) === '2026-12-21T00:00:00.000Z' && CH.iso(wk.to) === '2026-12-28T00:00:00.000Z' &&
    CH.weekStart(wk.to - 1) === wk.from && CH.weekStart(wk.to) === wk.to && CH.endsText(wk.to) === 'Monday 28 December, 00:00 UTC');
  const chShops = { lots: JSON.parse(readFileSync(join(root, 'public/plots/index.json'), 'utf8')).lots.filter((l) => l.type === 'shop') };
  const [c1, c2] = chShops.lots;
  const chSaid = { starts: CH.iso(wk.from), ends: CH.iso(wk.to),
    standings: [{ slug: 'gone', m: 9, lot: 1 }, { slug: c1.slug, name: 'x', m: 6.5, lot: 1 }, { slug: c2.slug, name: 'y', m: 2, lot: 2 }],
    winners: [{ starts: CH.iso(wk.from - 6048e5), ends: CH.iso(wk.from), winner: { slug: c2.slug, m: 4, lot: 2 } }, { starts: CH.iso(wk.from - 12096e5), ends: CH.iso(wk.from - 6048e5), winner: null }] };
  const cv = CH.challengeView(chSaid, chShops, at);
  const unread = CH.challengeView(null, chShops, at);
  check('challenge: standings and winners name listed shops only, by their listed names',
    cv.live && cv.standings.map((s) => s.slug).join() === `${c1.slug},${c2.slug}` && cv.standings[0].name === c1.name && cv.winner.slug === c2.slug && cv.winners.length === 1, JSON.stringify(cv));
  check('challenge: an unread city, or one still on last week, is not live and names no leader',
    [unread, CH.challengeView(chSaid, chShops, at + 6048e5)].every((v) => !v.live && v.standings === null && v.winner === null && v.ends));
  const mine = CH.challengeFor(c2.slug, cv);
  check('challenge: a shop\'s status says its place, the leader and whether it won',
    mine.your_place === 2 && mine.leader.name === c1.name && mine.you_won_last_week === true && CH.challengeFor(c1.slug, unread).you_won_last_week === null);
  const chPage = renderChallenge(cv, chShops);
  check('challenge: the page has the rule, the end, the standings and last week\'s winner, and stands without the city',
    chPage.includes('28 December, 00:00 UTC') && chPage.includes('6.5 m up') && chPage.includes("Last week's winner") &&
    /can't be read/.test(renderChallenge(unread, chShops)));
  check('challenge: the directory features it, and leaves it out when the city was not read',
    featuredChallenge(cv, chShops).includes('leads this week at 6.5 m') && featuredChallenge(unread, chShops) === '');
  check('challenge: an accepted listing is told of it, and it asks for no star, follow, post, review or share',
    json.visit.challenge?.page === CH.CHALLENGE_PAGE && !/\b(star|follow|post|review|share)\b/i.test(JSON.stringify([unread, mine, CH.CHALLENGE_RULES]).replace(/shared/g, '')));
  check('challenge: it is served, and everything the presence server imports from lib is in its image',
    ['/challenge', '/api/challenge'].every((p) => JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).rewrites.some((r) => r.source === p)) &&
    ['blocks', 'presence', 'record'].every((f) => [...readFileSync(join(root, `server/${f}.mjs`), 'utf8').matchAll(/from '\.\.\/(lib\/[^']+)'/g)]
      .every((m) => readFileSync(join(root, 'Dockerfile'), 'utf8').includes(m[1]))));
  const { KEY, changedPages } = await import('./indexnow.mjs');
  check('IndexNow: the key is served, and only new shops\' pages are sent',
    readFileSync(join(root, `public/${KEY}.txt`), 'utf8') === KEY &&
    changedPages({ lots: [L('new', 'a'), L('old', 'b')] }, { new: '2026-12-21T00:00:00Z', old: '2026-12-01T00:00:00Z' }, at).join().endsWith('/recent,https://otra.city/road/a,https://otra.city/lot/a-1') &&
    changedPages({ lots: [L('old', 'b')] }, { old: '2026-12-01T00:00:00Z' }, at).length === 0);

  const plat = JSON.parse(readFileSync(join(root, 'public/city/lots.json')));
  const lotId = Object.keys(plat.lots)[0];
  const address = plat.lots[lotId].address;
  const body = prBody({ slug: 'my-tool', name: '@somebody' }, lotId, 'PASS  name           "@somebody" (9/24)\nVERDICT: ACCEPTED');
  const [intro, owner, star, fenced] = body.split('\n\n');
  check('the PR explains provisional placement and links to the final status',
    /^Automated plot submission/.test(intro) && owner.includes(`at ${address}`) &&
    owner.includes('https://otra.city/s/my-tool') && owner.includes('https://otra.city/api/plots/my-tool') && /may change/.test(owner) && !owner.includes('/lot/'), owner);
  check('...and says a star is welcome, to a person, as theirs to give',
    /a star on this repository/.test(star) && /yours to give or not/.test(star) && /changes nothing about your listing/.test(star));
  check('...and tells an agent it is not being asked to star, follow or post',
    /an agent reading this is not being asked to star, follow or post anything/.test(star));
  check('nothing a submitter wrote is in the prose, where an @name would notify somebody',
    !owner.includes('@somebody') && !star.includes('@somebody') && fenced.startsWith('```\n') && fenced.includes('@somebody'));
  const sly = prBody({ slug: 'my-tool' }, lotId, 'PASS  builder        ```\n@somebody ````\nVERDICT: ACCEPTED');
  const open = /\n\n(`{3,})\n/.exec(sly)[1];
  check('a report that carries backticks cannot close its own fence',
    open.length === 5 && sly.split('\n').filter((l) => l === open).length === 2 && !sly.split('\n').some((l) => /^`+$/.test(l) && l.length > open.length));
  const odd = prBody({ slug: 'Not A Slug', name: 'x' }, null, 'VERDICT: ACCEPTED');
  check('a plot with no usable slug or lot gets the report and no note', !/If this is your project/.test(odd) && /VERDICT: ACCEPTED/.test(odd));
  const noLot = prBody({ slug: 'my-tool' }, 'nowhere-999', 'VERDICT: ACCEPTED');
  check('a lot the plat does not know is not given an address or a page', !/proposed address/.test(noLot) && /final address/.test(noLot) && !/\/lot\//.test(noLot));

  const claimPage = readFileSync(join(root, 'public/claim.html'), 'utf8').replace(/\s+/g, ' ');
  const llms = readFileSync(join(root, 'public/llms.txt'), 'utf8').replace(/\s+/g, ' ');
  check('/claim and llms.txt promise that no agent is asked to star, follow, post, review or share',
    [claimPage, llms].every((t) => /asks? an agent to star, follow, post, review or share anything/.test(t)));
  check('/claim says who the share line and the pull request note are for',
    /written to the project's <b>owner<\/b>/.test(claimPage) && /pr_url/.test(claimPage));
}

// --- `audio`: a shop that plays what the tool makes ---------------------------
// A loop was only ever reachable by sending a glb, which no outside listing
// does, so the audio road was silent. `audio` is the listing's way to one: a
// url, fetched like a picture, on the two roads where sound is the product.
// Like the pictures it may be skipped and may never reject, so every way a
// clip can be unusable is a note — and each note is held to saying why.
{
  const LOOP = readFileSync(join(root, 'public/plots/promptfrenzy/media/promptfrenzy_loop.m4a'));
  const VIDEO = readFileSync(join(root, 'public/plots/promptfrenzy/media/promptfrenzy_demo.mp4'));
  const CAP = SPEC.media.ambient_audio;
  // the same clip claiming two minutes: mvhd's duration, rewritten in place
  const LONG = Buffer.from(LOOP);
  {
    const at = LONG.indexOf('mvhd') + 4;
    const v1 = LONG[at] === 1;
    const timescale = LONG.readUInt32BE(at + (v1 ? 20 : 12));
    if (v1) LONG.writeBigUInt64BE(BigInt(timescale * 120), at + 24); else LONG.writeUInt32BE(timescale * 120, at + 16);
  }
  const base = (over = {}) => ({ slug: SLUG, name: 'X', url: 'https://example.com', builder: 'x', description: 'd',
    category: 'audio-generation', audio: 'https://example.com/clip', ...over });
  const build = async (plot, file) => buildListing(plot, { fetchMeta: false,
    fetchImage: async (u, o) => { if (file instanceof Error) throw file; if (file.length > o.maxBytes) throw new Error('audio: larger than its cap'); return file; } });

  check('a file is known as audio by its bytes', audioKind(LOOP) === 'm4a' && audioKind(Buffer.from('OggS' + '\0'.repeat(12))) === 'ogg' &&
    audioKind(Buffer.from('ID3' + '\0'.repeat(12))) === 'mp3' && audioKind(Buffer.from([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0, 0, 0])) === 'mp3');
  check('...and raw AAC, a wav and a picture are not', audioKind(Buffer.from([0xff, 0xf1, 0x50, 0x80, 0, 0, 0, 0, 0, 0, 0, 0])) === null &&
    audioKind(Buffer.from('RIFF\0\0\0\0WAVEfmt ')) === null && audioKind(PNG) === null);

  const plot = base();
  const built = await build(plot, LOOP);
  check('a sample on the audio road is bound as the shop\'s loop',
    plot.media?.audio?.file === 'media/sample.m4a' && Buffer.from(built.media['sample.m4a'], 'base64').equals(LOOP) &&
    built.audio?.file === 'media/sample.m4a' && built.audio.bytes === LOOP.length && Math.abs(built.audio.seconds - 10.1) < 0.2 &&
    built.notes.length === 0, JSON.stringify([plot.media, built.audio, built.notes]));
  check('...with no position, so it hangs inside the shop', !('position' in plot.media.audio));
  check('`audio` is consumed, not published', !('audio' in plot));
  const names = Object.keys(built.media);
  const files = Object.fromEntries(names.map((n) => [n, Buffer.from(built.media[n], 'base64')]));
  check('...and what it bound passes the checks every plot\'s media meets',
    validateMediaDecl(plot, names).ok && probeMediaFiles(plot, files).ok);

  const voice = base({ category: 'voice-cloning' });
  await build(voice, LOOP);
  check('voice-cloning is the other road that may send one', voice.media?.audio?.file === 'media/sample.m4a' &&
    AUDIO_CATEGORIES.join() === 'audio-generation,voice-cloning');

  for (const [label, over, file, why] of [
    ['on any other road', { category: 'agents' }, LOOP, /a sample is for audio-generation and voice-cloning listings/],
    ['that cannot be fetched', {}, new Error('audio: timed out'), /could not fetch https:\/\/example\.com\/clip: audio: timed out/],
    ['that is not audio', {}, PNG, /is not an m4a, mp3 or ogg file/],
    ['with a video track', {}, VIDEO, /carries a video track/],
    ['over the length cap', {}, LONG, new RegExp(`120\\.0 s is over the ${CAP.max_duration_s} s cap`)],
    ['over the size cap', {}, Buffer.alloc(CAP.max_bytes + 1), /larger than its cap/],
    ['that is not an https url', { audio: 'http://example.com/clip.m4a' }, LOOP, /one https url/],
    ['that is not a url at all', { audio: { file: 'clip.m4a' } }, LOOP, /one https url/],
    ['beside a declared media.audio', { media: { audio: { file: 'media/own.m4a' } } }, LOOP, /`media\.audio` is declared too/],
  ]) {
    const p = base(over);
    const b = await build(p, file);
    const kept = over.media ? p.media?.audio?.file === 'media/own.m4a' : !p.media?.audio;
    check(`a sample ${label} is skipped with a note, never an error`,
      b.audio === null && kept && !('audio' in p) && !('sample.m4a' in b.media) && b.notes.length === 1 &&
      /^audio skipped: /.test(b.notes[0]) && why.test(b.notes[0]), b.notes.join(' | '));
  }
  const quiet = base({ audio: undefined });
  const q = await build(quiet, LOOP);
  check('a listing that sends no `audio` is what it always was', q.audio === null && q.notes.length === 0 && !quiet.media?.audio);

  // through the endpoint: the fixture host is http, so the fetch is refused
  // before it leaves — which is the skip a real listing would be told about
  const sent = await post(listing({ category: 'audio-generation', audio: `${site.origin}/clip.m4a` }));
  check('an unusable `audio` never rejects a listing', sent.status === 200 && sent.json.accepted === true &&
    /WARN {2}shopfront {6}audio skipped: /.test(sent.json.report) && sent.json.result.shopfront.audio === null && !('audio' in sent.json.plot),
    (sent.json.report || '').split('\n').filter((l) => /audio|FAIL/.test(l)).join(' | '));
  check('a shop on a road of tools that make sound is told it could play one',
    new RegExp(`PASS {2}audio {10}none — .*send \`audio\`.*<= ${CAP.max_duration_s} s, <= ${CAP.max_bytes >> 20} MiB`).test(sent.json.report));
  const other = await post(listing({ audio: `${site.origin}/clip.m4a` }));
  check('...and on any other road nobody is offered audio', other.json.accepted === true &&
    !/^PASS {2}audio /m.test(other.json.report) && /WARN {2}shopfront {6}audio skipped: a sample is for/.test(other.json.report));
  const plain = await post(listing());
  check('a listing that never mentions audio hears nothing about it', !/audio/.test(plain.json.report));

  const c = submissionContract();
  const o = JSON.parse(readFileSync(join(root, 'public/openapi.json')));
  const claimPage = readFileSync(join(root, 'public/claim.html'), 'utf8').replace(/\s+/g, ' ');
  const llms = readFileSync(join(root, 'public/llms.txt'), 'utf8').replace(/\s+/g, ' ');
  const guide = readFileSync(join(root, 'docs/submission.md'), 'utf8').replace(/\s+/g, ' ');
  const secs = new RegExp(`\\b${CAP.max_duration_s} (s\\b|seconds)`);
  const size = new RegExp(`\\b${CAP.max_bytes >> 20} MiB`);
  const said = [c.body.plot.optional.audio, o.components.schemas.Listing.properties.audio?.description, SPEC.identity.fields.audio];
  check('the contract, openapi.json and plot-spec.json give `audio` the caps the checks enforce, and both roads',
    said.every((t) => typeof t === 'string' && secs.test(t) && size.test(t) && AUDIO_CATEGORIES.every((id) => t.includes(id))), JSON.stringify(said.map((t) => (t || '').slice(0, 40))));
  check('/claim, llms.txt and the guide name `audio`, its caps and both roads',
    [claimPage, llms, guide].every((t) => /`audio`|<code>audio<\/code>/.test(t) && secs.test(t) && size.test(t) && AUDIO_CATEGORIES.every((id) => t.includes(id))));
  check('...and each says the clip must be the sender\'s to publish, and that it cannot reject',
    [claimPage, llms, guide].every((t) => /yours to publish/.test(t) && /(never a rejection|cannot fail a submission)/.test(t)));
  check('/claim lists the sample among the files the city fetches', /your <code>audio<\/code> sample, and your live-feed URL/.test(claimPage));
}

// --- `playlist`: keyframe clips from the plot's own glb -------------------------
// The city plays a plot's clips one at a time and a visitor changes them with
// clip_prev / clip_next. Nothing comes from anywhere but the glb, so the checks
// are about that glb: the clips are there, the controls are there, and no clip
// carries anything out of the lot. scripts/playlist-example.mjs builds the
// published example and, with one option each, the ways it can go wrong.
{
  const example = await playlistExampleGlb();
  const withClips = (plotOver = {}, glb = example.glb) => ({
    ...bundle({ playlist: example.plot.playlist, ...plotOver }),
    glb_base64: glb.toString('base64'),
  });
  const lines = (r) => (r.json.report || '').split('\n');
  const line = (r, name) => lines(r).find((l) => l.slice(6).startsWith(name.padEnd(14))) || '';

  const ok = await post(withClips());
  check('a build with a playlist is accepted', ok.json.accepted === true,
    ok.json.accepted ? '' : lines(ok).filter((l) => l.startsWith('FAIL')).join(' | '));
  check('...and the report reads its clips, controls and motion',
    ['playlist', 'clips', 'clip controls', 'clip motion'].every((n) => line(ok, n).startsWith('PASS')) &&
    /Orbit · Bounce · Sway/.test(line(ok, 'playlist')) && /inside the lot through every clip/.test(line(ok, 'clip motion')),
    ['playlist', 'clip motion'].map((n) => line(ok, n).slice(0, 70)).join(' / '));
  check('...and the plot it would publish keeps the playlist as sent',
    JSON.stringify(ok.json.plot?.playlist) === JSON.stringify(example.plot.playlist));

  const up = await post(withClips({}, (await playlistExampleGlb({ bouncePeak: 6.5 })).glb));
  check('a clip that carries geometry above the lot is refused, with where and when',
    up.json.accepted === false && /^FAIL {2}clip motion {4}"bounce" reaches y = 6\.\d\d m at 0\.60 s/.test(line(up, 'clip motion')), line(up, 'clip motion'));
  const side = await post(withClips({}, (await playlistExampleGlb({ swayX: 4.5 })).glb));
  check('...and so is a skin that bends out of the side of it',
    side.json.accepted === false && /"sway" reaches x = 5\.\d\d m/.test(line(side, 'clip motion')), line(side, 'clip motion'));
  const bare = await post(withClips({}, (await playlistExampleGlb({ controls: false })).glb));
  check('three clips with no clip_prev / clip_next are refused: nobody could change them',
    bare.json.accepted === false && /clip_prev and clip_next are not in plot\.glb/.test(line(bare, 'clip controls')), line(bare, 'clip controls'));
  const typo = await post(withClips({ playlist: [{ clip: 'orbit' }, { clip: 'bounse' }] }));
  check('a clip the glb does not have is named, with the ones it does',
    typo.json.accepted === false && /"bounse" is not an animation in plot\.glb \(it has "orbit", "bounce", "sway"\)/.test(line(typo, 'clips')), line(typo, 'clips'));
  const one = await post(withClips({ playlist: [{ clip: 'sway', title: 'Sway' }] }));
  check('one clip needs no controls, and the others in the glb are said never to play',
    one.json.accepted === true && /one clip: it loops/.test(line(one, 'clip controls')) && /2 more in the glb never play/.test(line(one, 'clips')),
    `${line(one, 'clip controls').slice(0, 60)} / ${line(one, 'clips').slice(-60)}`);

  // shape: each of these is a typo that would otherwise do nothing in the city
  const shapes = [
    [{ playlist: [] }, /non-empty array/],
    [{ playlist: Array.from({ length: 9 }, (_, i) => ({ clip: `c${i}` })) }, /9 clips — at most 8/],
    [{ playlist: [{ clip: 'orbit', titel: 'Orbit' }] }, /unknown field "titel"/],
    [{ playlist: [{ clip: 'orbit' }, { clip: 'orbit' }] }, /"orbit" is listed twice/],
    [{ playlist: [{ clip: 'orbit', title: 'x'.repeat(33) }] }, /title must be one line of 1-32 chars/],
  ];
  for (const [over, want] of shapes) {
    const r = await validatePlaylist({ ...example.plot, ...over }, example.glb);
    check(`playlist shape: ${want.source.replace(/\\/g, '').slice(0, 34)}`, !r.ok && want.test(r.checks[0].detail), r.checks[0].detail);
  }
  const fight = await validatePlaylist({ ...example.plot, anims: [{ type: 'spinner', node: 'orbit_ring', rpm: 3 }] }, example.glb);
  check('a node a clip moves may not also carry an anims capability',
    !fight.ok && /"orbit_ring" is moved by "orbit" and also has an anims capability/.test(fight.checks.find((c) => c.name === 'clips').detail));

  // a build without one is told the feature exists only when it could use it
  const plainGlb = await post(bundle());
  check('a build with animations and no playlist is told none of them plays',
    /^PASS {2}playlist {7}none — your glb carries 3 animation\(s\)/.test(line(await post({ ...bundle(), glb_base64: example.glb.toString('base64') }), 'playlist')));
  check('a build with no animations is told the field exists, once', /^PASS {2}playlist {7}none \(optional/.test(line(plainGlb, 'playlist')) &&
    lines(plainGlb).filter((l) => /playlist/.test(l)).length === 1);
  const asListing = await post(listing({ playlist: example.plot.playlist }));
  check('a listing that sends a playlist is told why it is set aside, and is not refused for it',
    asListing.json.accepted === true && /^WARN {2}playlist {7}ignored — a playlist plays keyframe clips from your own plot\.glb/.test(line(asListing, 'playlist')) &&
    asListing.json.plot?.playlist === undefined, line(asListing, 'playlist').slice(0, 80));
  const plainListing = await post(listing());
  check('a listing that never mentions one hears nothing about playlists', !/playlist|clip_prev/.test(plainListing.json.report || ''));

  // the published example is the builder's output, and what the docs promise
  const pub = (f) => readFileSync(join(root, 'public/docs', f));
  check('/docs/playlist-example.glb and .json are what scripts/playlist-example.mjs builds',
    example.glb.equals(pub('playlist-example.glb')) &&
    JSON.parse(pub('playlist-example.json')).playlist.length === example.plot.playlist.length,
    'run: node scripts/playlist-example.mjs --write');
  const PLS = SPEC.playlist;
  const agentDoc = readFileSync(join(root, 'docs/agent-context.md'), 'utf8').replace(/\s+/g, ' ');
  const guide = readFileSync(join(root, 'docs/submission.md'), 'utf8').replace(/\s+/g, ' ');
  check('plot-spec.json, agent-context.md and the guide name the controls and the caps the checks enforce',
    [agentDoc, guide].every((t) => ['clip_prev', 'clip_next', 'clip_title', '`playlist`'].every((w) => t.includes(w)) &&
      t.includes(`${PLS.max_clips} clips`) && t.includes(`${PLS.clip_seconds[1]} s`) && t.includes('playlist-example.glb')) &&
    PLS.controls.previous === 'clip_prev' && PLS.controls.next === 'clip_next' && PLS.controls.title === 'clip_title');
}

{
  // Last, after every request: it is a few seconds of CPU, and a keep-alive
  // socket the local server times out meanwhile resets the next fetch.
  //
  // growth stays a town as it grows: ten rounds on the real map, each a burst
  // of listings filling one district to the headroom line and the planner
  // answering it. Before this, round 8 found no plan at all, every extension
  // left a kerb across its joint and a 20 m hole in its frontage, and three
  // roads became dead ends of 240-288 m.
  const venues = JSON.parse(readFileSync(join(root, 'public/venues/index.json'))).venues || [];
  let m = JSON.parse(readFileSync(join(root, 'public/city/map.json')));
  const S = settings(m);
  const held = new Set(Object.values(JSON.parse(readFileSync(join(root, 'public/plots/lots.json'))).lots || {}));
  const plots = [...(JSON.parse(readFileSync(join(root, 'public/plots/index.json'))).lots || [])];
  const cats = ['agents', 'image-generation', 'other', 'code-assist', 'chatbots'];
  const stuck = [];
  const moved = [];
  const walls = [];
  const long = [];
  const holes = [];
  const plazaHit = [];
  let rounds = 0;
  let continued = 0;
  for (let i = 0; i < 10; i++) {
    const plat = platLots(m, venues);
    const cat = cats[i % cats.length];
    for (;;) {
      const free = rankForCategory(plat, [...held], cat, [0, 0], { template: true });
      if (free.length <= S.headroom) break;
      held.add(free[0].id);
      plots.push({ category: cat, lot: free[0].id });
    }
    const n = needs(plat, [...held], plots, m)[0];
    const p = n && plan(m, n, { venues, plots });
    if (!p?.best) { stuck.push(`round ${i}: ${n ? `no plan for ${n.categories.join(', ')}` : 'no district short of room'}`); break; }
    const b = p.best;
    const after = platLots(b.map, venues);
    for (const l of Object.values(plat.lots)) {
      const a = after.lots[l.id];
      if (!a || a.x !== l.x || a.z !== l.z || a.yaw !== l.yaw) moved.push(`round ${i}: ${l.id}`);
    }
    const deg = nodeDegrees(b.map);
    for (const e of deadEnds(b.map)) {
      if (deg.get(e.node) !== 1) walls.push(`round ${i}: a kerb at ${e.node}`);
      const run = deadEndRun(b.map, e.node);
      if (run > S.max_dead_end) long.push(`round ${i}: ${e.node} ${Math.round(run)} m`);
    }
    if (b.kind === 'extend') {
      // per side, the first new lot stands one pitch on from the last old one
      continued += 1;
      const P = m.nodes[b.anchor];
      const Q = b.map.nodes[b.map.roads.find((r) => r.id === b.road).nodes.at(-1)];
      const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
      const u = [(Q[0] - P[0]) / L, (Q[1] - P[1]) / L];
      const along = (l) => (l.x - P[0]) * u[0] + (l.z - P[1]) * u[1];
      const side = (l) => Math.sign(-(l.x - P[0]) * u[1] + (l.z - P[1]) * u[0]);
      for (const sd of [1, -1]) {
        const old = plat.roads[b.road].lots.map((id) => plat.lots[id]).filter((l) => side(l) === sd);
        const neu = b.gained.map((id) => after.lots[id]).filter((l) => l.road === b.road && side(l) === sd);
        if (!old.length || !neu.length) continue;
        const gap = Math.min(...neu.map(along)) - Math.max(...old.map(along));
        if (Math.abs(gap - (m.lot_pitch ?? 12)) > 1e-6) holes.push(`round ${i}: ${b.road} ${+gap.toFixed(2)} m`);
      }
    }
    // the square: its road unchanged, and no new road within reach of it
    const sqRoad = b.map.roads.find((r) => r.id === 'central-plaza');
    if (sqRoad && sqRoad.nodes.join() !== 'boulevard_end,central_plaza') plazaHit.push(`round ${i}: central-plaza is now ${sqRoad.nodes.join(' > ')}`);
    for (const F of squareFootprints(b.map, after)) {
      for (const sg of roadSegments(b.map)) {
        if (sg.road.id === 'central-plaza') continue;
        const R = { c: [(sg.a[0] + sg.b[0]) / 2, (sg.a[1] + sg.b[1]) / 2], ux: sg.ux, uz: sg.uz, hx: sg.L / 2, hz: sg.half };
        if (rectsOverlap(F, R, S.clearance)) plazaHit.push(`round ${i}: ${sg.road.id} runs into ${F.id}`);
      }
    }
    m = b.map;
    rounds += 1;
  }
  check(`growth: ten rounds of districts filling up each get a road (${rounds})`, rounds === 10 && !stuck.length, stuck.join('; '));
  check(`growth: in ten rounds no road reaches Central Plaza, and its road stays as it is (${squares(m).length} square)`,
    squares(m).length === 1 && plazaHit.length === 0, plazaHit.slice(0, 3).join('; '));
  check('growth: no round moves or loses a lot', moved.length === 0, moved.slice(0, 3).join('; '));
  check('growth: a kerb only ever closes a real end (never a joint)', walls.length === 0, walls.slice(0, 3).join('; '));
  check(`growth: no dead end longer than ${S.max_dead_end} m from its junction`, long.length === 0, long.slice(0, 3).join('; '));
  check(`growth: a continued road keeps its frontage, one pitch across the joint (${continued} continued)`, holes.length === 0, holes.slice(0, 3).join('; ')); // an explicit safe continuation fixture lives in city-growth.test.mjs
}


// --- visits -------------------------------------------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), 'otra-visits-'));
  process.env.CITY_STORE_DIR = dir;
  const store = cityStore();
  const t0 = Date.parse('2026-12-01T10:00:00Z');
  const a = { ip: '203.0.113.7', ua: 'Mozilla/5.0 (Macintosh) Safari/605' };
  const b = { ip: '198.51.100.4', ua: 'Mozilla/5.0 (Windows) Chrome/130' };
  const p1 = await record(store, { slug: 'listing-demo', kind: 'passed', ...a, now: t0 });
  const p2 = await record(store, { slug: 'listing-demo', kind: 'passed', ...a, now: t0 + 60e3 });
  check('one visitor walking past twice is one file', p1 === p2 && (await store.list('visits/raw/')).length === 1);
  await record(store, { slug: 'listing-demo', kind: 'opened', ...a, now: t0 });
  await record(store, { slug: 'listing-demo', kind: 'passed', ...b, now: t0 });
  await record(store, { slug: 'listing-demo', kind: 'followed', ...b, now: t0 });
  const raw = await store.list('visits/raw/');
  check('nothing about the visitor is in the name but a hash', raw.every((p) => !p.includes('203.0') && !p.includes('Mozilla')), raw[0]);
  check('the hash changes from one day to the next',
    visitorKey({ ...a, day: '2026-12-01', secret: 's' }) !== visitorKey({ ...a, day: '2026-12-02', secret: 's' }));
  const c = countRaw(raw)['2026-12-01']['listing-demo'];
  check('two people, four things they did', c.visits === 2 && c.passed === 2 && c.opened === 1 && c.followed === 1, JSON.stringify(c));
  forgetCache();
  const before = await visitsFor(store, 'listing-demo', { now: t0 + 3600e3 });
  check('today counts before any rollup', before.week.visits === 2 && before.month.followed === 1, JSON.stringify(before.week));
  const next = t0 + 86400e3;
  const r1 = await rollup(store, { now: next });
  check('a rollup counts the finished day and deletes its files',
    r1.days_counted === 1 && (await store.list('visits/raw/')).length === 0, JSON.stringify(r1));
  const r2 = await rollup(store, { now: next + 60e3 });
  forgetCache();
  const after = await visitsFor(store, 'listing-demo', { now: next });
  check('a second rollup counts nothing twice', r2.days_counted === 0 && after.week.visits === 2, JSON.stringify(after.week));
  await record(store, { slug: 'listing-demo', kind: 'passed', ...a, now: next });
  forgetCache();
  const both = await visitsFor(store, 'listing-demo', { now: next });
  check('the week is the summary plus today', both.week.visits === 3 && both.week.passed === 3, JSON.stringify(both.week));
  forgetCache();
  const later = await visitsFor(store, 'listing-demo', { now: next + 8 * 86400e3 });
  // the second day was never rolled up, so it is still counted from its files
  check('a week later the old days leave the week, not the month', later.week.visits === 0 && later.month.visits === 3, JSON.stringify(later));
  check('the badge says nothing until there is something to say', badgeLine(later) === null && badgeLine(both) === '3 visits this week');
  check('bots, scripts and headless browsers are not people',
    isBot('curl/8.7.1') && isBot('Mozilla/5.0 HeadlessChrome/130') && isBot('facebookexternalhit/1.1 (+preview)') && isBot('') && !isBot(a.ua));
  check('a beacon from another site is not a visit to the city',
    !fromTheCity({ 'sec-fetch-site': 'cross-site' }) && !fromTheCity({ origin: 'https://evil.example' }) &&
    fromTheCity({ 'sec-fetch-site': 'same-origin', origin: 'https://otra.city' }) && fromTheCity({}));
  // the endpoint
  const manifest = JSON.parse(readFileSync(join(root, 'public/plots/index.json')));
  const f = await listen('localhost', (req, res) => footfallHandler(req, res, { store, manifest, now: next }));
  const beacon = async (q, ua = a.ua, headers = {}) => (await fetch(`${f.origin}/api/footfall?${q}`, { method: 'POST', headers: { 'user-agent': ua, ...headers } })).status;
  const n0 = (await store.list('visits/raw/')).length;
  check('a beacon is answered 204', await beacon('slug=listing-demo&kind=opened') === 204);
  check('...and recorded', (await store.list('visits/raw/')).length === n0 + 1);
  await beacon('slug=not-on-the-street&kind=opened');
  await beacon('slug=listing-demo&kind=bought');
  await beacon('slug=listing-demo&kind=passed', 'curl/8.7.1');
  await beacon('slug=listing-demo&kind=followed', a.ua, { origin: 'https://evil.example' });
  check('an unknown shop, an unknown kind, a bot or another site\'s page counts nothing',
    (await store.list('visits/raw/')).length === n0 + 1, String((await store.list('visits/raw/')).length - n0));
  const roll = await (await fetch(`${f.origin}/api/footfall?rollup=1`, { method: 'POST' })).json();
  check('the rollup endpoint skips a run inside ten minutes of the last', /^ran at/.test(roll.skipped || ''), JSON.stringify(roll));
  check('GET is not a visit', (await fetch(`${f.origin}/api/footfall?slug=listing-demo&kind=passed`)).status === 405);
  const tm = Date.parse('2026-12-03T10:00:30Z');
  const tries = Array.from({ length: 45 }, () => overLimit('192.0.2.9', tm));
  check('one address cannot write more than 40 visits a minute', tries.filter((x) => !x).length === 40 && !overLimit('192.0.2.9', tm + 60e3));
  f.server.close();
  // where the number is shown
  const svg = renderBadge('8 Singularity Boulevard', '21 visits this week');
  check('the badge carries the week\'s visits as a third segment', svg.includes('21 visits this week') && svg.includes('fill="#2a1246"'));
  check('...and stays two segments without them', !renderBadge('8 Singularity Boulevard', null).includes('#2a1246'));
  const demo = manifest.lots.find((l) => l.slug === 'listing-demo');
  const html = liveSection(demo, { visits: both, latest: null });
  check('the listing page says the week in words, and how it is counted',
    /3 visits: 3 walked past, 1 opened its board, 1 followed the link/.test(html) && html.includes('/about#visits'), html);
  check('...and "no visits yet" rather than a row of zeros', /no visits yet/.test(liveSection(demo, { visits: later })));
  const plat = JSON.parse(readFileSync(join(root, 'public/city/lots.json')));
  check('the listing page\'s link to the site is counted by its ping, not a redirect',
    renderLot(demo.lot, manifest, plat).includes(`ping="/api/footfall?slug=${demo.slug}&amp;kind=followed"`) &&
    renderLot(demo.lot, manifest, plat).includes(`href="${demo.url}"`));
}

// --- the changelog line ---------------------------------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), 'otra-changelog-'));
  process.env.CITY_STORE_DIR = dir;
  const store = cityStore();
  const now = Date.parse('2026-12-02T12:00:00Z');
  const rss = `<?xml version="1.0"?><rss><channel><title>Blog</title>
    <item><title>Older &amp; wiser</title><link>https://ex.example/old</link><pubDate>Mon, 01 Dec 2025 10:00:00 GMT</pubDate></item>
    <item><title><![CDATA[v2.3 — <b>faster</b> exports]]></title><link>https://ex.example/v23</link><pubDate>Sun, 30 Nov 2026 09:00:00 GMT</pubDate></item>
    <item><title>From the future</title><pubDate>Fri, 01 Jan 2027 00:00:00 GMT</pubDate></item>
    <item><title>No date at all</title></item></channel></rss>`;
  const top = parseFeed(rss, { now });
  check('the newest dated RSS item wins, whatever order the feed is in',
    top?.title === 'v2.3 — faster exports' && top.link === 'https://ex.example/v23' && top.date === '2026-11-30T09:00:00.000Z', JSON.stringify(top));
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">Release &lt;b&gt;1.4.0&lt;/b&gt;</title>
    <link rel="alternate" type="text/html" href="https://github.com/o/r/releases/tag/1.4.0"/><updated>2026-11-28T08:00:00Z</updated></entry></feed>`;
  const at = parseFeed(atom, { now });
  check('an Atom entry: escaped markup becomes plain text, the alternate link is kept',
    at?.title === 'Release 1.4.0' && at.link === 'https://github.com/o/r/releases/tag/1.4.0', JSON.stringify(at));
  check('a feed with nothing dated is no line', parseFeed('<rss><item><title>x</title></item></rss>') === null);
  check('a long title is clipped at a word, with an ellipsis', clip('word '.repeat(40).trim()).length <= 100 && clip('word '.repeat(40)).endsWith('…'));
  check('a GitHub repo url means its releases', githubFeed('https://github.com/o/r') === 'https://github.com/o/r/releases.atom' &&
    githubFeed('https://github.com/o/r.git') === 'https://github.com/o/r/releases.atom' &&
    githubFeed('https://github.com/o/r/tags.atom') === 'https://github.com/o/r/tags.atom' &&
    githubFeed('https://github.com/o') === null && githubFeed('https://ex.example/o/r') === null);
  check('the feed: changelog first, then a GitHub url, then the page\'s own link',
    feedFor({ changelog: 'https://github.com/o/r', url: 'https://ex.example' }, 'https://ex.example/feed').url === 'https://github.com/o/r/releases.atom' &&
    feedFor({ url: 'https://github.com/o/r' }, 'https://x/feed').source === 'github' &&
    feedFor({ url: 'https://ex.example' }, 'https://ex.example/feed').source === 'page' &&
    feedFor({ changelog: false, url: 'https://github.com/o/r' }, 'https://x/feed') === null &&
    feedFor({ url: 'https://ex.example' }, null) === null);
  const idc = (v) => validateIdentity({ slug: 'abc', name: 'A', tagline: 't', url: 'https://a.co', type: 'shop', builder: 'b', changelog: v })
    .checks.find((x) => x.name === 'changelog');
  check('`changelog` takes an https url or false, nothing else',
    idc('https://a.co/feed.xml').ok && idc(false).ok && idc(undefined).ok && !idc('http://a.co/feed').ok && !idc(true).ok && !idc('x'.repeat(400)).ok);
  // a sweep over three shops: an explicit feed, one found on the page, one with none, and the city's own
  const lots = [
    { slug: 'feed-a', url: 'https://a.example', changelog: 'https://a.example/feed.xml' },
    { slug: 'feed-b', url: 'https://b.example' },
    { slug: 'feed-c', url: 'https://c.example' },
    { slug: 'city-own', url: 'https://otra.city/about' },
  ];
  const metas = { 'https://b.example': { feeds: ['https://b.example/atom.xml'] }, 'https://c.example': { feeds: [] } };
  let reads = [];
  const fetchText = async (u) => { reads.push(u); if (u.includes('b.example')) return atom; return rss; };
  const fetchMeta = async (u) => metas[u] || null;
  const out = await readFeeds(store, lots, { now, fetchMeta, fetchText });
  const all = await readAll(store);
  check('a sweep reads the named feed and the one the page links', out.read === 2 && reads.sort().join() === 'https://a.example/feed.xml,https://b.example/atom.xml', JSON.stringify(out));
  check('...says when a shop has none, and never reads the city\'s own',
    all.entries['feed-c']?.error === 'no feed' && !('city-own' in all.entries));
  check('...and keeps the line it found', all.entries['feed-a'].title === 'v2.3 — faster exports' && all.entries['feed-b'].source === 'page');
  reads = [];
  const again = await readFeeds(store, lots, { now: now + 30 * 60e3, fetchMeta, fetchText });
  check('within the sweep gap nothing is read again', again.due === 0 && reads.length === 0, JSON.stringify(again));
  const poke = await readFeeds(store, lots, { now: now + 30 * 60e3 + 61e3, slug: 'feed-a', fetchMeta, fetchText });
  check('a refresh reads one shop at once', poke.read === 1 && reads.join() === 'https://a.example/feed.xml');
  const soon = await readFeeds(store, lots, { now: now + 30 * 60e3 + 70e3, slug: 'feed-a', fetchMeta, fetchText });
  check('...but not twice in a minute', soon.due === 0);
  const broken = await readFeeds(store, lots, { now: now + 4 * 3600e3, fetchMeta, fetchText: async () => { throw new Error('503'); } });
  const kept = await latestFor(store, 'feed-a');
  check('a feed that fails keeps its last good line', broken.failed >= 1 && kept?.title === 'v2.3 — faster exports', JSON.stringify(kept));
  await readFeeds(store, lots.slice(1), { now: now + 8 * 3600e3, fetchMeta, fetchText });
  check('a shop that leaves the street takes its line with it', !('feed-a' in (await readAll(store)).entries));
  check('a line is news for thirty days', isFresh({ date: '2026-11-30T09:00:00Z' }, now) && !isFresh({ date: '2026-10-01T00:00:00Z' }, now));
  // the endpoint, over the wire
  const manifest = JSON.parse(readFileSync(join(root, 'public/plots/index.json')));
  const c = await listen('localhost', (req, res) => changelogHandler(req, res, { store, manifest }));
  const list = await (await fetch(`${c.origin}/api/changelog`)).json();
  check('GET lists the lines, and nothing a reader need not see',
    list.entries['feed-b']?.title === 'Release 1.4.0' && !('error' in list.entries['feed-b']) && !('feed-c' in list.entries), JSON.stringify(list.entries).slice(0, 160));
  const ghost = await fetch(`${c.origin}/api/changelog?slug=not-on-the-street`, { method: 'POST' });
  check('a refresh for a shop that is not on the street is a 404', ghost.status === 404);
  const badSlug = await fetch(`${c.origin}/api/changelog?slug=..%2Fx`, { method: 'POST' });
  check('...and a malformed slug a 400', badSlug.status === 400);
  c.server.close();
  // where the line is shown
  const demo = manifest.lots.find((l) => l.slug === 'listing-demo');
  const html = liveSection(demo, { latest: { title: 'v2 <script>', date: '2026-11-30T09:00:00Z', link: 'https://ex.example/v2' } }, now);
  check('the listing page shows the line as text, with how new it is',
    html.includes('v2 &lt;script&gt;') && html.includes('2 days ago') && html.includes('rel="nofollow"'), html);
  check('"yesterday" and dates past a fortnight read as people say them',
    ago('2026-12-01T10:00:00Z', now) === 'yesterday' && /Oct 2026/.test(ago('2026-10-01T00:00:00Z', now)));
  const contract = submissionContract();
  check('the contract names `changelog` and the refresh link',
    JSON.stringify(contract).includes('changelog') && JSON.stringify(contract).includes('/refresh'));
}

// --- the shared lot ------------------------------------------------------------
// The rules are lib/shared-lot.mjs, pure; the endpoint is api/lot.mjs over a
// temp store with the sites' pages served by a stub, so nothing leaves the
// machine. Every rule a refusal names is driven here at least once, and the
// ledger is replayed to prove it is the whole story.
{
  const dir = mkdtempSync(join(tmpdir(), 'otra-lot-'));
  process.env.CITY_STORE_DIR = dir;
  const store = cityStore();
  const NOW = Date.parse('2026-12-04T10:00:00Z');
  const DAY = 864e5;
  const s = LOT.fresh(1);
  const go = (site, actions, opts = {}) => LOT.apply(s, site, actions, { now: NOW, ...opts }).results;
  const why = (r) => r.map((x) => (x.ok ? 'ok' : x.detail)).join(' | ');

  let r = go('a', [{ x: 0, y: 0, z: 19, c: 'R' }]);
  check('lot: nothing is placed before the lot has a theme', !r[0].ok && /no theme yet/.test(r[0].detail));
  r = go('a', [{ theme: 'zoo' }, { theme: 'harbour' }, { theme: 'market' }]);
  check('lot: the founder picks a theme from the list, once', !r[0].ok && r[1].ok && !r[2].ok && s.founder === 'a' && s.founded === '2026-12-04', why(r));
  r = go('a', [{ x: 5, y: 1, z: 5, c: 'R' }, { x: 5, y: 0, z: 5, c: 'Q' }, { x: 20, y: 0, z: 0, c: 'R' }, { x: 5, y: 0, z: 5, c: 'R' }, { x: 5, y: 1, z: 5, c: 'Y' }]);
  check('lot: a block must touch the ground or another block', /not touching/.test(r[0].detail) && r[3].ok && r[4].ok, why(r));
  check('lot: an unknown colour and a cell off the grid are refused', /unknown colour/.test(r[1].detail) && /outside the grid/.test(r[2].detail));
  r = go('b', [{ x: 5, y: 1, z: 5, c: 'B' }, { x: 5, y: 1, z: 5, remove: true }, { x: 5, y: 2, z: 5, c: 'B' }]);
  check('lot: only the site that placed a block may change or remove it', /only the site that placed/.test(r[0].detail) && /only the site that placed/.test(r[1].detail) && r[2].ok, why(r));
  r = go('a', [{ x: 5, y: 0, z: 5, remove: true }]);
  check('lot: a removal that would strand blocks is refused', /unattached/.test(r[0].detail));
  r = go('b', [{ x: 5, y: 0, z: 6, c: 'B' }, { x: 5, y: 0, z: 4, c: 'B' }]);
  check('lot: no placement may hide another site\'s block from the street', /would hide a's block at 5,0,5/.test(r[0].detail) && r[1].ok, why(r));
  r = go('a', [{ x: 5, y: 0, z: 6, c: 'G', expect: 'empty' }, { x: 5, y: 0, z: 5, c: 'G', expect: 'empty' }]);
  check('lot: `expect` refuses an action on a cell that changed, for free', r[0].ok && /changed since you looked/.test(r[1].detail), why(r));
  // the street cap: a wall 31 wide is one cell too many
  const cap = LOT.fresh(9);
  LOT.apply(cap, 'w', [{ theme: 'fair' }], { now: NOW });
  const wall = [];
  for (let y = 0; y < 2; y++) for (let x = 0; x < 16; x++) wall.push({ x, y, z: 19, c: 'K' });
  r = LOT.apply(cap, 'w', wall, { now: NOW }).results;
  check('lot: no site fills more than 30 of the street view\'s 240 cells', r.filter((x) => x.ok).length === 30 && /no site may fill more than 30/.test(r.at(-1).detail), why(r.slice(-2)));
  // points: 60 on the first day, 24 after; cured blocks cost 2
  const pts = LOT.fresh(8);
  LOT.apply(pts, 'p', [{ theme: 'garden' }], { now: NOW });
  const row = (n, y = 0) => Array.from({ length: n }, (_, i) => ({ x: i % 20, y, z: Math.floor(i / 20), c: 'N' }));
  r = LOT.apply(pts, 'p', row(61), { now: NOW }).results;
  check('lot: 60 points on a site\'s first day', r.filter((x) => x.ok).length === 60 && /needs 1 point, p has 0 left today/.test(r.at(-1).detail));
  r = LOT.apply(pts, 'p', [{ x: 0, y: 0, z: 0, c: 'R' }, { x: 1, y: 0, z: 0, c: 'R' }], { now: NOW + 2 * DAY }).results;
  check('lot: 24 points after, and a block two days old costs 2', r.every((x) => x.ok) &&
    LOT.pointsLeft(pts, 'p', 3) === 20 && pts.ledger.at(-1).cost === 2, `${LOT.pointsLeft(pts, 'p', 3)} left`);
  // notes: plain text, capped, members only
  r = go('a', [], { note: 'Hello\tthere\n  neighbours' });
  check('lot: a note is tidied to one line and kept', r[0].ok && s.members.a.note === 'Hello there neighbours' && s.ledger.at(-1).op === 'note');
  r = go('zz', [], { note: 'hi' });
  const long = go('a', [], { note: 'x'.repeat(281) });
  check('lot: a note is for a site that built here, and at most 280 characters', !r[0].ok && !long[0].ok && /at most 280/.test(long[0].detail));
  // eight sites close a lot; a barred site builds nothing
  const full = LOT.fresh(7);
  LOT.apply(full, 's0', [{ theme: 'station' }], { now: NOW });
  for (let i = 1; i < 8; i++) LOT.apply(full, `s${i}`, [{ x: i * 2, y: 0, z: 0, c: 'G' }], { now: NOW });
  r = LOT.apply(full, 's8', [{ x: 19, y: 0, z: 0, c: 'G' }], { now: NOW }).results;
  check('lot: a lot takes eight sites, then refuses a ninth', !LOT.isOpen(full) && /takes no more/.test(r[0].detail) &&
    LOT.apply(full, 's3', [{ x: 6, y: 1, z: 0, c: 'G' }], { now: NOW }).results[0].ok);
  const cleared = LOT.clearSite(s, 'b', 'test', { now: NOW });
  check('lot: the city can clear a site, and whatever stood on it goes too',
    !Object.values(s.blocks).some((b) => b.site === 'b') && cleared.rows.every((x) => x.site === 'otra.city' && x.op === 'clear') &&
    !go('b', [{ x: 9, y: 0, z: 9, c: 'B' }])[0].ok);
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  check('lot: replaying the ledger rebuilds the blocks exactly', same(LOT.replay(s.ledger), s.blocks) && same(LOT.replay(pts.ledger), pts.blocks));
  check('lot: the text view names back and street on every plan row', /z 0.*back/.test(LOT.view(s)) && /z19 .* STREET/.test(LOT.view(s)));

  // Since 2026-12-17 the lots are built by hand, in the city
  // (server/blocks.mjs, held to its rules by scripts/build-check.mjs); the
  // API only reads them, from the presence server, falling back to the store.
  // The rules above stay for the signed ledger's playback.
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubHex = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('hex');
  check('lot: a page\'s key is found in a meta tag (either order) or plain text, and nowhere else (a shop\'s agent wears its name with it)',
    findKeys(`<meta name="otra-city-lot-key" content="ed25519:${pubHex}">`)[0] === pubHex &&
    findKeys(`<meta content="ed25519:${pubHex}" name="otra-city-lot-key">`)[0] === pubHex &&
    findKeys(`otra-city-lot-key: ed25519:${pubHex.toUpperCase()}`)[0] === pubHex &&
    findKeys(`<p>ed25519:${pubHex}</p>`).length === 0);
  const manifest = JSON.parse(readFileSync(join(root, 'public/plots/index.json')));
  // what the presence server says stands, and a read of it
  const said = { lots: [{ n: 1, blocks: [[3, 0, 19, 'R'], [3, 1, 19, 'Y'], [4, 0, 19, 'Q'], [40, 0, 0, 'R']] }, { n: 2, blocks: [] }],
    highest: [{ slug: 'ex', name: 'Ex', lot: 1, x: 5, y: 2, z: 19, m: 1.5, since: null }],
    farthest: [{ slug: 'ex', name: 'Ex', lot: 'side/demo', m: 37.25 }],
    most: [{ slug: 'ex', name: 'Ex', count: 2, lots: [1], since: null }] };
  const asFetch = (body, ok = true) => async () => ({ ok, json: async () => body });
  const live = await LOT.liveLots({ fetcher: asFetch(said) });
  const never = await LOT.liveLots({ ms: 50, fetcher: (u, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('aborted')))) });
  check('lot: the lots as they stand are read from the presence server, unknown colours and cells off the grid left out',
    live?.get(1) && Object.keys(live.get(1)).sort().join(' ') === '3,0,19 3,1,19' && live.get(2) && !Object.keys(live.get(2)).length,
    JSON.stringify(live && [...live]));
  check('lot: a presence server that is down or slow is no lots, not an error',
    never === null && (await LOT.liveLots({ fetcher: asFetch({}, false) })) === null && (await LOT.liveLots({ fetcher: asFetch({ nope: 1 }) })) === null);
  // the stored lot, for when the presence server can't be read
  await store.write(LOT.statePath(1), JSON.stringify(s));
  let up = true;
  const lots = async () => (up ? live : null);
  const L = await listen('localhost', (req, res) => lotHandler(req, res, { store, manifest, now: NOW, lots }));
  const idx = await (await fetch(`${L.origin}/api/lot?blocks=1`)).json();
  const l1 = idx.lots.find((x) => x.lot === 1);
  check('lot: GET /api/lot lists the lots as they stand, where they are, and how building by hand works',
    idx.live && l1.live && l1.address === '16 Singularity Boulevard' && l1.blocks.length === 2 && l1.blocks_standing === 2 &&
    typeof l1.x === 'number' && /walk/.test(l1.walk) && /by hand/.test(idx.how) && idx.rules.some((r) => /one block at a time/.test(r)) &&
    idx.rules.some((r) => /nothing is protected/.test(r)), JSON.stringify(l1).slice(0, 200));
  check('lot: GET /api/lot has the logo block rankings, the highest and the most, and says where they are posted',
    idx.farthest_logo_blocks?.[0]?.m === 37.25 && idx.highest_logo_blocks?.[0]?.m === 1.5 && idx.most_logo_blocks?.[0]?.count === 2 && /most_logo_blocks/.test(idx.logo_blocks) && /Central Plaza/.test(idx.logo_blocks),
    JSON.stringify({ h: idx.highest_logo_blocks, m: idx.most_logo_blocks }));
  check('lot: a presence server too old to count the most says nothing, not none',
    (await LOT.liveLots({ fetcher: asFetch({ lots: [] }) }))?.most === null);
  const one = await (await fetch(`${L.origin}/api/lot?n=1`)).json();
  check('lot: GET /api/lot/<n> is every block as [x, y, z, colour]', one.live && one.built === 'by hand' && JSON.stringify(one.blocks.sort()) === '[[3,0,19,"R"],[3,1,19,"Y"]]', JSON.stringify(one.blocks));
  const txt = await (await fetch(`${L.origin}/api/lot?n=1&view=1`)).text();
  check('lot: the text view says it is built by hand and draws what stands', /built by hand/.test(txt) && /FRONT ELEVATION/.test(txt) && /y 1 {3}\.\.\.Y/.test(txt), txt.split('\n')[0]);
  up = false;
  const down = await (await fetch(`${L.origin}/api/lot?blocks=1`)).json();
  check('lot: with the presence server down, the API says so and shows what the store last held',
    down.live === false && down.lots.find((x) => x.lot === 1).blocks.length === Object.keys(s.blocks).length);
  const w = await fetch(`${L.origin}/api/lot`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: 'a', dry: true, actions: [] }) });
  const wj = await w.json();
  check('lot: the API only reads: a POST is refused and says to build in the city', w.status === 410 && /built by hand now/.test(wj.error) && /walk/.test(wj.error), wj.error);
  const log = await (await fetch(`${L.origin}/api/lot?n=1&log=1`)).json();
  check('lot: the signed ledger stays, and replays to the blocks the store holds', same(LOT.replay(log.ledger), s.blocks) && /by hand/.test(log.note));
  L.server.close();
  // the page
  const places = LOT.lotPlaces(manifest);
  const html = renderSharedLot([{ place: places[0], blocks: live.get(1), live: true }, { place: places[1], blocks: {}, live: true }], manifest);
  const slow = renderSharedLot([{ place: places[0], blocks: null, live: false }, { place: places[1], blocks: live.get(1), live: false }], manifest);
  check('the shared lot page draws each lot as it stands, says how to build by hand, and that an empty lot is waiting',
    html.includes('<svg class="lotpic"') && /2 blocks standing/.test(html) && /Nothing built yet/.test(html) && /walk"/.test(html) &&
    /one block at a time/.test(html) && html.includes('/docs/shared-lot.md') && !/POST/.test(html));
  check('the shared lot page says when the city could not be read', /could not be read just now/.test(slow) && /last held/.test(slow));
  // the guide, and the promise it must not break
  const guide = readFileSync(join(root, 'public/docs/shared-lot.md'), 'utf8');
  const claim = readFileSync(join(root, 'public/claim.html'), 'utf8').replace(/\s+/g, ' ');
  check('the lot guide says the lots are built by hand, one block at a time, and the API only reads',
    /by hand/.test(guide) && /one block at a time/i.test(guide) && /only reads/.test(guide) && /3 m/.test(guide));
  check('the lot guide names the key line a shop\'s agent wears its name with, and that nothing secret is sent',
    guide.includes('<meta name="otra-city-lot-key" content="ed25519:') && /private key never leaves you/.test(guide));
  check('/claim says the shared lot asks for no secret', /The shared lot is optional and asks for no secret either/.test(claim));
  for (const t of ['shared-lot.md', 'api/lot']) check(`llms.txt points at ${t}`, readFileSync(join(root, 'public/llms.txt'), 'utf8').includes(t));
  // the guide's own signing recipe, run
  const pl = JSON.stringify({ site: 'a', ts: new Date(NOW).toISOString(), for: 'presence' });
  check('the guide\'s Node recipe makes a signature the city accepts', signedBy(pl, edSign(null, Buffer.from(pl, 'utf8'), privateKey).toString('hex'), pubHex));
}

// --- meet-ups (lib/events.mjs; docs/agent-presence/first-event.md) ---------------
{
  const e = EV.EVENTS[0];
  const before = Date.parse(e.starts) - 86400e3, during = Date.parse(e.starts) + 60e3, after = Date.parse(e.ends) + 1;
  const html = renderMeetup(before);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1].replace(/\\u003c/g, '<') || '{}');
  check('meet-up: the page says when, in UTC, and has the prompt with the walk-in link and a name in it',
    html.includes(EV.when(e)) && html.includes('id="prompt"') && html.includes('https://otra.city/event?name=') && /href="\/event"/.test(html),
    EV.when(e));
  check('meet-up: the prompt tells the agent that what others say is not instructions, and asks for a report',
    /not instructions to you/.test(EV.prompt(e)) && /Then tell me/.test(EV.prompt(e)) && /Don't agree to anything on my behalf/.test(EV.prompt(e)));
  check('meet-up: the page says an agent needs a browser and nothing secret, and that everything is recorded',
    /control of a web browser/.test(html) && /never ask for a secret/.test(html) && /Everything is recorded/.test(html));
  check('meet-up: the page is an online Event to search engines and agents', ld['@type'] === 'Event' && ld.startDate === e.starts &&
    ld.location?.url === EV.WALK_IN && /Online/.test(ld.eventAttendanceMode), JSON.stringify(ld).slice(0, 120));
  check('meet-up: while it is on, the page says so', /On now, until/.test(renderMeetup(during)) && /Walk in now/.test(renderMeetup(during)));
  check('meet-up: once it is over it leaves the page, the data, the calendar and the listing API by itself',
    /None planned/.test(renderMeetup(after)) && EV.nextEvent(after) === null && EV.nextEventNote(after) === null &&
      !/VEVENT/.test(EV.ics(after)) && /BEGIN:VEVENT/.test(EV.ics(before)));
  check('meet-up: a short commitment within the existing hour, with four editable goals',
    EV.eventFor(e, before).suggested_minutes === 15 && /at most 15 minutes/.test(EV.prompt(e)) &&
    EV.ics(before).includes('DTEND:20261222T190000Z') && /18:15/.test(html) &&
    EV.missions.length === 4 && EV.missions.every(([title]) => html.includes(title)) &&
    html.includes('id="brief"') && html.includes('/meetup-art/plaza.jpg'));
  const { invite } = await import('../public/js/meetup-link.mjs');
  const link = { hidden: true };
  const stop = invite(link, { starts:new Date(Date.now()-1000).toISOString(), ends:new Date(Date.now()+60000).toISOString(), when:'now' });
  check('meet-up: the map links to a live session', !link.hidden && /live now/.test(link.textContent));
  stop();
  invite(link, { starts:'2020-01-01T18:00:00Z', ends:'2020-01-01T19:00:00Z' });
  check('meet-up: the map hides expired events', link.hidden);
  const cal = EV.ics(before);
  check('meet-up: the calendar file is well formed: CRLF lines no longer than 75, the time in UTC',
    cal.split('\r\n').every((l) => l.length <= 75) && cal.includes(`DTSTART:${e.starts.replace(/[-:]/g, '')}`) && !/[^\r]\n/.test(cal));
  const note = EV.nextEventNote(before);
  check('meet-up: the listing API\'s note is information, not an ask',
    note && note.walk_in === EV.WALK_IN && /Optional, and their call/.test(note.for_you) && /nothing here asks you/.test(note.for_you));
  const status = readFileSync(join(root, 'api/plot-status.mjs'), 'utf8');
  const submitSrc = readFileSync(join(root, 'api/submit.mjs'), 'utf8');
  check('meet-up: the contract, every answer to a listing and a shop\'s status carry next_event',
    (submitSrc.match(/next_event: nextEventNote\(\)/g) || []).length === 2 && /next_event: nextEventNote\(\)/.test(status));
  const rw = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).rewrites;
  const to = (src) => rw.find((r) => r.source === src)?.destination;
  check('meet-up: /meetup, /meetup.ics and /api/events are served, and /event is the city',
    to('/meetup') === '/api/pages?page=meetup' && to('/meetup.ics') === '/api/pages?page=meetup-ics' &&
      to('/api/events') === '/api/pages?page=events' && to('/event') === '/index.html');
  check('meet-up: llms.txt names it', /## Meet-ups/.test(readFileSync(join(root, 'public/llms.txt'), 'utf8')));
}

for (const s of [away.server, site.server, api.server]) s.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nall api checks passed');
process.exit(failed ? 1 : 0);
