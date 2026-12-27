// Logo blocks (Robin, 2026-12-18): every shop has one block in its own
// colour with its logo on it, on the pavement outside, in front of its
// public building space. Anyone can pick it up and put it on a shared lot like
// any block; pointing at one shows the shop, with a link to its site and a
// walk to its door. The presence server keeps where they are
// (server/blocks.mjs); this draws them and says whose they are.
//
// A logo block's code is "@" and the shop's slug ("@sleepzly"). Every shop's
// face is one tile of one texture, painted here from the city's plot index:
// its logo or favicon in its own colours, else its 3D logo's shape, else its
// letters, on its own colour where it has one (js/logo-face.mjs decides, the
// same way the server's pages draw it). All the logo blocks in
// the city are then one instanced mesh, one draw call, each instance reading
// its own tile (`aTile`): the stadium's draw budget has no room for a call a
// shop.
import * as THREE from 'three';
import { faceOf, paintFace, FACE_GREY } from '/js/logo-face.mjs';
import { LOT_GRID } from '/js/lot-grid.mjs';

const TILE = 128;             // pixels a face
const COLS = 16;              // tiles a row of the texture
const SELF_LIT = 0.3;         // a little more than a plain block: a logo should read at night
const RIM = [0.13, 0.13, 0.15];
export const isLogo = (c) => typeof c === 'string' && c[0] === '@';
export const slugOf = (c) => (isLogo(c) ? c.slice(1) : null);

const hostOf = (url) => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };

// `lots` is the city's plot index (street.manifest.lots).
export function createLogoBlocks(lots = []) {
  const shops = new Map();
  for (const l of lots) {
    if (!l?.slug) continue;
    shops.set(l.slug, {
      slug: l.slug, name: l.name || l.slug, tagline: l.tagline || '', url: l.url || '', host: hostOf(l.url),
      address: l.address || '', face: faceOf(l), lot: l,
    });
  }
  // tile 0 is for a shop the city no longer lists: grey, a question mark
  const order = ['', ...shops.keys()];
  const tileIndex = new Map(order.map((s, i) => [s, i]));
  const rows = Math.ceil(order.length / COLS);
  const canvas = document.createElement('canvas');
  canvas.width = COLS * TILE;
  canvas.height = rows * TILE;
  const ctx = canvas.getContext('2d');
  order.forEach((slug, i) => paint(ctx, (i % COLS) * TILE, Math.floor(i / COLS) * TILE, shops.get(slug)));

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.flipY = false;   // tile (u, v) counts from the top left, as painted
  const tileSize = new THREE.Vector2(1 / COLS, 1 / rows);
  const tileOf = (slug) => {
    const i = tileIndex.get(slug) ?? 0;
    return [(i % COLS) / COLS, Math.floor(i / COLS) / rows];
  };

  // One material for every logo block: the tile its instance reads (aTile,
  // the tile's top-left corner), a faint glow in the face's own colours, and
  // the same light rim at its edges as every block (js/shared-lot.js).
  const material = new THREE.MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveIntensity: SELF_LIT, roughness: 0.8 });
  material.onBeforeCompile = (shader) => {
    const f = shader.fragmentShader, v = shader.vertexShader;
    if (!f.includes('#include <emissivemap_fragment>') || !v.includes('#include <uv_vertex>')) {
      console.warn('otra.city logo blocks: shader chunks moved; logo blocks show the whole texture');
      return;
    }
    shader.uniforms.uTileSize = { value: tileSize };
    shader.vertexShader = 'attribute vec2 aTile;\nuniform vec2 uTileSize;\nvarying vec2 vFaceUv;\n' + v.replace('#include <uv_vertex>',
      // a box's faces each run 0..1 with v up; the texture's tiles run down
      '#include <uv_vertex>\n\tvFaceUv = uv;\n\tvMapUv = aTile + vec2(uv.x, 1.0 - uv.y) * uTileSize;');
    shader.fragmentShader = 'varying vec2 vFaceUv;\n' + f.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= diffuseColor.rgb;' +
      `\n\tfloat rimAt = max(abs(vFaceUv.x - 0.5), abs(vFaceUv.y - 0.5)) * 2.0;` +
      `\n\ttotalEmissiveRadiance += vec3(${RIM.join(', ')}) * smoothstep(0.82, 0.95, rimAt);`);
  };
  material.customProgramCacheKey = () => 'otra-city-logo-block';

  // one block's geometry with every instance's tile: for a lot's blocks, or
  // the one in someone's hands
  function geometryFor(slugs, size = 0.5) {
    const g = new THREE.BoxGeometry(size, size, size);
    const tiles = new Float32Array(slugs.length * 2);
    slugs.forEach((s, i) => { const [u, v] = tileOf(s); tiles[i * 2] = u; tiles[i * 2 + 1] = v; });
    g.setAttribute('aTile', new THREE.InstancedBufferAttribute(tiles, 2));
    return g;
  }

  const swatches = new Map();
  // a shop's face as an image, for the line and the card
  function swatch(slug) {
    if (!swatches.has(slug)) {
      const c = document.createElement('canvas');
      c.width = c.height = 48;
      const i = tileIndex.get(slug) ?? 0;
      c.getContext('2d').drawImage(canvas, (i % COLS) * TILE, Math.floor(i / COLS) * TILE, TILE, TILE, 0, 0, 48, 48);
      swatches.set(slug, c.toDataURL());
    }
    return swatches.get(slug);
  }

  return {
    material,
    geometryFor,
    tileOf,
    swatch,
    info: (slug) => shops.get(slug) || null,
    // the face's ground: the swatch behind a carried block, a spot's tint
    hex: (c) => shops.get(slugOf(c) ?? c)?.face.bg || FACE_GREY,
    // "Sleepzly logo", for "a Sleepzly logo block"
    nameOf: (c) => `${shops.get(slugOf(c))?.name || 'a closed shop\'s'} logo`,
    get count() { return shops.size; },
  };
}

