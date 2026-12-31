import { mark, trackPack, verify } from '../lib/marketing.mjs';
import { ownerHandoff, proofFor, verifiedNote } from '../lib/owner.mjs';
// GET /api/plots/<slug> — machine-readable plot status, so agents can check
// slug availability before building and "am I live yet" after submitting,
// without scraping the SPA (which returns 200 for every /s/ URL).
//
// Three answers, not two. A slug that has been accepted is neither live nor
// free for the ~60-80 s it spends in the pipeline (PR open -> CI -> merge ->
// deploy), and answering "free — submit at POST ..." during that window reads
// as "your submission did nothing" to the agent that just submitted, and as an
// invitation to a second agent that wants the same name. So an in-flight slug
// answers 202 with the PR it is riding on.
//
// And a fourth since 2026-11-27: a listing that passed everything except the
// backlink is held (lib/pending.mjs), and answers 202 with stage
// `awaiting-backlink` and the one thing it is waiting for.
import { nearby } from '../lib/scouting.mjs';
import { launchPack } from '../lib/launch-pack.mjs';
import { badgeSnippets } from '../lib/badge.mjs';
import { pendingStore, readClaim, publicView } from '../lib/pending.mjs';
import { cityStore, within } from '../lib/city-store.mjs';
import { visitsFor } from '../lib/footfall.mjs';
import { latestFor } from '../lib/changelog.mjs';
import { nextEventNote } from '../lib/events.mjs';
import { visitInvite, cityNews } from '../lib/come-back.mjs';
import { liveLots } from '../lib/shared-lot.mjs';

const UA = { 'user-agent': 'otra-city-bot/1.0' };

async function gh(path, token) {
  const r = await fetch(`https://api.github.com${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', ...UA },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GET ${path} -> ${r.status}`);
  return r.json();
}

// Is this slug somewhere between "accepted" and "on the street"? Two places to
// look: merged onto main but not deployed yet, and an open bot PR carrying it.
// The bot pushes generated files with [skip ci]. Preview checks on the new
// head cannot tell us whether the original validation job merged the PR.
export function publicationState(pr, checks, run) {
  const failed = run?.status === 'completed' && run.conclusion !== 'success';
  const blocked = pr.mergeable === false || failed || (!run && checks === 'failed');
  if (blocked) return {
    stage: 'stalled', pr_url: pr.html_url, checks: 'failed',
    detail: 'PR #' + pr.number + (pr.mergeable === false ? ' has a merge conflict' : ' failed validation or publication') +
      '. Stop polling and give the PR link to the city maintainer. Do not resubmit.',
  };
  const state = run && run.status !== 'completed' ? 'running' : checks;
  return {
    stage: 'validating', pr_url: pr.html_url, checks: state,
    detail: 'PR #' + pr.number + ' is awaiting publication. Keep polling this URL until live:true.',
  };
}

async function inFlight(slug) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO;
  if (!token || !repo) return null;
  try {
    const merged = await gh(`/repos/${repo}/contents/public/plots/${slug}/plot.json?ref=main`, token);
    if (merged) {
      return { stage: 'deploying', detail: 'Merged to main. Keep polling until live:true.' };
    }
    const prs = await gh(`/repos/${repo}/pulls?state=open&per_page=100`, token);
    const pr = (prs || []).find((p) => p.head?.ref?.slice(0, p.head.ref.lastIndexOf('-')) === 'plot/' + slug);
    if (!pr) return null;
    let checks = null;
    try {
      const runs = await gh(`/repos/${repo}/commits/${pr.head.sha}/check-runs`, token);
      const list = runs?.check_runs || [];
      checks = list.length
        ? (list.every((c) => c.status === 'completed')
            ? (list.every((c) => c.conclusion === 'success') ? 'passed' : 'failed')
            : 'running')
        : 'queued';
    } catch { /* check-runs is a nicety, never the answer */ }
    const [details, history] = await Promise.all([
      gh(`/repos/${repo}/pulls/${pr.number}`, token).catch(() => null),
      gh(`/repos/${repo}/actions/workflows/validate-plots.yml/runs?branch=${encodeURIComponent(pr.head.ref)}&event=pull_request&per_page=1`, token).catch(() => null),
    ]);
    if (details?.merged) return { stage: 'deploying', detail: 'Merged. Keep polling until live:true.' };
    return publicationState(details || pr, checks, history?.workflow_runs?.[0]);
  } catch {
    return null;   // GitHub being unreachable must not turn a free slug into an error
  }
}

