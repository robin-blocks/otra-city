// Visits: tell the city that somebody came by a shop (api/footfall.mjs,
// lib/footfall.mjs). Three things are counted, each once per shop per page
// load (the server then counts each visitor once a day):
//
//   passed     the visitor spent a moment within a few metres of the shop's
//              front, walking or standing: not a frame or two on the way
//              to somewhere else, and not the instant before the map opens
//   opened     they opened its board in the street or its card on the map
//   followed   they followed its link to the project's own site
//
// Only on otra.city itself, and never in an embed (that is the owner's own
// page, counting its own readers), a headless or automated browser, or a
// local or preview build. Nothing is stored in the browser; the beacon
// carries the slug and the kind, and nothing else.
import { referral } from './referral.mjs';
import { standingPoint } from '/js/city-map.mjs';

const NEAR = 9;            // metres from the pavement spot outside the shop
const EVERY = 0.5;         // seconds between checks of where the visitor is
const DWELL = 1.5;         // seconds near a shop before it counts as passed

export function createFootfall({ embed = false, headless = false } = {}) {
  const enabled = /^(www\.)?otra\.city$/.test(location.hostname) && !embed && !headless && !navigator.webdriver;
  const tags = new URLSearchParams(location.search);
  const launch = tags.get('launch');
  const source = referral(location.search, document.referrer);
  const fromGroup = source === 'facebook' && tags.get('utm_campaign') === 'group_showcase';
  const channel = ['linkedin','facebook'].includes(source) ? source : null;
  let attributed = false;
  const sent = new Set();
  let spots = [];
  let wait = 0;

  function note(slug, kind) {
    if (!slug) return;
    if (attributed && kind === 'followed' && slug === launch) {
      note(slug, 'launchfollow');
      if (fromGroup) note(slug, 'groupfollow');
      if (channel) note(slug, channel + 'follow');
    }
    const key = `${slug}|${kind}`;
    if (sent.has(key)) return;
    sent.add(key);
    if (!enabled) return;
    if (kind === 'opened' || kind === 'followed') window.gtag?.('event', 'shop_' + kind, { shop_slug:slug });
    let url = `/api/footfall?slug=${encodeURIComponent(slug)}&kind=${kind}`;
    if ((kind === 'referred' || kind === 'launchfollow') && tags.has('viaPack'))
      url += '&pack=' + encodeURIComponent(tags.get('viaPack'));
    try {
      if (!navigator.sendBeacon?.(url)) fetch(url, { method: 'POST', keepalive: true }).catch(() => {});
    } catch { /* a count is never worth an error */ }
  }

  return {
    enabled,
    note,
    /** the shops to watch for: the street manifest's lots */
    watch(lots) {
      if (launch && lots?.some(p => p.slug === launch && !p.notice) &&
          (location.pathname === '/s/' + launch || new URLSearchParams(location.search).get('plot') === launch ||
           lots.some(p => p.slug === launch && location.pathname === '/lot/' + p.lot + '/walk'))) {
        const arrive = () => {
          if (document.hidden) return;
          document.removeEventListener('visibilitychange', arrive);
          attributed = true;
          note(launch, 'referred');
          if (fromGroup) note(launch, 'groupvisit');
          if (channel) note(launch, channel + 'visit');
        };
        document.addEventListener('visibilitychange', arrive);
        arrive();
      }
      spots = (lots || []).filter((l) => l.slug && Number.isFinite(l.x)).map((l) => ({ slug: l.slug, t: 0, ...standingPoint(l) }));
    },
    /** call every frame with the visitor's position */
    update(dt, pos) {
      wait -= dt;
      if (wait > 0 || !spots.length) return;
      wait = EVERY;
      for (const s of spots) {
        if (s.t >= DWELL) continue;
        if (Math.abs(s.x - pos.x) < NEAR && Math.abs(s.z - pos.z) < NEAR && Math.hypot(s.x - pos.x, s.z - pos.z) < NEAR) {
          s.t += EVERY;
          if (s.t >= DWELL) note(s.slug, 'passed');
        }
      }
    },
    /** what this page has noted, for the walkthrough */
    get noted() { return [...sent]; },
  };
}