// One face, as js/logo-face.mjs draws it. Tile 0, a shop the city no longer
// lists: grey, a question mark.
const CLOSED = { kind: 'letters', bg: FACE_GREY, ink: '#fbfaf6', letters: '?' };
const paint = (ctx, x, y, shop) => paintFace(ctx, shop?.face || CLOSED, x, y, TILE);

// --- the highest ------------------------------------------------------------------
// The highest logo blocks on the shared lots, each shop once (Robin,
// 2026-12-18: "some sort of incentive to build and place your logo block as
// high as possible"), as the line the map and the "?" panel show:
// "1 Sleepzly 7.5 m · 2 AICost 4 m · 3 Naizi 0.5 m". Heights are the top
// of the block, from the lot's ground.
export function highestText(list) {
  if (!Array.isArray(list) || !list.length) return 'none yet: carry a shop\'s logo block from outside it and build it up on a shared lot';
  return list.map((h, i) => `${i + 1} ${h.name || h.slug} ${+(h.m ?? (h.y + 1) / 2).toFixed(1)} m`).join(' · ');
}
// Both podiums link each shop to its listing page.
export function farthestLinks(list, lots) {
  const links = rankedLinks(list, lots, h => h.m);
  return links ? ['Distance from home · ', ...links] : ['Place a logo on any grid to set a distance.'];
}
export function highestLinks(list, lots) {
  return rankedLinks(list, lots, h => h.m ?? (h.y + 1) / 2);
}
function rankedLinks(list, lots = [], metres) {
  if (!Array.isArray(list) || !list.length) return null;
  return list.flatMap((h, i) => {
    const lot = lots.find((l) => l.slug === h.slug)?.lot;
    const a = document.createElement('a');
    a.href = lot ? `/lot/${lot}` : `/s/${h.slug}`;
    a.textContent = h.name || h.slug;
    return [`${i ? ' · ' : ''}${i + 1} `, a, ` ${+metres(h).toFixed(1)} m`];
  });
}
// The weekly building challenge (lib/challenge.mjs, scored by the presence
// server) as elements: last week's winner, who leads, and when it ends, with
// the shops and the challenge's page linked. `m` is that server's `challenge`.
export function challengeLinks(m, lots = []) {
  const link = (h) => {
    const shop = lots.find((l) => l.slug === h?.slug);
    if (!shop) return null;
    const a = document.createElement('a');
    a.href = `/lot/${shop.lot}`;
    a.textContent = shop.name;
    return a;
  };
  const how = document.createElement('a');
  how.href = '/challenge';
  how.textContent = 'how to take part';
  const ends = new Date(m.ends).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const top = m.standings.find((h) => lots.some((l) => l.slug === h.slug));
  const lead = link(top);
  const won = link(m.winners?.find((w) => w.ends === m.starts)?.winner);
  return [...(won ? ['★ ', won, ' won last week · '] : []),
    ...(lead ? [lead, ` leads at ${+top.m.toFixed(1)} m`] : ['put up the highest logo block']),
    `, ends ${ends} 00:00 UTC · `, how];
}
export const highestTitle = (list) => (Array.isArray(list) ? list : [])
  .map((h, i) => `${i + 1}. ${h.name || h.slug}: layer ${h.y + 1} of ${LOT_GRID.h} on Shared Lot ${h.lot}`).join('\n');

