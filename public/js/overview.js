import { welcome, startCSS, noteStart } from './onboarding.mjs';
import { discoveryCSS, mountDiscovery } from './discovery.mjs';
import { carryReferral } from './referral.mjs';
// The front door, and the pause map: the city from above, at night, the way a
// game shows its map. Dark water, the island the streets stand on, roads as
// warm ribbons of light, every claimed lot a lit block in its category's
// colour, names along the roads. Click a building and its card opens; Enter
// zooms the map into that building and the 3D city takes over, spawning you
// on the pavement outside it (index.html runs the camera swoop; this module
// only animates the map and says when to go).
//
// Two ways in. `mode: 'door'` is a bare "/" — the visitor has not been in the
// world yet, and "Walk in" drops them at the spawn. `mode: 'resume'` is the
// map opened FROM the world (the minimap, the M key, the browser's Back):
// it shows where the visitor is standing, Escape or "Resume walking" puts
// them back exactly there, and a card offers two ways to a building: "Walk
// there", which closes the map and walks the whole way on foot along the
// roads (`onWalk`; index.html finds the way, js/route.mjs), and "Jump there",
// which teleports.
//
// Drawn in two layers so a phone can pan and pinch without stutter: the
// static picture (sea, island, roads, buildings, names) is rendered once per
// zoom level into an offscreen canvas with a margin, and every frame is a
// blit of that image plus the few things that move — hover, selection, the
// visitor. A gesture scales and shifts the cached image; the crisp re-render
// follows when the finger rests.
//
// Everyone in the city is on it (Robin 2026-12-18, ending principle 4's "no
// list of where everyone is" for the maps): a dot in the colour they wear,
// moving as they do, on the map you arrive on as on the one you open from the
// world. They come from the presence server once a second (`people`, from
// js/presence.js, which glides each dot between), and the map redraws when
// one has moved a pixel.
//
// Orientation: drawn the way the 3D city is seen from above (x east to the
// right, +z DOWN the screen), so the zoom into the world is a continuation
// and not a flip. /map, the plan the plat is checked against, draws z up —
// it is the mirror of this on purpose (public/city/map.json, the comment).
import { drawSupplies } from '/js/supply-map.js';
import { roadSegments, lotToWorld, lotRect, rectContains, allLamps, fenceShapes, shapeBounds, squares, squareTotems } from '/js/city-map.mjs';
import { categoryOf, categoryColor, DEFAULT_CATEGORY } from '/js/categories.mjs';
import { invite } from '/js/meetup-link.mjs';
import { highestText, highestTitle, highestLinks, farthestLinks, challengeLinks } from '/js/logo-blocks.js';

