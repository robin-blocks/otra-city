// The upgrade: the next submission, ready to send.
//
// Every report has always ended "send images, logo and colors on your next
// submission", and almost nobody did. Of 30 outside owners accepted to
// 2026-12-02, 26 never sent another request; the 4 that did sent it within the
// same sitting. An agent submitting a listing is usually one stop on a list of
// directories, so the moment it reads its own report is the only moment there
// is. A line of advice asks it to go and find a logo and a colour; this hands
// it the request with them already in.
//
// So for a listing the city built, the response carries `upgrade`:
//
//   found        what the city read off the listing's own page that would make
//                a better shop: a png icon that builds as a solid 3D mark
//                (tested here, with the same reader the template uses), the
//                page's theme-color, its meta description as `about`, the
//                LinkedIn page it links as `linkedin`
//   still_yours  what only the owner can supply (a screenshot of the thing
//                working, a feed to show on the board), and why
//   body         the plot exactly as it was sent, plus everything in `found`,
//                with "dry": true — one POST away from a dry run of the
//                better shop. Null when nothing was found.
//
// Nothing here is a new rule. Every value comes from the owner's own page,
// every field is one the listing could have sent, and sending it is the
// ordinary update path: same slug, same host, the shop rebuilt in place. It is
// worded as an offer, and an agent may change or drop any of it.
import { imageKind } from './site-meta.mjs';
import { voxeliseLogo } from './logo-voxels.mjs';

export const UPGRADE_FIELDS = ['logo', 'colors', 'about', 'linkedin', 'facebook', 'images', 'changelog'];
// how many of a page's icons are fetched to find one that builds
const ICON_TRIES = 2;
const ABOUT_MAX = 1000;