// A listing that passed everything except the backlink and is being held
// (lib/pending.mjs). Asked last, after the plot itself and the pipeline, and
// never allowed to be the reason a status answer fails.
async function awaitingBacklink(slug) {
  try {
    const store = pendingStore();
    return store ? await readClaim(store, slug) : null;
  } catch { return null; }
}

// The same shape as the in-flight 202, so a poller written for one reads the
// other: `pending: true` and a `stage`. Exported for the checks.
export function heldSlug(slug, claim) {
  const view = publicView(claim);
  const until = claim.expires.slice(0, 10);
  return {
    slug,
    exists: false,
    available: false,
    live: false,
    pending: true,
    stage: view.stalled ? 'stalled' : 'awaiting-backlink',
    pr_url: null,
    checks: null,
    ...view,
    proof: proofFor(slug, claim.url, claim.expires),
    permalink: `https://otra.city/s/${slug}`,
    badge: badgeSnippets(slug),
    note: view.stalled
      ? `the permalink appeared on ${claim.url} but the listing then failed to publish (see stalled.failed) — ` +
        `submit it again at POST /api/plots/submit; this claim is dropped on ${until}`
      : `this listing passed every check except the permalink: add ${view.waiting_for.text} to ${claim.url} and it publishes itself — ` +
        `the page is re-read every few hours until ${until}, or at once with POST https://otra.city/api/pending?slug=${slug}. ` +
        'The claim is unverified and reserves nothing: a submission whose own page carries the permalink is accepted first.',
  };
}

// A free slug is the moment /claim says to put the permalink on your page,
// before the dry run reads it — so the answer hands over the snippet then,
// not only after a submission has already failed the backlink check.
export function freeSlug(slug) {
  return {
    slug,
    exists: false,
    available: true,
    pending: false,
    note: 'slug is free — put the permalink (or the badge below) on the page at your url, then submit at POST /api/plots/submit ' +
      'with "dry": true first; free lots are in GET /api/plots vacant[] (ask for one with "lot" in plot.json)',
    permalink: `https://otra.city/s/${slug}`,
    badge: badgeSnippets(slug),
  };
}

// A slug that was evicted is free like any other, but its owner coming back
// to ask deserves to hear why it went. From the public record, never an error.
async function evictedRecord(base, slug) {
  try {
    const r = await fetch(`${base}/plots/evictions.json`);
    if (!r.ok) return {};
    const last = ((await r.json()).evictions || []).filter((e) => e.slug === slug).at(-1);
    return last ? { evicted: { on: last.evicted, lot: last.lot, reason: last.reason,
      note: 'evicted because its site stopped answering — resubmit any time; the slug is free' } } : {};
  } catch { return {}; }
}

const VISITS_WHAT = 'week = the last 7 days, month = the last 30, today included. previous_week = the preceding 7 days when available. visits: people (one per person per day); ' +
  'passed: walked past the shop; opened: opened its board or map card; followed: followed the link to your site. ' +
  'Counted in the city and listing pages at otra.city; no IP address is stored. https://otra.city/about#visits';