// --- the card -------------------------------------------------------------------
// Pointing at a logo block shows whose it is: the shop's name and tagline,
// where it is, a link to its site (a followed link, counted in its footfall)
// and a walk to its door. The card waits for the pointer to come to it; it
// goes when the pointer has been on neither the block nor the card for a
// moment. On a touch screen, a tap on a logo block shows it for a while.
const CARD_CSS = `
#logocard { position: fixed; z-index: 30; box-sizing: border-box; width: 330px;
  --edge: calc(16px + env(safe-area-inset-right));
  --base: calc(64px + env(safe-area-inset-bottom));
  right: var(--edge); bottom: var(--base);
  max-width: calc(100vw - var(--edge) - 16px - env(safe-area-inset-left));
  max-height: calc(100dvh - var(--base) - 12px - env(safe-area-inset-top));
  overflow: auto; overflow-wrap: anywhere; overscroll-behavior: contain; padding: 14px; border-radius: 10px;
  background: rgba(10, 8, 23, .94); border: 1px solid #31234f; color: #e6e9f5; font: 13px/1.35 system-ui, -apple-system, sans-serif;
  box-shadow: 0 6px 24px rgba(0, 0, 0, .45); }
#logocard[hidden] { display: none; }
#logocard .head { display: flex; gap: 10px; align-items: center; }
#logocard img { width: 40px; height: 40px; border-radius: 6px; flex: none; image-rendering: pixelated; }
#logocard .name { font-weight: 700; font-size: 14px; }
#logocard .where { color: #bbb7d2; font-size: 12px; }
#logocard .tag { margin: 8px 0 0; color: #cfd3e8; }
#logocard .acts { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
#logocard a, #logocard button { font: 600 12px system-ui, -apple-system, sans-serif; padding: 6px 10px; border-radius: 7px; cursor: pointer;
  text-decoration: none; border: 1px solid #2fe0f8; }
#logocard a { flex: 1; text-align: center; background: #2fe0f8; color: #0a0817; }
#logocard button { background: transparent; color: #2fe0f8; }
#logocard button[hidden], #logocard .close { display: none; }
/* The centred chat box reaches the corner on smaller desktop windows. */
@media (max-width: 1380px) {
  #logocard { --base: calc(160px + env(safe-area-inset-bottom)); }
}
@media (max-width: 700px) {
  #logocard { --base: calc(264px + env(safe-area-inset-bottom)); }
}
/* Touch puts the minimap on the right. In portrait use the space below
   the HUD, leaving the chat input and both thumb controls free. */
@media (pointer: coarse) {
  #logocard {
    --edge: calc(12px + env(safe-area-inset-right));
    top: calc(96px + env(safe-area-inset-top)); bottom: auto;
    max-height: max(136px, calc(100dvh - 372px - env(safe-area-inset-top) - env(safe-area-inset-bottom)));
    padding: 10px 12px;
  }
  #logocard .close { display: block; margin-left: auto; flex: none; width: 44px; height: 44px;
    border: none; color: #cfd3e8; font-size: 22px; }
  #logocard .acts > * { display: grid; place-items: center; box-sizing: border-box; min-height: 44px; }
  #logocard .acts > [hidden] { display: none; }
}
/* A wider touch screen has a clear strip between stick and map, below chat. */
@media (pointer: coarse) and (min-width: 560px) {
  #logocard {
    --edge: calc(156px + env(safe-area-inset-right));
    top: auto; bottom: calc(12px + env(safe-area-inset-bottom));
    max-width: calc(100vw - var(--edge) - 160px - env(safe-area-inset-left));
    max-height: min(200px, 60dvh);
  }
}
`;

