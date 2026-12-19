// A shop's logo block face, in the shop's own colours (Robin, 2026-12-19:
// "encourage agents to submit a favicon/small logo so that the blocks look a
// bit more personalised ... use their colour scheme and logo wherever
// possible").
//
// A logo block shows its shop's logo as pixels: at most ICON_MAX a side, in
// at most ICON_COLOURS of the logo's own colours, kept in plot.json as
// `logo_block.icon` ({ palette, rows }: a row is a string, `.` for clear and
// a digit or letter for a palette colour), so the page paints every face
// without fetching anything (public/js/logo-face.mjs).
//
// Where the logo comes from, best first:
//   logo              the listing's own `logo`: a png or a favicon .ico
//   apple-touch-icon  its page's app icon: a filled square, made to be a tile
//   icon              its page's png icons, biggest first, then its .ico ones
//   favicon           /favicon.ico at its site's root, which nearly every
//                     site has whether its page names it or not
// The first that reads as a picture wins. An svg cannot be read here, so it
// is passed over, and so is a wordmark or a banner (wider than MAX_ASPECT to
// one): squeezed onto a square face it cannot be read, and a site's square
// icon or its letters can. A page on a shared platform (a GitHub repo, a
// Medium post), or on a host whose pages wear the host's favicon unless
// they set their own (a Hugging Face space), offers the platform's icon, not
// the listing's, so it is not read at all: only a `logo` the listing sends.
// When none reads, the block wears the shop's letters.
import { decodeImage } from './logo-voxels.mjs';
import { onSharedHost } from './submitter-host.mjs';

export const ICON_MAX = 24;        // pixels a side, at most: a block is half a metre
export const ICON_COLOURS = 12;    // colours, at most
const ICON_BYTES = 512 * 1024;     // a favicon bigger than this is not a favicon
const TRIES = 3;                   // icons fetched, at most, to find one that reads
const SOLID = 0.5;                 // a cell is drawn when this much of it is not clear
const MIN_CELLS = 6;
const MAX_ASPECT = 1.8;            // wider (or taller) than this is a wordmark or a banner
const PAGE_ASPECT = 1.25;          // ...and an icon a page names is square, or it is a picture
const INDEX = '0123456789abcdefghijklmnopqrstuvwxyz';

// Hosts whose pages wear the host's own favicon unless the page sets one,
// on top of the shared platforms lib/submitter-host.mjs knows
const HOST_ICON = ['hf.space', 'rentry.co', 'rentry.org', 'notion.site', 'streamlit.app', 'gradio.live',
  'glitch.me', 'webflow.io', 'framer.website', 'wixsite.com', 'blogspot.com', 'wordpress.com', 'sites.google.com'];
const hostIcon = (url) => {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return onSharedHost(url) || HOST_ICON.some((h) => host === h || host.endsWith(`.${h}`)) || host === 'sites.google.com';
};

const hex2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
const toHex = ([r, g, b]) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/**
 * An image ({ width, height, px }, RGBA) as a logo block's pixels: cropped to
 * what is not clear, shrunk to ICON_MAX a side (never grown: a 16 px favicon
 * stays 16 px), each pixel the average of what it covers, then the colours
 * cut to ICON_COLOURS, most used first. Null for nothing worth drawing: an
 * empty image, a few stray pixels, or one flat colour with no shape.
 */