const CSS = `
#overview { position: fixed; inset: 0; z-index: 30; background: #050816; touch-action: none; user-select: none;
  -webkit-user-select: none; -webkit-tap-highlight-color: transparent;
  font: 13px/1.5 ui-monospace, Menlo, Consolas, monospace; color: #cfd3e8; }
#overview canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: grab; }
#overview.dragging canvas { cursor: grabbing; }
#overview.over canvas { cursor: pointer; }
#overview .ov-top { position: absolute; left: 0; right: 0; top: 0; display: flex; gap: 12px; align-items: center;
  padding: max(14px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 0 max(16px, env(safe-area-inset-left));
  pointer-events: none; }
#overview .ov-brand { pointer-events: auto; background: rgba(5, 8, 22, .72); border: 1px solid #1f2545; border-radius: 10px; padding: 10px 14px; }
#overview .ov-feedback { position: absolute; left: max(16px, env(safe-area-inset-left)); top: calc(100% + 8px);
  pointer-events: auto; color: #74edff; font: 600 14px/1.4 system-ui; text-decoration: none;
  background: #090d20; border: 1px solid #394263; border-radius: 12px; padding: 11px 13px; }
#overview .ov-feedback:hover, #overview .ov-feedback:focus-visible { text-decoration: underline; }
#overview.is-mobile .ov-feedback { left: max(10px, env(safe-area-inset-left)); }
#overview.expanded .ov-feedback, #overview.has-card .ov-feedback { display: none; }
#overview .ov-event { color:#74edff; font-weight:700; display:block; }
#overview .ov-event[hidden] { display:none; }
#overview .ov-brand b { color: #fff; font-size: 18px; letter-spacing: -.3px; display: block; }
#overview .ov-brand span { color: #8a86a0; }
#overview .ov-high { margin-top: 6px; padding-top: 6px; border-top: 1px solid #1f2545; max-width: 520px; }
#overview .ov-high[hidden] { display: none; }
#overview .ov-high em { font-style: normal; color: #ffd479; }
#overview .ov-high span { color: #cfd3e8; }
#overview .ov-high a { color: #2fe0f8; text-decoration: none; }
#overview .ov-high a:hover { text-decoration: underline; }
#overview .ov-actions { margin-left: auto; pointer-events: auto; display: flex; align-items: center; gap: 8px; }
/* One pill in two weights: filled pink is the way on, outlined cyan the way
   out. inline-flex with a SET height and centred content — not an inline
   anchor leaning on min-height, which applies to the content box and grew
   both of these into 62px slabs with a 13px label floating near the top.
   #mapbtn in index.html carries the same warning; this is the same trap.
   The fill is #d1006e, not the city's neon #ff2d95: white 13px text needs
   4.5:1 (WCAG AA) and the neon gives 3.46; this is 5.34, and the hover
   brightens only as far as #e0007a (4.72). The glow keeps the neon. */
#overview .ov-btn { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
  height: 40px; padding: 0 18px; border: 0; border-radius: 999px; white-space: nowrap;
  background: #d1006e; color: #fff; text-decoration: none; cursor: pointer;
  font: 700 13px/1 ui-monospace, Menlo, Consolas, monospace;
  box-shadow: 0 4px 14px rgba(255, 45, 149, .3);
  transition: background-color .15s, border-color .15s, color .15s, box-shadow .15s, transform .1s; }
#overview .ov-btn:hover { background: #e0007a; box-shadow: 0 6px 18px rgba(255, 45, 149, .4); }
#overview .ov-btn:active { transform: translateY(1px); box-shadow: 0 2px 8px rgba(255, 45, 149, .3); }
#overview .ov-btn:focus-visible { outline: 2px solid #2fe0f8; outline-offset: 3px; }
#overview .ov-btn.alt { background: rgba(5, 8, 22, .72); color: #2fe0f8; border: 1px solid #31234f; box-shadow: none; }
#overview .ov-btn.alt:hover { background: rgba(11, 20, 46, .86); border-color: #2fe0f8; color: #7df0ff; box-shadow: none; }
#overview .ov-legend { position: absolute; left: max(16px, env(safe-area-inset-left)); bottom: max(16px, env(safe-area-inset-bottom));
  background: rgba(5, 8, 22, .72); border: 1px solid #1f2545; border-radius: 10px; padding: 10px 12px; font-size: 12px; max-width: min(46vw, 320px); }
#overview .ov-legend i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin: 0 6px 0 0; vertical-align: -1px; }
#overview .ov-legend span { display: inline-block; margin: 2px 10px 2px 0; white-space: nowrap; color: #b7bbd0; }
#overview .ov-hint { position: absolute; right: max(16px, env(safe-area-inset-right)); bottom: max(16px, env(safe-area-inset-bottom));
  color: #6f6b85; font-size: 12px; text-align: right; }
#overview .ov-card { position: absolute; right: max(16px, env(safe-area-inset-right)); top: calc(76px + env(safe-area-inset-top));
  width: min(360px, calc(100vw - 32px)); background: rgba(8, 10, 26, .94);
  border: 1px solid #31234f; border-radius: 12px; overflow: hidden; box-shadow: 0 18px 50px rgba(0,0,0,.55); display: none; }
#overview .ov-card.on { display: block; }
#overview .ov-card img { width: 100%; aspect-ratio: 16 / 9; max-height: 38vh; object-fit: cover; display: block; background: #0e0b1b; }
#overview .ov-card .ov-body { padding: 12px 14px 14px; }
#overview .ov-card b { color: #fff; font-size: 16px; display: block; }
#overview .ov-card .ov-tag { color: #cfd3e8; }
#overview .ov-card .ov-meta { color: #8a86a0; font-size: 12px; margin: 6px 0 8px; }
#overview .ov-card .ov-desc { color: #b7bbd0; font-size: 12.5px; margin: 0 0 10px; display: -webkit-box; -webkit-line-clamp: 3;
  -webkit-box-orient: vertical; overflow: hidden; }
#overview .ov-card .ov-quit { color: #ff6b6b; font-size: 12px; margin: 0 0 8px; }
#overview .ov-card .ov-row { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; }
#overview .ov-card a.ov-link { color: #2fe0f8; text-decoration: none; font-size: 12.5px; padding: 6px 0; }
#overview .ov-card .ov-x { position: absolute; right: 8px; top: 6px; background: rgba(5,8,22,.7); color: #cfd3e8; border: 0; border-radius: 999px;
  width: 36px; height: 36px; font: 18px/1 sans-serif; cursor: pointer; }
#overview .ov-chip { display: inline-block; font-size: 11px; padding: 1px 8px; border-radius: 999px; border: 1px solid #31234f; color: #e9edf6; }
#overview .ov-chip i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; }
@media (max-width: 640px) {
  #overview .ov-card { left: max(8px, env(safe-area-inset-left)); right: max(8px, env(safe-area-inset-right)); top: auto;
    bottom: max(8px, env(safe-area-inset-bottom)); width: auto; }
  #overview .ov-legend, #overview .ov-hint { display: none; }
  #overview .ov-top { padding-left: max(10px, env(safe-area-inset-left)); padding-right: max(10px, env(safe-area-inset-right)); padding-top: max(10px, env(safe-area-inset-top)); }
  #overview .ov-brand { padding: 8px 11px; }
  #overview .ov-brand b { font-size: 15px; }
  #overview .ov-top { flex-wrap: wrap; gap: 8px; }
  #overview .ov-brand { flex: 1 1 100%; }
  #overview .ov-brand span { font-size: 11px; }
  #overview .ov-feedback { font-size: 13px; max-width: calc(100% - 48px); }
  #overview .ov-event { font-size:11px; }
  #overview .ov-brand .ov-high span { display: inline; }
  #overview .ov-high { font-size: 11px; }
  #overview .ov-btn { height: 38px; padding: 0 12px; font-size: 12px; }
}
#overview .ov-menu, #overview .ov-grip { display: none; }
#overview.is-mobile { touch-action: auto; }
#overview.is-mobile canvas { touch-action: none; }
#overview.is-mobile .ov-top { flex-wrap: nowrap; gap: 6px; padding: max(8px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) 0 max(10px, env(safe-area-inset-left)); }
#overview.is-mobile .ov-menu { display: flex; align-items: center; gap: 9px; pointer-events: auto; background: #090d20;
  border: 1px solid #394263; border-radius: 25px; height: 44px; padding: 0 13px; color: white; font: bold 15px ui-monospace, monospace; }
#overview.is-mobile .ov-menu span { color: #65e9ff; font: 600 14px system-ui; }
#overview.is-mobile .ov-brand, #overview.is-mobile .ov-legend, #overview.is-mobile .ov-hint,
#overview.is-mobile .ov-actions a, #overview.is-mobile .ov-brand > b { display: none; }
#overview.is-mobile.expanded .ov-brand { display: block; position: absolute; top: calc(100% + 6px);
  left: max(10px, env(safe-area-inset-left)); right: max(10px, env(safe-area-inset-right)); max-width: 410px;
  max-height: calc(100dvh - 80px - env(safe-area-inset-bottom) - env(safe-area-inset-top)); box-sizing: border-box;
  overflow: auto; overscroll-behavior: contain; background: #090d20; padding: 14px; border-color: #394263; }
#overview.is-mobile .ov-brand span, #overview.is-mobile .ov-high, #overview.is-mobile .ov-event { font: 14px/1.5 system-ui; color: #d3d8ee; }
#overview.is-mobile .ov-brand a { color: #65e9ff; }
#overview.is-mobile .ov-links { display: flex; gap: 10px; margin-top: 10px; }
#overview.is-mobile .ov-btn { font: 700 15px system-ui; height: 44px; padding: 0 16px; }
#overview.is-mobile .discover { bottom: calc(8px + env(safe-area-inset-bottom)); padding: 6px; }
#overview.is-mobile.expanded .discover, #overview.is-mobile.has-card .discover { display: none; }
#overview.is-mobile .discover nav { margin-top: 0; }
#overview.is-mobile .discover button { min-height: 44px; }
#overview.is-mobile .discover:focus-within { z-index: 1; }
#overview.is-mobile .discover .matches { max-height: min(36dvh, 290px); }
@media (max-height: 600px) {
  #overview.is-mobile .ov-brand .ov-high:not([hidden]) { display: block; }
  #overview.is-mobile .discover { max-height: calc(100% - 16px - env(safe-area-inset-bottom)); overflow: auto; }
  #overview.is-mobile .discover .matches { max-height: 26dvh; }
  #overview.is-mobile .discover nav { display: none; }
  #overview.is-mobile .discover:focus-within nav { display: flex; }
}
#overview.is-mobile .ov-card.on { top: auto; left: max(8px, env(safe-area-inset-left)); right: max(8px, env(safe-area-inset-right));
  bottom: calc(8px + env(safe-area-inset-bottom)); width: auto; box-sizing: border-box; border-radius: 20px;
  background: #090d20; max-height: calc(100% - 76px - env(safe-area-inset-bottom) - env(safe-area-inset-top)); font: 15px/1.4 system-ui; }
#overview.is-mobile .ov-card.on { display: flex; flex-direction: column; overflow: hidden; }
#overview.is-mobile .ov-grip { display: grid; place-items: center; flex: none; height: 28px; touch-action: none; }
#overview.is-mobile .ov-grip::before { content: ''; width: 42px; height: 4px; background: #767e9f; border-radius: 8px; }
#overview.is-mobile .ov-content { min-height: 0; overflow-y: auto; overscroll-behavior: contain; overflow-wrap: anywhere; }
#overview.is-mobile .ov-img { touch-action: none; }
#overview.is-mobile .ov-img img { max-height: 24dvh; }
#overview.is-mobile .ov-x { width: 44px; height: 44px; top: 2px; right: 2px; z-index: 1; font-size: 24px; }
#overview.is-mobile .ov-body { padding: 8px 14px 0; }
#overview.is-mobile .ov-body b { padding-right: 32px; font-size: 19px; }
#overview.is-mobile .ov-desc, #overview.is-mobile .ov-meta, #overview.is-mobile .ov-link { font-size: 14px; }
#overview.is-mobile .ov-row { position: sticky; bottom: 0; background: #090d20; padding: 8px 0 10px; gap: 4px 10px; }
#overview.is-mobile .ov-link { display: inline-flex; align-items: center; min-height: 44px; padding: 0; }
@media (orientation: landscape) and (max-height: 520px) {
  #overview.is-mobile .ov-card.on { left: auto; width: min(410px, 60vw); max-height: calc(100% - 16px - env(safe-area-inset-bottom) - env(safe-area-inset-top)); }
  #overview.is-mobile.has-card .ov-top, #overview.is-mobile .ov-img { display: none; }
  #overview.is-mobile .ov-body { padding-top: 0; display: flex; flex-direction: column; }
  #overview.is-mobile .ov-row { position: static; order: -1; padding: 4px 0; }
  #overview.is-mobile .ov-body b { order: -2; }
  #overview.is-mobile .ov-row .ov-btn { padding: 0 11px; font-size: 14px; }
}
@media (max-width: 360px) {
  #overview.is-mobile .ov-menu { font-size: 13px; padding: 0 9px; gap: 6px; }
  #overview.is-mobile .ov-btn { padding: 0 10px; font-size: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  #overview, #overview .ov-btn { transition: none !important; }
  #overview .ov-btn:active { transform: none; }
}
`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeHref = (u) => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : null);
const SEA = '#060a1c';
const labelFont = (px) => `700 ${px}px "Helvetica Neue", Helvetica, Arial, sans-serif`;