// `visit(slug)` counts a followed link (the anchor opens it); `walk(slug)`
// walks to the shop's door and is true if it set off.
export function createLogoCard({ logos, visit = () => {}, walk = () => false }) {
  const style = document.createElement('style');
  style.textContent = CARD_CSS;
  document.head.appendChild(style);
  const card = document.createElement('div');
  card.id = 'logocard';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.innerHTML = '<div class="head"><img alt=""><div><div class="name"></div><div class="where"></div></div><button class="close" type="button" aria-label="Close shop details">×</button></div>' +
    '<p class="tag"></p><div class="acts"><a target="_blank" rel="noopener"></a><button type="button">Walk to the shop</button></div>';
  document.body.appendChild(card);
  const img = card.querySelector('img');
  const nameEl = card.querySelector('.name');
  const whereEl = card.querySelector('.where');
  const tagEl = card.querySelector('.tag');
  const link = card.querySelector('a');
  const walkBtn = card.querySelector('.acts button');
  card.querySelector('.close').addEventListener('click', hide);
  let slug = null;
  let over = false;   // the pointer is on the card
  let timer = null;

  link.addEventListener('click', () => { if (slug) visit(slug); });
  walkBtn.addEventListener('click', () => { if (slug && walk(slug)) hide(); });
  card.addEventListener('pointerenter', () => { over = true; });
  card.addEventListener('pointerleave', () => { over = false; hideSoon(); });

  function show(s, { atShop = false, ms = 0 } = {}) {
    const info = logos.info(s);
    clearTimeout(timer);
    timer = null;
    if (!info) { hide(); return; }
    if (slug !== s || walkBtn.hidden !== atShop) {
      slug = s;
      img.src = logos.swatch(s);
      nameEl.textContent = info.name;
      card.scrollTop = 0;
      tagEl.textContent = info.tagline;
      tagEl.hidden = !info.tagline;
      link.href = info.url;
      link.textContent = `Visit ${info.host || 'their site'} ↗`;
      link.hidden = !info.url;
      whereEl.textContent = info.address ? `${info.address}${atShop ? ' · its logo block' : ''}` : '';
      walkBtn.hidden = atShop;
      card.hidden = false;
    }
    if (ms) timer = setTimeout(hide, ms);
  }
  // the pointer has left the block: the card goes in a moment, unless the
  // pointer is on its way to it
  function hideSoon(ms = 1800) {
    if (card.hidden || timer) return;
    timer = setTimeout(() => { timer = null; if (!over) hide(); }, ms);
  }
  function hide() {
    clearTimeout(timer);
    timer = null;
    card.hidden = true;
    slug = null;
  }
  return {
    show, hideSoon, hide,
    get slug() { return card.hidden ? null : slug; },
    get el() { return card; },
  };
}