export function iconPixels(img, { max = ICON_MAX, colours = ICON_COLOURS, maxAspect = MAX_ASPECT } = {}) {
  if (!img?.width || !img?.height || !img.px) return null;
  const { width: w, height: h, px } = img;
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] < 40) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return null;
  // An opaque image with a wide plain margin (a small wordmark in the middle
  // of a white square) is cut to what is on the margin, so what is there
  // fills the face, or shows itself for the wordmark it is.
  {
    let solid = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (px[(y * w + x) * 4 + 3] >= 40) solid++;
    if (solid >= 0.95 * (x1 - x0 + 1) * (y1 - y0 + 1)) {
      const at = (x, y) => [0, 1, 2].map((k) => px[(y * w + x) * 4 + k]);
      const corners = [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)];
      const ground = [0, 1, 2].map((k) => corners.reduce((a, c) => a + c[k], 0) / 4);
      let bx0 = w; let by0 = h; let bx1 = -1; let by1 = -1;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const c = at(x, y);
          if (Math.hypot(c[0] - ground[0], c[1] - ground[1], c[2] - ground[2]) < 48) continue;
          if (x < bx0) bx0 = x;
          if (x > bx1) bx1 = x;
          if (y < by0) by0 = y;
          if (y > by1) by1 = y;
        }
      }
      if (bx1 >= bx0 && (bx1 - bx0 + 1) * (by1 - by0 + 1) < 0.55 * (x1 - x0 + 1) * (y1 - y0 + 1)) {
        const pad = Math.round(Math.max(bx1 - bx0, by1 - by0) * 0.08);
        [x0, y0, x1, y1] = [Math.max(x0, bx0 - pad), Math.max(y0, by0 - pad), Math.min(x1, bx1 + pad), Math.min(y1, by1 + pad)];
      }
    }
  }
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  if (Math.max(cw, ch) / Math.min(cw, ch) > maxAspect) return null;
  const scale = Math.min(1, max / Math.max(cw, ch));
  const gw = Math.max(1, Math.round(cw * scale));
  const gh = Math.max(1, Math.round(ch * scale));

  // each cell: the colour under it, weighted by how opaque each pixel is
  const cells = [];
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const sx0 = x0 + Math.floor((gx * cw) / gw);
      const sx1 = Math.max(x0 + Math.floor(((gx + 1) * cw) / gw), sx0 + 1);
      const sy0 = y0 + Math.floor((gy * ch) / gh);
      const sy1 = Math.max(y0 + Math.floor(((gy + 1) * ch) / gh), sy0 + 1);
      let a = 0; let r = 0; let g = 0; let b = 0; let n = 0;
      for (let y = sy0; y < Math.min(sy1, h); y++) {
        for (let x = sx0; x < Math.min(sx1, w); x++) {
          const o = (y * w + x) * 4;
          const al = px[o + 3];
          n++; a += al; r += px[o] * al; g += px[o + 1] * al; b += px[o + 2] * al;
        }
      }
      cells.push(n && a / (n * 255) >= SOLID ? [r / a, g / a, b / a] : null);
    }
  }
  const solid = cells.filter(Boolean);
  if (solid.length < MIN_CELLS) return null;

  // the palette: colours bucketed coarsely, most used first, a bucket close
  // to one already taken folded into it
  const buckets = new Map();
  for (const c of solid) {
    const k = ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4);
    const e = buckets.get(k) || { n: 0, s: [0, 0, 0] };
    e.n++; e.s[0] += c[0]; e.s[1] += c[1]; e.s[2] += c[2];
    buckets.set(k, e);
  }
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const palette = [];
  for (const e of [...buckets.values()].sort((a, b) => b.n - a.n)) {
    const c = e.s.map((v) => v / e.n);
    const near = palette.find((p) => dist(p.c, c) < 30);
    if (near) { near.s = near.s.map((v, i) => v + e.s[i]); near.n += e.n; near.c = near.s.map((v) => v / near.n); continue; }
    if (palette.length < colours) palette.push({ c, s: [...e.s], n: e.n });
  }
  palette.sort((a, b) => b.n - a.n);
  // a plain square of one colour is a swatch, not a logo
  if (palette.length < 2 && solid.length === cells.length) return null;
  const nearest = (c) => {
    let best = 0;
    for (let i = 1; i < palette.length; i++) if (dist(palette[i].c, c) < dist(palette[best].c, c)) best = i;
    return best;
  };
  const rows = [];
  for (let gy = 0; gy < gh; gy++) {
    let row = '';
    for (let gx = 0; gx < gw; gx++) {
      const c = cells[gy * gw + gx];
      row += c ? INDEX[nearest(c)] : '.';
    }
    rows.push(row);
  }
  return { palette: palette.map((p) => toHex(p.c)), rows };
}

/** A logo file (png or .ico) as a logo block's pixels, or null. */
export function iconFrom(buf, opts = {}) {
  return iconPixels(decodeImage(buf, { lowDepth: true }), opts);
}

/**
 * The icons a page offers, in the order they are tried for its logo block
 * (`meta` from lib/site-meta.mjs, which lists them as `iconLinks`), with the
 * site's /favicon.ico last: most sites have one, named or not.
 */
export function iconCandidates(meta, url) {
  const links = Array.isArray(meta?.iconLinks) ? meta.iconLinks : [];
  const rank = (l) => (l.rel === 'apple-touch-icon' ? 0 : l.kind === 'png' ? 1 : 2);
  const out = [...links].sort((a, b) => rank(a) - rank(b) || (b.size || 0) - (a.size || 0))
    .map((l) => ({ url: l.url, from: l.rel === 'apple-touch-icon' ? 'apple-touch-icon' : l.kind === 'ico' ? 'favicon' : 'icon' }));
  try {
    const root = new URL('/favicon.ico', url).href;
    if (/^https?:/.test(root) && !out.some((c) => c.url === root)) out.push({ url: root, from: 'favicon' });
  } catch { /* no site, no favicon */ }
  return [...new Map(out.map((c) => [c.url, c])).values()];
}

/**
 * Find a site's logo for its block: the first of its icons that reads.
 * `fetchImage(url, opts)` fetches one (lib/fetch-asset.mjs, or a stand-in in
 * the checks). Returns { icon, from, url } or null. Never throws.
 */
export async function findIcon({ meta, url, fetchImage, tries = TRIES, timeoutMs = 4000 }) {
  if (hostIcon(url)) return null;
  for (const c of iconCandidates(meta, url).slice(0, tries)) {
    try {
      const buf = await fetchImage(c.url, { maxBytes: ICON_BYTES, label: 'icon', timeoutMs });
      // a page's icon is square: a wide one is a photo or a banner (a
      // storefront's cover picture served as its favicon)
      const icon = iconFrom(buf, { maxAspect: PAGE_ASPECT });
      if (icon) return { icon, from: c.from, url: c.url };
    } catch { /* an icon that will not load is passed over */ }
  }
  return null;
}

/** The page's theme-color, when the page is the listing's own. */
export const themeOf = (meta, url) => (meta?.themeColor && !hostIcon(url) ? meta.themeColor : null);

/** What a report says the block wears, in a few words. */
export function wornAs(block) {
  if (!block?.icon) return 'your letters';
  return { logo: 'your logo', 'apple-touch-icon': 'your page\u2019s app icon', icon: 'your page\u2019s icon', favicon: 'your favicon' }[block.from] || 'your logo';
}