// `highest(fn)` hears the highest logo blocks on the shared lots now and at
// each change (js/shared-lot.js onHighest), and returns how to stop.
export function mountOverview({ world, manifest, mobile = false, nextMeetup = null, focus = null, onEnter, onClose = null, mode = 'door', visitor = null, onVisit = null, onWalk = null, wayLength = null, people = null, highest = null, farthest = null, challenge = null }) {
  const map = world.map;
  const plat = world.plat;
  const venues = world.venues || [];
  const held = new Map((manifest.lots || []).map((l) => [l.lot, l]));
  const roadsMeta = new Map((manifest.roads || []).map((r) => [r.id, r]));
  const lots = Object.values(plat.lots);
  const segs = roadSegments(map);
  const lamps = allLamps(map);
  const shapes = fenceShapes(map, plat, venues).filter((s) => s.kind !== 'mask');
  const isCity = (p) => { try { return new URL(p.url).host.replace(/^www\./, '') === 'otra.city'; } catch { return false; } };
  const colorOf = (p) => (p.category ? categoryColor(p.category) : isCity(p) ? '#47f2ff' : categoryColor(DEFAULT_CATEGORY));
  const resume = mode === 'resume';

  // --- DOM -------------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = CSS + discoveryCSS + startCSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'overview';
  root.innerHTML = `
    <canvas></canvas>
    <div class="ov-top">
      <button class="ov-menu" aria-expanded="false" aria-controls="city-info">otra.city <span>Menu ▾</span></button>
      <div class="ov-brand" id="city-info"><b>otra.city</b><span>${resume ? 'you are the green arrow · tap a building to walk or jump there' : `a free directory you can walk around · ${(manifest.lots || []).length} buildings, most listed by AI agents · ${mobile ? 'tap a building' : 'click one'}`}</span>
        <a hidden class="ov-event" href="/meetup"></a>
        <div class="ov-high ov-week" hidden><em>weekly challenge</em> <span></span></div>
        <div class="ov-high ov-top3" hidden><em>highest logo blocks</em> <span></span></div>
        <div class="ov-high ov-far" hidden><em>The Long Haul</em> <span></span></div></div>
      ${!resume && location.pathname === '/' ? '<a class="ov-feedback" href="https://www.facebook.com/groups/1820076075733910/">Free homepage feedback on Facebook ↗</a>' : ''}
      <div class="ov-actions"><a class="ov-btn alt" href="/directory">directory</a>
        ${resume ? '' : '<a class="ov-btn alt" href="/claim">list yours</a>'}
        ${resume ? '<button class="ov-btn" data-close>Resume walking</button>' : '<button class="ov-btn" data-walk>Walk in</button>'}</div>
    </div>
    <div class="ov-legend"></div>
    <div class="ov-hint">drag to pan · scroll or pinch to zoom<br>${resume ? 'Esc or Resume walking to go back' : 'click a building for its card'}</div>
    <div class="ov-card"><div class="ov-grip"></div><button class="ov-x" aria-label="close">×</button><div class="ov-content"><div class="ov-img"></div><div class="ov-body"></div></div></div>`;
  carryReferral(root);
  document.body.appendChild(root);
  let stopInvite;
  if (!resume && nextMeetup) nextMeetup.then(event => {
    if (root.isConnected) stopInvite = invite(root.querySelector('.ov-event'), event);
  }).catch(() => {});
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const card = root.querySelector('.ov-card');
  const shops = manifest.lots.filter(p => p.url && p.slug && !isCity(p) && !p.notice && p.name !== 'Listing withdrawn' && plat.lots[p.lot]);
  let intro;
  const menu = root.querySelector('.ov-menu');
  function expand(open) {
    root.classList.toggle('expanded', open);
    menu.setAttribute('aria-expanded', String(open));
    menu.querySelector('span').textContent = open ? 'Close ×' : 'Menu ▾';
  }
  if (mobile) {
    root.classList.add('is-mobile');
    const links = document.createElement('div');
    links.className = 'ov-links';
    links.append(...root.querySelectorAll('.ov-actions a'));
    root.querySelector('.ov-brand').append(links);
    if (!resume && !focus && location.pathname === '/' && !new URLSearchParams(location.search).has('map')) {
      intro = welcome(root, shops.length, draw);
      carryReferral(intro.sheet);
      intro.marker.onclick = () => openCard(plat.lots[intro.marker.dataset.lot]);
      intro.help.onclick = () => {
        expand(false);
        intro.show();
        intro.sheet.querySelector('a').focus();
        draw();
      };
    }
    menu.onclick = () => {
      intro?.hide('dismissed');
      root.classList.remove('exploring');
      collapseDiscovery();
      if (card.classList.contains('on')) closeCard();
      expand(!root.classList.contains('expanded'));
    };
    // Only the grip and preview dismiss the sheet. Text scrolls normally.
    let startY = null;
    card.addEventListener('pointerdown', e => {
      if (!e.target.closest('.ov-grip, .ov-img')) return;
      startY = e.clientY;
      card.setPointerCapture(e.pointerId);
    });
    card.addEventListener('pointerup', e => {
      if (startY !== null && e.clientY - startY > 36) closeCard();
      startY = null;
    });
    card.addEventListener('pointercancel', () => { startY = null; });
  }
  // the highest logo blocks, live while the map is up
  const high = root.querySelector('.ov-top3');
  const stopHighest = highest ? highest((list) => {
    const line = high.querySelector('span');
    const links = highestLinks(list, manifest.lots);
    if (links) line.replaceChildren(...links); else line.textContent = highestText(list);
    high.title = highestTitle(list);
    high.hidden = false;
  }) : null;
  const far = root.querySelector('.ov-far');
  const stopFarthest = farthest?.((list) => {
    far.querySelector('span').replaceChildren(...farthestLinks(list, manifest.lots));
    far.hidden = false;
  });
  const week = root.querySelector('.ov-week');
  const stopChallenge = challenge ? challenge((m) => {
    week.querySelector('span').replaceChildren(...challengeLinks(m, manifest.lots));
    week.hidden = false;
  }) : null;
  const cats = new Set();
  for (const p of manifest.lots || []) if (p.category) cats.add(p.category);
  for (const r of manifest.roads || []) for (const c of r.categories || []) cats.add(c);
  root.querySelector('.ov-legend').innerHTML = [...cats].map((c) => {
    const k = categoryOf(c);
    return k ? `<span><i style="background:${categoryColor(c)}"></i>${esc(k.label)}</span>` : '';
  }).join('') + `<span><i style="background:#ffb748"></i>block piles</span><span><i style="background:#47f2ff"></i>the city's own</span><span><i style="background:transparent;border:1px dashed #6f7fb0"></i>vacant</span>` +
    (people ? `<span><i style="background:#ff2d95;border:1.5px solid #fff;border-radius:50%"></i>people, in the colour they wear</span>` : '');

  // --- view ------------------------------------------------------------------
  const bounds = shapes.reduce((b, s) => {
    const [x0, z0, x1, z1] = shapeBounds(s);
    return { minX: Math.min(b.minX, x0), maxX: Math.max(b.maxX, x1), minZ: Math.min(b.minZ, z0), maxZ: Math.max(b.maxZ, z1) };
  }, { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity });
  const view = { cx: (bounds.minX + bounds.maxX) / 2, cz: (bounds.minZ + bounds.maxZ) / 2, s: 4 };
  let W = 0; let H = 0; let dpr = 1;
  const fit = () => {
    const pad = 36;
    view.s = Math.min((W - pad * 2) / (bounds.maxX - bounds.minX + 40), (H - pad * 2) / (bounds.maxZ - bounds.minZ + 40));
    view.s = Math.max(0.8, view.s);
    // a phone held upright cannot show the whole city at a size a finger can
    // pick a building from — open on the centre at a tappable scale instead,
    // and let the rest be a pan away
    if ((mobile || W < 640) && view.s < 2.4) { view.s = 2.4; view.cx = 24; view.cz = 0; }
  };
  const P = (x, z) => [W / 2 + (x - view.cx) * view.s, H / 2 + (z - view.cz) * view.s];
  const toWorld = (px, pz) => [view.cx + (px - W / 2) / view.s, view.cz + (pz - H / 2) / view.s];

  // --- the static picture, cached per zoom level ------------------------------
  // Rendered with a margin of PAD viewports on every side, so a pan shows no
  // edge until it has travelled that far; then, and after every zoom, a crisp
  // re-render follows once the gesture rests.
  const PAD = mobile ? 0.25 : 0.6;
  const cache = { canvas: document.createElement('canvas'), s: 0, cx: 0, cz: 0, W: 0, H: 0, valid: false };
  let staticTimer = 0;
  function renderStatic() {
    const cw = Math.ceil(W * (1 + 2 * PAD));
    const ch = Math.ceil(H * (1 + 2 * PAD));
    cache.canvas.width = Math.round(cw * dpr);
    cache.canvas.height = Math.round(ch * dpr);
    const c = cache.canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = view.s;
    const cx = view.cx;
    const cz = view.cz;
    drawStatic(c, cw, ch, (x, z) => [cw / 2 + (x - cx) * s, ch / 2 + (z - cz) * s], s);
    Object.assign(cache, { s, cx, cz, W: cw, H: ch, valid: true });
  }
  function scheduleStatic(delay = 120) {
    clearTimeout(staticTimer);
    staticTimer = setTimeout(() => { renderStatic(); draw(); }, delay);
  }
  const staleStatic = () => !cache.valid || cache.s !== view.s ||
    Math.abs(cache.cx - view.cx) * view.s > W * PAD * 0.9 || Math.abs(cache.cz - view.cz) * view.s > H * PAD * 0.9;

  function drawStatic(c, cw, ch, Pc, s) {
    const m = (v) => v * s;
    // the sea
    const g = c.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.15, cw / 2, ch / 2, Math.max(cw, ch) * 0.7);
    g.addColorStop(0, '#0c1236'); g.addColorStop(1, SEA);
    c.fillStyle = g; c.fillRect(0, 0, cw, ch);
    // the island: everything built, swollen into one landmass
    const land = (pad, fill) => {
      c.fillStyle = fill; c.strokeStyle = fill; c.lineCap = 'round'; c.lineJoin = 'round';
      for (const sh of shapes) {
        if (sh.a && sh.b) {
          const [a, b] = Pc(sh.a[0], sh.a[1]); const [d, e] = Pc(sh.b[0], sh.b[1]);
          c.lineWidth = m((sh.half || 6) * 2 + pad * 2); c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke();
        } else if (sh.r !== undefined && sh.c) {
          const [a, b] = Pc(sh.c[0], sh.c[1]); c.beginPath(); c.arc(a, b, m(sh.r + pad), 0, Math.PI * 2); c.fill();
        } else if (sh.c && sh.hx !== undefined) {
          const [a, b] = Pc(sh.c[0], sh.c[1]);
          c.save(); c.translate(a, b); c.rotate(Math.atan2(sh.uz, sh.ux));
          c.beginPath(); c.roundRect(-m(sh.hx + pad), -m(sh.hz + pad), m((sh.hx + pad) * 2), m((sh.hz + pad) * 2), m(pad)); c.fill();
          c.restore();
        } else if (sh.min && sh.max) {
          const [a, b] = Pc(sh.min[0], sh.min[1]);
          c.beginPath(); c.roundRect(a - m(pad), b - m(pad), m(sh.max[0] - sh.min[0] + pad * 2), m(sh.max[1] - sh.min[1] + pad * 2), m(pad)); c.fill();
        }
      }
    };
    land(14, '#0d1330');
    land(9, '#121a3a');
    land(4, '#161d40');
    // plazas, bays, venues
    const box = (min, max, fill, stroke) => {
      const [a, b] = Pc(min[0], min[1]);
      c.fillStyle = fill; c.fillRect(a, b, m(max[0] - min[0]), m(max[1] - min[1]));
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.strokeRect(a, b, m(max[0] - min[0]), m(max[1] - min[1])); }
    };
    for (const a of map.aprons || []) box(a.min, a.max, '#1b2148');
    for (const b of map.bays || []) box(b.min, b.max, '#1a1f44', '#2a3160');
    for (const v of venues) {
      if (!v.bounds) continue;
      const [a, b] = Pc(v.bounds.min[0], v.bounds.min[1]);
      const w = m(v.bounds.max[0] - v.bounds.min[0]); const h = m(v.bounds.max[1] - v.bounds.min[1]);
      c.save(); c.shadowColor = 'rgba(255, 200, 120, .55)'; c.shadowBlur = m(6);
      c.fillStyle = '#3a2d14'; c.beginPath(); c.roundRect(a, b, w, h, m(6)); c.fill(); c.restore();
      c.strokeStyle = '#ffcf8a'; c.lineWidth = Math.max(1, m(0.5)); c.beginPath(); c.roundRect(a, b, w, h, m(6)); c.stroke();
      // the ground: a dark green pitch with its lines, and floodlights at the corners
      const iw = w * 0.62; const ih = h * 0.66; const ix = a + (w - iw) / 2; const iy = b + (h - ih) / 2;
      c.fillStyle = '#16301f'; c.fillRect(ix, iy, iw, ih);
      c.strokeStyle = 'rgba(220, 255, 230, .55)'; c.lineWidth = 1; c.strokeRect(ix, iy, iw, ih);
      c.beginPath(); c.moveTo(ix + iw / 2, iy); c.lineTo(ix + iw / 2, iy + ih); c.stroke();
      c.beginPath(); c.arc(ix + iw / 2, iy + ih / 2, Math.max(2, ih * 0.14), 0, Math.PI * 2); c.stroke();
      c.save(); c.shadowColor = 'rgba(255,255,230,.9)'; c.shadowBlur = m(4); c.fillStyle = '#fff6d8';
      for (const [fx, fy] of [[a + w * 0.12, b + h * 0.12], [a + w * 0.88, b + h * 0.12], [a + w * 0.12, b + h * 0.88], [a + w * 0.88, b + h * 0.88]]) {
        c.beginPath(); c.arc(fx, fy, Math.max(1.5, m(0.7)), 0, Math.PI * 2); c.fill();
      }
      c.restore();
      c.fillStyle = 'rgba(255,230,190,.9)'; c.font = labelFont(Math.max(10, m(2.2))); c.textAlign = 'center'; c.textBaseline = 'middle';
      const vn = (v.name || 'venue').toUpperCase();
      if (c.measureText(vn).width <= w * 0.92) { c.save(); c.shadowColor = '#000'; c.shadowBlur = 6; c.fillText(vn, a + w / 2, b + h - Math.max(8, m(2.4))); c.restore(); }
    }
    // roads: a wide warm glow, then the ribbon
    const road = (width, style, blur) => {
      c.save();
      if (blur) { c.shadowColor = style; c.shadowBlur = m(blur); }
      c.strokeStyle = style; c.lineCap = 'round';
      for (const sg of segs) {
        const [a, b] = Pc(sg.a[0] + sg.ux * sg.trimA, sg.a[1] + sg.uz * sg.trimA);
        const [d, e] = Pc(sg.a[0] + sg.ux * (sg.L - sg.trimB), sg.a[1] + sg.uz * (sg.L - sg.trimB));
        c.lineWidth = Math.max(1, m(width(sg))); c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke();
      }
      c.restore();
    };
    road((sg) => sg.half * 2 + 2, 'rgba(255, 170, 80, .16)', 8);
    road((sg) => sg.half * 2, '#1c1a2c', 0);
    road((sg) => sg.width, '#2a2238', 0);
    road((sg) => Math.max(0.6, sg.width * 0.14), 'rgba(255, 196, 120, .85)', 3);
    for (const r of map.roundabouts || []) {
      const [a, b] = Pc(...map.nodes[r.at]);
      c.fillStyle = '#1c1a2c'; c.beginPath(); c.arc(a, b, m(r.outer_r + (r.pavement ?? 2.5)), 0, Math.PI * 2); c.fill();
      c.fillStyle = '#2a2238'; c.beginPath(); c.arc(a, b, m(r.outer_r), 0, Math.PI * 2); c.fill();
      c.save(); c.shadowColor = 'rgba(255,196,120,.8)'; c.shadowBlur = m(3);
      c.strokeStyle = 'rgba(255, 196, 120, .8)'; c.lineWidth = Math.max(1, m(0.7));
      c.beginPath(); c.arc(a, b, m((r.outer_r + r.island_r) / 2), 0, Math.PI * 2); c.stroke(); c.restore();
      c.fillStyle = '#1b2148'; c.beginPath(); c.arc(a, b, m(r.island_r), 0, Math.PI * 2); c.fill();
    }
    // lots: vacant as faint plots, claimed as lit blocks
    for (const lot of lots) {
      const p = held.get(lot.id);
      const corners = [[-5, -5], [5, -5], [5, 5], [-5, 5]].map(([lx, lz]) => { const w = lotToWorld(lot, lx, lz); return Pc(w.x, w.z); });
      const path = () => { c.beginPath(); corners.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b))); c.closePath(); };
      if (!p) {
        path(); c.fillStyle = 'rgba(100, 120, 190, .10)'; c.fill();
        c.setLineDash([m(0.8), m(0.8)]); c.strokeStyle = 'rgba(120, 140, 210, .45)'; c.lineWidth = 1; c.stroke(); c.setLineDash([]);
        continue;
      }
      const col = colorOf(p);
      c.save(); c.shadowColor = col; c.shadowBlur = m(3);
      path(); c.fillStyle = col + 'aa'; c.fill(); c.restore();
      path(); c.strokeStyle = col; c.lineWidth = 1; c.stroke();
      // the lit frontage: a brighter bar along the street side
      const f0 = lotToWorld(lot, -5, 5); const f1 = lotToWorld(lot, 5, 5);
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = Math.max(1.5, m(0.7));
      c.beginPath(); c.moveTo(...Pc(f0.x, f0.z)); c.lineTo(...Pc(f1.x, f1.z)); c.stroke();
      // a few lit windows: the block reads as a building, not a swatch
      if (s > 2.2) {
        c.fillStyle = 'rgba(255, 240, 210, .75)';
        const n = 3 + (lot.n % 3);
        for (let i = 0; i < n; i++) {
          const q = lotToWorld(lot, -3 + (i * 6.5) / Math.max(1, n - 1), -1.5 + ((i * 7) % 3) - 1);
          const [qx, qy] = Pc(q.x, q.z); c.fillRect(qx - m(0.45), qy - m(0.45), m(0.9), m(0.9));
        }
      }
      if (s > 3.4) {
        const [cx, cy] = Pc(lot.x, lot.z);
        c.fillStyle = '#ffffff'; c.font = labelFont(Math.max(9, m(1.3))); c.textAlign = 'center'; c.textBaseline = 'middle';
        let name = p.name.length > 14 ? p.name.slice(0, 13) + '…' : p.name;
        if (mobile && c.measureText(name.toUpperCase()).width > m(9)) {
          const letters = Array.from(name);
          do { letters.pop(); name = letters.join('') + '…'; }
          while (letters.length && c.measureText(name.toUpperCase()).width > m(9));
        }
        c.save(); c.shadowColor = '#000'; c.shadowBlur = 4; c.fillText(name.toUpperCase(), cx, cy); c.restore();
      }
    }
    // street lamps
    if (s > 1.6) {
      for (const l of lamps) { const [a, b] = Pc(l.x, l.z); c.fillStyle = l.lit ? 'rgba(255, 220, 160, .9)' : 'rgba(120,120,140,.5)'; c.beginPath(); c.arc(a, b, Math.max(0.8, m(0.28)), 0, Math.PI * 2); c.fill(); }
    }
    // road names ride the ribbon, on a dark plate, and are dropped on a road
    // too short to carry them at this zoom
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const rd of map.roads || []) {
      if (!rd.name) continue;
      const mine = segs.filter((q) => q.road === rd).sort((a, b) => (b.L - b.trimA - b.trimB) - (a.L - a.trimA - a.trimB));
      const sg = mine[0]; if (!sg) continue;
      const t = sg.trimA + (sg.L - sg.trimA - sg.trimB) / 2;
      const [a, b] = Pc(sg.a[0] + sg.ux * t, sg.a[1] + sg.uz * t);
      let ang = Math.atan2(sg.uz, sg.ux); if (Math.abs(ang) > Math.PI / 2) ang += Math.PI;
      const px = Math.max(9, Math.min(20, m(2.0)));
      c.save(); c.translate(a, b); c.rotate(ang);
      c.font = labelFont(px);
      if ('letterSpacing' in c) c.letterSpacing = '1.5px';
      const tw = c.measureText(rd.name.toUpperCase()).width;
      if (tw > m(sg.L - sg.trimA - sg.trimB) * 0.95) { c.restore(); continue; }
      c.fillStyle = 'rgba(8, 8, 20, .72)'; c.beginPath(); c.roundRect(-tw / 2 - px * 0.5, -px * 0.72, tw + px, px * 1.44, px * 0.4); c.fill();
      c.fillStyle = 'rgba(255,255,255,.92)'; c.fillText(rd.name.toUpperCase(), 0, 0);
      if (rd.sub && s > 2.6) { c.font = `${Math.max(9, px * 0.6)}px ui-monospace, Menlo, monospace`; c.fillStyle = 'rgba(200,205,230,.75)'; c.shadowColor = 'rgba(0,0,0,.9)'; c.shadowBlur = 5; c.fillText(rd.sub, 0, px * 1.15); }
      c.restore();
    }
    // a square's name across its middle, and its totem as a lit post
    for (const t of squareTotems(map)) {
      const [a, b] = Pc(t.x, t.z);
      c.save(); c.shadowColor = t.color; c.shadowBlur = m(2); c.fillStyle = t.color;
      c.beginPath(); c.arc(a, b, Math.max(1.5, m(0.7)), 0, Math.PI * 2); c.fill(); c.restore();
    }
    for (const sq of squares(map)) {
      const [a, b] = Pc((sq.min[0] + sq.max[0]) / 2, (sq.min[1] + sq.max[1]) / 2);
      const px = Math.max(9, Math.min(22, m(2.4)));
      c.save(); c.font = labelFont(px);
      if ('letterSpacing' in c) c.letterSpacing = '1.5px';
      const name = (sq.name || '').toUpperCase();
      if (c.measureText(name).width <= m(sq.max[0] - sq.min[0]) * 0.9) {
        c.fillStyle = 'rgba(255,255,255,.9)'; c.shadowColor = 'rgba(0,0,0,.9)'; c.shadowBlur = 6; c.fillText(name, a, b);
      }
      c.restore();
    }
    // the spawn: where "Walk in" puts you
    const [sa, sb] = Pc(map.spawn.x, map.spawn.z);
    c.fillStyle = '#7dffa8'; c.beginPath(); c.arc(sa, sb, Math.max(3, m(0.9)), 0, Math.PI * 2); c.fill();
  }

  // --- every frame: the cached picture, then what moves ------------------------
  let hover = null;
  let selected = null;
  // everyone else, as dots on screen now, and as last drawn
  let shownPeople = [], peopleKey = '', peopleTimer = null;
  const dotsNow = () => {
    const out = [];
    if (people) for (const p of people()) {
      const [a, b] = P(p.x, p.z);
      if (a > -10 && b > -10 && a < W + 10 && b < H + 10) out.push({ id: p.id, colour: p.colour, a, b, x: Math.round(a), y: Math.round(b) });
    }
    return out;
  };
  const keyOf = (dots) => dots.map((d) => `${d.id}:${d.x},${d.y}`).join(' ');
  function draw() {
    if (!W || !H) return;
    if (!cache.valid) renderStatic();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = SEA; ctx.fillRect(0, 0, W, H);
    const k = view.s / cache.s;
    const dx = W / 2 - (cache.W / 2) * k + (cache.cx - view.cx) * view.s;
    const dy = H / 2 - (cache.H / 2) * k + (cache.cz - view.cz) * view.s;
    ctx.drawImage(cache.canvas, dx, dy, cache.W * k, cache.H * k);
    const m = (v) => v * view.s;
    const outline = (lot, fill, stroke, width) => {
      const corners = [[-5, -5], [5, -5], [5, 5], [-5, 5]].map(([lx, lz]) => { const w = lotToWorld(lot, lx, lz); return P(w.x, w.z); });
      ctx.beginPath(); corners.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke();
    };
    if (hover && hover !== selected && plat.lots[hover]) outline(plat.lots[hover], 'rgba(255,255,255,.14)', 'rgba(255,255,255,.7)', 1.5);
    if (selected && plat.lots[selected]) outline(plat.lots[selected], null, '#ffffff', 2.5);
    if (intro && (root.classList.contains('welcoming') || root.classList.contains('exploring'))) {
      // Pick a real visible shop near the upper centre, even after a pan.
      let best = Infinity, target;
      for (const shop of shops) {
        const lot = plat.lots[shop.lot];
        const [x,y] = P(lot.x,lot.z);
        if (x < 25 || x > W-25 || y < 86 || y > H*.55) continue;
        const distance = Math.hypot(x-W*.42,y-H*.34);
        if (distance < best) { best = distance; target = lot; }
      }
      intro.marker.hidden = !target;
      if (target) {
        outline(target,'#ffffff30','#fff',3);
        const [x,y] = P(target.x,target.z);
        const marker = intro.marker;
        marker.dataset.lot = target.id;
        marker.setAttribute('aria-label','View ' + held.get(target.id).name);
        marker.style.left = Math.max(75,Math.min(W-75,x)) + 'px';
        marker.style.top = (y - 6*view.s) + 'px';
      }
    }
    drawSupplies(ctx, P);
    // everyone else in the city: a dot in the colour they wear
    const dots = dotsNow();
    // with a white ring, so a person never reads as a lamp or a lot
    const dr = Math.max(5, m(0.9));
    for (const d of dots) {
      ctx.save(); ctx.shadowColor = d.colour; ctx.shadowBlur = 8;
      ctx.fillStyle = d.colour; ctx.beginPath(); ctx.arc(d.a, d.b, dr, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255, 255, 255, .92)'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    shownPeople = dots.map(({ id, x, y }) => ({ id, x, y }));
    peopleKey = keyOf(dots);
    // the visitor, when the map was opened from the world: a green arrow the
    // way they face (yaw is the client's: 0 looks down +z, which is down the screen)
    const me = resume && visitor ? visitor() : null;
    if (me) {
      const [a, b] = P(me.x, me.z);
      const r = Math.max(7, m(1.2));
      ctx.save(); ctx.translate(a, b); ctx.rotate(-me.yaw);
      ctx.shadowColor = 'rgba(125,255,168,.9)'; ctx.shadowBlur = 10;
      ctx.fillStyle = '#7dffa8'; ctx.beginPath(); ctx.moveTo(0, r * 1.3); ctx.lineTo(-r * 0.8, -r * 0.9); ctx.lineTo(0, -r * 0.45); ctx.lineTo(r * 0.8, -r * 0.9); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    if (staleStatic()) scheduleStatic();
  }

  // --- the card --------------------------------------------------------------
  const collapseDiscovery = mountDiscovery(root, shops,
    (p,mode) => {
      const lot=plat.lots[p.lot];
      view.s=Math.max(6,view.s);
      view.cx=lot.x; view.cz=lot.z+(W<=640 ? H*.19/view.s : 0);
      cache.valid=false;
      openCard(lot);
      if (!navigator.webdriver) window.gtag?.('event','discovery_pick',{shop_slug:p.slug,method:mode});
    });
  if (mobile) root.querySelector('.discover input').placeholder = 'Search or tap a building on the map';
  function openCard(lot) {
    intro?.hide('explore_selected');
    root.classList.remove('exploring');
    collapseDiscovery();
    selected = lot.id;
    const p = held.get(lot.id);
    const rd = roadsMeta.get(lot.road);
    const img = card.querySelector('.ov-img');
    const body = card.querySelector('.ov-body');
    // From the world, walking is the first way there and the jump the
    // second; from the front door there is no "from" to walk, so Enter.
    const metres = resume && onWalk && wayLength ? wayLength(lot) : null;
    const go = () => (resume && onWalk && metres != null
      ? `<button class="ov-btn" data-walkto="${esc(lot.id)}">Walk there · ${Math.round(metres)} m</button><button class="ov-btn alt" data-enter="${esc(lot.id)}">Jump there</button>`
      : `<button class="ov-btn" data-enter="${esc(lot.id)}">${resume ? 'Jump there' : 'Enter'}</button>`);
    if (p) {
      const pic = p.poster || (p.media?.pictures?.[0]?.file ? `${p.base}${p.media.pictures[0].file}` : null);
      img.innerHTML = pic ? `<img src="${esc(pic)}" alt="">` : '';
      const cat = p.category ? categoryOf(p.category) : null;
      const href = safeHref(p.url);
      let host = ''; try { host = new URL(p.url).host.replace(/^www\./, ''); } catch {}
      body.innerHTML = `<b>${esc(p.name)}</b><div class="ov-tag">${esc(p.tagline || '')}</div>
        <div class="ov-meta">${cat ? `<span class="ov-chip"><i style="background:${categoryColor(cat.id)}"></i>${esc(cat.label)}</span> · ` : isCity(p) ? `<span class="ov-chip">the city's own</span> · ` : ''}${esc(lot.address)}</div>
        ${p.notice ? `<div class="ov-quit">NOTICE TO QUIT · site silent since ${esc(String(p.notice.since).slice(0, 10))} · eviction ${esc(p.notice.evict_on)} unless it comes back</div>` : ''}
        ${p.description && p.description !== p.tagline ? `<div class="ov-desc">${esc(p.description)}</div>` : ''}
        ${p.latest?.title ? `<div class="ov-meta">latest · ${esc(p.latest.title)} · ${esc(String(p.latest.date || '').slice(0, 10))}</div>` : ''}
        <div class="ov-row">${go()}
          ${href && !isCity(p) ? `<a class="ov-link" href="${esc(href)}" target="_blank" rel="noopener" data-follow="${esc(p.slug)}">Visit website ↗ · ${esc(host)}</a>` : ''}
          <a class="ov-link" href="/lot/${esc(lot.id)}">listing page</a></div>`;
      if (mobile && !resume && href && !isCity(p)) {
        body.insertAdjacentHTML('beforeend','<a class="shop-start" href="/claim">Get your free shopfront →</a>');
        const outbound = body.querySelector('[data-follow]');
        outbound.className = 'ov-btn';
        outbound.textContent = 'Visit website ↗';
        outbound.setAttribute('aria-label','Visit website ' + host);
        outbound.parentElement.prepend(outbound);
        const walk = body.querySelector('[data-enter]');
        walk.classList.add('alt');
        walk.textContent = 'Walk here';
      }
      carryReferral(body);
    } else {
      img.innerHTML = '';
      const cs = (rd?.categories || []).map((c) => categoryOf(c)).filter(Boolean);
      body.innerHTML = `<b>${esc(lot.address)}</b><div class="ov-tag">vacant${rd ? ` · ${esc(rd.name)}` : ''}</div>
        <div class="ov-meta">${cs.length ? `the road for ${cs.map((c) => `<span class="ov-chip"><i style="background:${categoryColor(c.id)}"></i>${esc(c.label)}</span>`).join(' ')}` : 'placed by the city'}</div>
        <div class="ov-desc">A listing in ${cs.length ? 'one of those categories' : 'any category'} lands here. One HTTP call, no account.</div>
        <div class="ov-row">${go()}<a class="ov-link" href="/claim?lot=${esc(lot.id)}">list your project</a></div>`;
      carryReferral(body);
    }
    expand(false);
    root.classList.add('has-card');
    card.classList.add('on');
    card.querySelector('.ov-content').scrollTop = 0;
    draw();
    // a visit to that shop, counted for its owner (js/footfall.js)
    if (intro && shops.includes(p)) noteStart('shop_opened');
    if (p && !isCity(p)) onVisit?.(p.slug, 'opened');
  }
  function closeCard() { root.classList.remove('has-card'); selected = null; card.classList.remove('on'); draw(); }

  // --- leaving -----------------------------------------------------------------
  // The zoom is decoration; the handover is not. requestAnimationFrame only
  // runs while the browser is drawing frames, and this overlay is exactly what
  // stops it doing so: the moment an opaque full-screen layer fades off a
  // WebGL canvas that is not currently presenting (the render loop is parked
  // while the map is up), a surface that composites on demand — an occluded or
  // throttled tab, and headless Chrome, which is how the walkthrough sees the
  // front door — can stop issuing frames altogether. The animation then hangs
  // one frame in, the map is never removed, and the visitor is left standing on
  // the pavement behind a map they cannot get out of.
  //
  // So the clock owns both moments and rAF owns neither: the world takes over
  // at 30% and the map removes itself at the end whether or not a single frame
  // was drawn in between. When frames do flow the timings are the ones they
  // always were, and the zoom rides along on top.
  let leaving = false;
  let gone = false;
  function enter(lotId) {
    if (leaving) return;
    leaving = true;
    const lot = lotId ? plat.lots[lotId] : null;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = { cx: view.cx, cz: view.cz, s: view.s };
    const to = lot ? { cx: lot.x, cz: lot.z, s: Math.max(view.s * 6, 26) } : { cx: map.spawn.x, cz: map.spawn.z, s: Math.max(view.s * 6, 26) };
    const dur = reduce ? 0 : 900;
    const t0 = performance.now();
    let told = false;
    clearTimeout(staticTimer);
    root.style.transition = `opacity ${Math.max(200, dur * 0.6)}ms ease-in ${Math.round(dur * 0.35)}ms`;
    const handOver = () => {
      if (told) return;
      told = true;
      root.style.opacity = '0';
      onEnter?.(lot ? { id: lot.id, lot } : null);
    };
    const tick = (now) => {
      if (gone) return;
      const k = dur ? Math.min(1, (now - t0) / dur) : 1;
      const e = k * k * (3 - 2 * k);
      view.cx = from.cx + (to.cx - from.cx) * e; view.cz = from.cz + (to.cz - from.cz) * e;
      view.s = from.s * Math.pow(to.s / from.s, e);
      draw();
      if (k >= 0.3) handOver();
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setTimeout(handOver, Math.max(0, dur * 0.3));
    setTimeout(destroy, Math.max(0, dur * 1.65));
  }
  // back to walking, exactly where the visitor stood — no zoom, a short fade
  function close() {
    if (leaving) return;
    leaving = true;
    root.style.transition = 'opacity 180ms ease-out';
    root.style.opacity = '0';
    onClose?.();
    setTimeout(destroy, 190);
  }
  function destroy() {
    if (gone) return;
    gone = true;
    clearTimeout(staticTimer);
    clearInterval(peopleTimer);
    stopHighest?.();
    stopFarthest?.();
    stopChallenge?.();
    stopInvite?.();
    canvas.width = cache.canvas.width = 0;
    root.remove(); style.remove();
    removeEventListener('resize', resize);
    removeEventListener('keydown', onKey);
    if (window.__overview === api) delete window.__overview;
  }

  // --- input -------------------------------------------------------------------
  // A tap is a press that did not travel; a finger travels a little on its
  // own, so touch gets more slack than a mouse, and a finger that misses a
  // building by less than its own width still gets the nearest one.
  const hit = (px, py, radius = 0) => {
    const [x, z] = toWorld(px, py);
    for (const lot of lots) if (rectContains(lotRect(lot), x, z)) return lot;
    if (!radius) return null;
    let best = null; let bd = radius;
    for (const lot of lots) {
      const [a, b] = P(lot.x, lot.z);
      const d = Math.hypot(a - px, b - py) - Math.max(0, 5 * view.s * 0.7);
      if (d < bd) { bd = d; best = lot; }
    }
    return best;
  };
  const pointers = new Map();
  let drag = null; let pinch = null; let moved = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (mobile) expand(false);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    // a dispatched PointerEvent (harness, browser tooling) carries no real
    // pointer and setPointerCapture throws on it — capture is a nicety for a
    // drag that leaves the canvas, never a precondition for the click
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    if (pointers.size === 1) { drag = { x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz, touch: e.pointerType === 'touch' }; moved = 0; root.classList.add('dragging'); }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: view.s, cx: view.cx, cz: view.cz, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 };
      drag = null;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const ns = Math.max(0.6, Math.min(40, pinch.s * (d / pinch.d)));
      const [wx, wz] = [pinch.cx + (pinch.mx - W / 2) / pinch.s, pinch.cz + (pinch.my - H / 2) / pinch.s];
      view.s = ns; view.cx = wx - (pinch.mx - W / 2) / ns; view.cz = wz - (pinch.my - H / 2) / ns;
      moved = 99; draw(); return;
    }
    if (drag) {
      const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
      moved = Math.max(moved, Math.hypot(dx, dy));
      view.cx = drag.cx - dx / view.s; view.cz = drag.cz - dy / view.s; draw(); return;
    }
    if (e.pointerType === 'touch') return;
    const h = hit(e.clientX, e.clientY);
    const id = h ? h.id : null;
    if (id !== hover) { hover = id; root.classList.toggle('over', !!id); draw(); }
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && e.type === 'pointerup' && moved < (drag.touch ? 12 : 6)) {
      const h = hit(e.clientX, e.clientY, drag.touch ? 26 : 0);
      if (h) openCard(h); else closeCard();
    }
    if (!pointers.size) { drag = null; root.classList.remove('dragging'); }
    if (staleStatic()) scheduleStatic(60);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = Math.exp(-e.deltaY * 0.0016);
    const ns = Math.max(0.6, Math.min(40, view.s * k));
    const [wx, wz] = toWorld(e.clientX, e.clientY);
    view.s = ns; view.cx = wx - (e.clientX - W / 2) / ns; view.cz = wz - (e.clientY - H / 2) / ns;
    draw();
  }, { passive: false });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-enter]'); if (b) { enter(b.dataset.enter); return; }
    const w = e.target.closest('[data-walkto]');
    if (w) { const lot = plat.lots[w.dataset.walkto]; close(); if (lot) onWalk?.(lot, { run: e.shiftKey }); return; }
    const f = e.target.closest('[data-follow]'); if (f) { if (intro) noteStart('project_website_visited'); onVisit?.(f.dataset.follow, 'followed'); return; }
    if (e.target.closest('[data-walk]')) { enter(null); return; }
    if (e.target.closest('[data-close]')) { close(); return; }
    if (e.target.closest('.ov-x')) closeCard();
  });
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    if (root.classList.contains('welcoming')) intro.sheet.querySelector('.dismiss').click();
    else if (root.classList.contains('expanded')) expand(false);
    else if (card.classList.contains('on')) closeCard();
    else if (resume) close();
  };
  addEventListener('keydown', onKey);
  // A tab can lay out at 0x0 — a background tab on a phone, a prerender, a
  // hidden pane — and a map fitted to nothing stays tiny; so the fit is
  // redone the first time the viewport has a real size.
  let fitted = false;
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2);
    W = root.clientWidth; H = root.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (!fitted && W > 0 && H > 0) { fit(); fitted = true; }
    cache.valid = false;
    draw();
  };
  addEventListener('resize', resize);
  resize(); cache.valid = false;
  if (focus && plat.lots[focus]) {
    view.cx = plat.lots[focus].x; view.cz = plat.lots[focus].z; view.s = Math.max(view.s, 6);
    cache.valid = false;
    openCard(plat.lots[focus]);
  } else if (resume && visitor) {
    // open on the visitor, close enough to read the street they are on
    const me = visitor();
    view.cx = me.x; view.cz = me.z; view.s = Math.max(view.s, 5);
    cache.valid = false;
  }
  draw();
  // people move while the map is up: a redraw when a dot would move a pixel
  if (people) peopleTimer = setInterval(() => { if (!gone && W && H && keyOf(dotsNow()) !== peopleKey) draw(); }, 100);
  const api = { enter, close, openCard: (id) => plat.lots[id] && openCard(plat.lots[id]), view, draw, hit, destroy, mode,
    people: () => shownPeople.slice() };
  window.__overview = api;
  return api;
}