export default async function handler(req, res) {
  res.setHeader('content-type', 'application/json');
  res.setHeader('access-control-allow-origin', '*');
  const url = new URL(req.url, 'http://x');
  const slug = (url.searchParams.get('slug') || '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: 'invalid slug' }));
    return;
  }
  const token = url.searchParams.get('handoff');
  if (token) res.setHeader('cache-control','private, no-store');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const base = `https://${host}`;
  try {
    const [plotRes, indexRes] = await Promise.all([
      fetch(`${base}/plots/${slug}/plot.json`),
      fetch(`${base}/plots/index.json`),
    ]);
    if (!plotRes.ok) {
      // only now, on the miss, is it worth asking GitHub anything
      const pending = await inFlight(slug);
      if (pending) {
        res.statusCode = 202;
        res.end(JSON.stringify({
          slug,
          exists: false,
          available: false,
          live: false,
          pending: true,
          stage: pending.stage,
          pr_url: pending.pr_url ?? null,
          checks: pending.checks ?? null,
          permalink: `https://otra.city/s/${slug}`,
          badge: badgeSnippets(slug),
          note: pending.detail,
        }, null, 2));
        return;
      }
      const claim = await awaitingBacklink(slug);
      if (claim) {
        res.statusCode = 202;
        const held = heldSlug(slug, claim);
      if (verify(slug,token,'agent')) held.proof.status_url += '?handoff=' + token;
      res.end(JSON.stringify(held, null, 2));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ ...freeSlug(slug), ...(await evictedRecord(base, slug)) }, null, 2));
      return;
    }
    const plot = await plotRes.json();
    const index = indexRes.ok ? await indexRes.json() : { lots: [] };
    const lot = index.lots.find((l) => l.slug === slug);
    // What has happened since it was listed: who came by, and the newest line
    // of its changelog. Both are best effort, and neither may hold this up.
    const store = lot ? cityStore() : null;
    const [visits, latest, lots, registry] = await Promise.all([
      store ? within(1500, visitsFor(store, slug)) : null,
      store ? within(1500, latestFor(store, slug)) : null,
      lot ? within(1500, liveLots({ ms: 1500 })) : null,
      lot ? within(1500, fetch(`${base}/plots/lots.json`).then((r) => (r.ok ? r.json() : null))) : null,
    ]);
    const news = lot && registry?.listedAt ? cityNews({ slug, manifest: index, listedAt: registry.listedAt, lots }) : null;
    const pack = launchPack(lot);
    const tracking = trackPack(pack,slug,token);
    const handoff = ownerHandoff(lot, pack, visits, news);
    if (tracking) {
      handoff.next += ' Give the owner the full launch link with its query intact. Follow redirects for attachments. Only after presenting the pack, optionally POST once to acknowledge_url with no body. This self-report is optional. Do not open the owner link to test it.';
      handoff.acknowledge_url = tracking.acknowledge;
      if (req.method === 'GET') await mark(store,slug,tracking.id,'retrieved');
    }
    res.statusCode = 200;
    res.end(JSON.stringify({
      slug,
      exists: true,
      available: false,
      live: !!lot,
      stage: lot ? 'live' : 'deploying',
      pending: false,
      // where it stands: the lot id and address are the city's word, whatever
      // the submission asked for (a taken lot falls back to the nearest free)
      ...(handoff ? { verification: { complete: true, action_required: false, note: verifiedNote } } : {}),
      owner_handoff: handoff,
      nearby: lot ? nearby(index, slug) : null,
      position: lot ? { lot: lot.lot, address: lot.address, road: lot.road, x: lot.x, z: lot.z, yaw: lot.yaw } : null,
      // the city's next meet-up (lib/events.mjs), for the owner to hear of
      next_event: nextEventNote(),
      lot_url: lot ? `https://otra.city/lot/${lot.lot}` : null,
      permalink: `https://otra.city/s/${slug}`,
      embed: `https://otra.city/embed?plot=${slug}`,
      // the permalink as a badge showing this address — see lib/badge.mjs
      badge: handoff ? { ...badgeSnippets(slug), note: verifiedNote } : badgeSnippets(slug),
      // absolute here, unlike the root-relative path in the street manifest,
      // because everything else in this response is a link you can follow
      poster: lot?.poster ? `https://otra.city${lot.poster}` : null,
      launch_pack: pack,
      // a notice to quit: the site has not answered the inspector's daily
      // knock for 48 h, and the plot is evicted on evict_on unless it comes
      // back. null when there is none. See docs/submission.md.
      notice: lot?.notice ?? null,
      // people who came by in the 3D city, at most once each a day: `visits`
      // is how many people, the rest is what they did (lib/footfall.mjs).
      // null when the city has no numbers to give.
      visits: visits ? { ...visits, what: VISITS_WHAT } : null,
      // the newest entry of its changelog, as shown on its board and listing
      // page, and how to have it re-read now (lib/changelog.mjs)
      changelog: latest ? { ...latest, refresh: `POST https://otra.city/api/plots/${slug}/refresh` } : null,
      // what has changed around it, for an agent with only HTTP, and how to
      // walk in as itself, for one with a browser (lib/come-back.mjs)
      news,
      visit: lot ? visitInvite({ slug, name: lot.name, lot: lot.lot }) : null,
      preview: `https://otra.city/preview?glb=/plots/${slug}/plot.glb`,
      plot,
    }, null, 2));
  } catch (e) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
}