const hex = (c) => (/^#?[0-9a-f]{6}$/i.test(String(c || '')) ? `#${String(c).replace('#', '').toLowerCase()}` : null);

/**
 * `sent`     the plot as it arrived, before the city derived anything
 * `plot`     the plot as it will be published (the city's colour is on it)
 * `built`    buildListing's answer: `source`, `logo` (the mark, or null), `meta`
 * `fetchImage(url, opts)` fetches one icon; injectable for the check suite
 */
export async function upgradeFor({ sent, plot, built, fetchImage, maxBytes = 2 << 20 }) {
  if (!sent || !built) return null;
  const meta = built.meta || null;
  const found = [];
  const still = [];

  // A logo that builds. Only a png can be read for its shape, and only one
  // whose shape reads as a mark — an icon that is a full square of colour is
  // not offered, because the shop would still wear its monogram.
  if (!built.logo) {
    let hit = null;
    for (const icon of (meta?.icons || []).slice(0, ICON_TRIES)) {
      try {
        const buf = await fetchImage(icon.url, { maxBytes, label: 'icon', timeoutMs: 5000 });
        if (imageKind(buf) !== 'png') continue;
        const mark = voxeliseLogo(buf);
        if (mark && mark.cells >= 6) { hit = { icon, cells: mark.cells }; break; }
      } catch { /* an icon that will not load is simply not offered */ }
    }
    if (hit) {
      found.push({ field: 'logo', value: hit.icon.url,
        from: `your page's ${hit.icon.rel}${hit.icon.size ? ` (${hit.icon.size} px png)` : ''} — it reads as a solid mark, so the city builds it in 3D instead of your monogram` });
    } else {
      still.push({ field: 'logo', why: typeof sent.logo === 'string'
        ? 'the logo you sent could not be built as a mark: send a png with a transparent background'
        : 'no png icon on your page reads as a mark: send `logo`, an https png with a transparent background (or your favicon .ico), ' +
          'and it is built in 3D and worn on your shop\'s logo block' });
    }
  }

  // Colours. Without them the shop wears one of five city schemes, the same
  // as its neighbours. A page's theme-color is the owner's own brand colour.
  const sentColors = sent.colors && typeof sent.colors === 'object' ? sent.colors : null;
  if (!hex(sentColors?.primary)) {
    const primary = meta?.themeColor || null;
    const accent = hex(sentColors?.accent) || hex(sent.color) || hex(plot?.color);
    if (primary) {
      found.push({ field: 'colors', value: { primary, ...(accent ? { accent } : {}) },
        from: `primary is the theme-color on your page${accent ? '; accent is the colour your shop has now' : ''} — the facade is painted in them instead of a city scheme` });
    } else {
      still.push({ field: 'colors', why: '{"primary": "#rrggbb", "accent": "#rrggbb"}: your brand colours, or the shop wears a city scheme like its neighbours' });
    }
  }

  // About: the longer text the listing page shows under the sentence.
  if (typeof sent.about !== 'string' || !sent.about.trim()) {
    const d = String(meta?.description || '').replace(/\s+/g, ' ').trim();
    const said = String(sent.description || '').replace(/\s+/g, ' ').trim();
    if (d.length > said.length + 20 && d.length <= ABOUT_MAX) {
      found.push({ field: 'about', value: d, from: 'your page\'s meta description, shown under "About" on your listing page — rewrite it if you like' });
    } else {
      still.push({ field: 'about', why: `up to ${ABOUT_MAX} characters of plain text for your listing page: what it does, who it is for` });
    }
  }

  if (!sent.facebook) {
    still.push({ field: 'facebook', ...(meta?.facebook ? { suggestion: meta.facebook } : {}),
      why: 'Ask the owner to confirm a public Facebook Page or profile for the project before adding it. We link it and may tag it in a feature.' });
  }

  // LinkedIn (lib/linkedin.mjs). Asked of every listing that did not send it,
  // because the listing page links it and it is the page otra.city tags when
  // it features a shop: the one the owner's own site links, when there is one.
  if (typeof sent.linkedin !== 'string' || !sent.linkedin.trim()) {
    if (meta?.linkedin) {
      found.push({ field: 'linkedin', value: meta.linkedin,
        from: 'the LinkedIn page your site links to — your listing page links it, and it is the page otra.city tags if it features your shop on LinkedIn' });
    } else {
      still.push({ field: 'linkedin', why: 'your LinkedIn company page (https://www.linkedin.com/company/<name>/), or your profile for a one-person project: ' +
        'your listing page links it, and it is the page otra.city tags if it features your shop on LinkedIn' });
    }
  }

  // Pictures. The city found the og:image or will photograph the page; a
  // screenshot of the thing working is the one picture only the owner has.
  if (built.source !== 'images') {
    still.push({ field: 'images', why: built.source === 'og:image'
      ? 'your og:image is on the building now; one or two screenshots of the product working (https png, jpg or webp) say more'
      : 'the city will photograph your page for the building; one or two screenshots of the product working (https png, jpg or webp) say more' });
  }

  // A changelog. Found on the page, it is shown without being sent; only
  // when there is none is it worth asking for.
  if (sent.changelog === undefined && !(meta?.feeds || []).length) {
    still.push({ field: 'changelog', why: 'the url of your RSS or Atom feed, or your GitHub repo: its newest entry goes on your board and your listing page, and changes whenever you ship' });
  }

  if (!found.length && !still.length) return null;
  const body = found.length ? {
    plot: { ...structuredClone(sent), ...Object.fromEntries(found.map((f) => [f.field, f.value])) },
    dry: true,
  } : null;
  return {
    note: (body
      ? 'Your shop can be better than this, and the next submission is ready: `body` is the plot as you sent it plus what the city found on your page. '
        + 'Send it as it is (it is a dry run), read the report, then send it again without "dry" — same slug, same host, and the shop is rebuilt in place. '
      : 'Your shop can be better than this. ')
      + (still.length ? 'The fields under `still_yours` are the ones only you can supply. ' : '')
      + 'Optional, and the owner\'s call: change or drop anything.',
    found,
    still_yours: still,
    body,
  };
}
