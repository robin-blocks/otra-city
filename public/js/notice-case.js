// The city's notice case in Central Plaza (Robin, 2026-12-19: "a display or
// some kind of ranking in the central plaza", "a physical proxy", "some kind
// of notice from the city"). A glazed iron case on two legs, as a town hall's
// case stands in a square, with the City of Otra's plate across the top and
// two sheets pinned to the cork behind the glass: the highest logo blocks on
// the shared lots, and the shops with the most of them there, the top three
// of each, each with its block's face. Both lists are the presence server's
// (server/blocks.mjs highest() and most()), and the sheets are drawn again
// whenever either changes.
//
// The case's body is built with the square's other furniture (js/roads.js,
// from `notice` in map.json, placed by city-map.mjs squareNotices); this is
// what is behind its glass: one canvas, on a quad on each face, both in one
// mesh, so the case costs one draw call where it is in view.
import * as THREE from 'three';
import { squareNotices, NOTICE } from '/js/city-map.mjs';
import { mergedQuads } from '/js/geom.js';
import { faceOf, paintFace } from '/js/logo-face.mjs';

const W = 1280;   // pixels: the glazing's 2.4 x 1.5 m at 533 a metre
const H = 800;
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const INK = '#1d1a16';
const SOFT = '#4a443b';
const FAINT = '#6d665a';

// The two sheets: what each lists, and how a row reads.
const SHEETS = [
  {
    key: 'highest',
    kicker: 'NOTICE · BY HEIGHT',
    title: 'Highest logo blocks',
    sub: 'Standing highest on the shared lots',
    rule: 'Each shop once, at its highest block. At the same height, the one put there first.',
    detail: (e) => `${+(e.m ?? (e.y + 1) / 2).toFixed(1)} m up · Shared Lot ${e.lot}`,
  },
  {
    key: 'most',
    kicker: 'NOTICE · BY NUMBER',
    title: 'Most logo blocks',
    sub: 'Standing on the shared lots, all lots together',
    rule: 'A block carried off or taken home is not counted. At the same count, the one that had that many first.',
    detail: (e) => `${e.count} block${e.count === 1 ? '' : 's'} · ${lotsText(e.lots)}`,
  },
];
const lotsText = (lots = []) => (lots.length < 2 ? `Shared Lot ${lots[0] ?? '?'}`
  : `Shared Lots ${lots.slice(0, -1).join(', ')} and ${lots[lots.length - 1]}`);

export function createNoticeCase(scene, { map, manifest, lots = null }) {
  const places = map ? squareNotices(map) : [];
  if (!places.length) return null;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  // the notice behind each face's glass, front and back
  const quads = [];
  for (const n of places) {
    for (const flip of [0, Math.PI]) {
      const yaw = n.yaw + flip;
      const off = NOTICE.d / 2 + 0.006;
      const m = new THREE.Matrix4().makeRotationY(yaw)
        .setPosition(n.x + Math.sin(yaw) * off, n.base + NOTICE.y, n.z + Math.cos(yaw) * off);
      quads.push({ matrix: m, w: NOTICE.w, h: NOTICE.h });
    }
  }
  const mesh = new THREE.Mesh(mergedQuads(quads), new THREE.MeshBasicMaterial({ map: texture }));
  mesh.name = 'notice_case';
  scene.add(mesh);

  const shops = new Map((manifest?.lots || []).filter((l) => l.type === 'shop' && l.slug).map((l) => [l.slug, l]));
  const faces = new Map();
  const faceFor = (e) => faces.get(e.slug) || faces.set(e.slug, faceOf(shops.get(e.slug) || { slug: e.slug, name: e.name })).get(e.slug);
  const lists = { highest: lots?.highest ?? null, most: lots?.most ?? null };
  let said = [];
  const draw = () => {
    said = paintNotice(ctx, lists, faceFor, (e) => e.name || shops.get(e.slug)?.name || e.slug);
    texture.needsUpdate = true;
  };
  draw();
  lots?.onHighest?.((list) => { lists.highest = list; draw(); });
  lots?.onMost?.((list) => { lists.most = list; draw(); });
  return {
    mesh,
    places,
    // what the notice says, line by line, as drawn
    get lines() { return said; },
  };
}

// --- drawing ----------------------------------------------------------------------
let cork = null;
function corkBoard() {
  if (cork) return cork;
  cork = document.createElement('canvas');
  cork.width = W;
  cork.height = H;
  const c = cork.getContext('2d');
  c.fillStyle = '#9a6d45';
  c.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) {
    const dark = rnd() < 0.55;
    c.fillStyle = dark ? `rgba(60, 34, 16, ${0.12 + rnd() * 0.25})` : `rgba(226, 180, 126, ${0.1 + rnd() * 0.2})`;
    const r = 0.8 + rnd() * 2.2;
    c.fillRect(rnd() * W, rnd() * H, r, r);
  }
  return cork;
}

function fitText(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}
function wrap(ctx, text, max) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > max && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function paintNotice(ctx, lists, faceFor, nameOf) {
  const said = [];
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.drawImage(corkBoard(), 0, 0);
  // the lamp strip above lights the top of the board
  const light = ctx.createLinearGradient(0, 0, 0, H);
  light.addColorStop(0, 'rgba(255, 228, 176, 0.30)');
  light.addColorStop(0.45, 'rgba(255, 228, 176, 0)');
  light.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, W, H);

  plate(ctx, said);
  SHEETS.forEach((spec, i) => sheet(ctx, 46 + i * 628, 178, i ? 0.006 : -0.008, spec, lists[spec.key], faceFor, nameOf, said));

  // the glass: the iron frame's shadow round its edge, and a sheen across it
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.lineWidth = 14;
  ctx.strokeRect(0, 0, W, H);
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  for (const [at, a] of [[0.16, 0], [0.22, 0.09], [0.27, 0], [0.62, 0], [0.66, 0.05], [0.7, 0]]) sheen.addColorStop(at, `rgba(255, 255, 255, ${a})`);
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  return said;
}

// The city's enamel plate across the top: its crest, its name, PUBLIC NOTICE.
function plate(ctx, said) {
  const x = 36; const y = 24; const w = W - 72; const h = 128;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = '#16392d';
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.strokeStyle = '#e9dfc2';
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 9, y + 9, w - 18, h - 18);
  // the crest: a gold shield with the city's O
  const cx = x + 64; const cy = y + 24;
  ctx.beginPath();
  ctx.moveTo(cx - 28, cy);
  ctx.lineTo(cx + 28, cy);
  ctx.lineTo(cx + 28, cy + 44);
  ctx.quadraticCurveTo(cx + 26, cy + 70, cx, cy + 82);
  ctx.quadraticCurveTo(cx - 26, cy + 70, cx - 28, cy + 44);
  ctx.closePath();
  ctx.fillStyle = '#c9a24a';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#7a5d1f';
  ctx.stroke();
  ctx.fillStyle = '#16392d';
  ctx.font = `700 42px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.fillText('O', cx, cy + 54);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f2ead2';
  ctx.font = `700 54px ${SERIF}`;
  ctx.fillText('CITY OF OTRA', x + 124, y + 74);
  ctx.font = `italic 22px ${SERIF}`;
  ctx.fillStyle = 'rgba(242, 234, 210, 0.85)';
  ctx.fillText('Logo blocks on the shared lots, as they stand. Kept up to date by the city.', x + 126, y + 108);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#d9b45a';
  ctx.font = `800 34px ${SANS}`;
  ctx.fillText(spaced('PUBLIC NOTICE'), x + w - 30, y + 74);
  ctx.textAlign = 'left';
  said.push('CITY OF OTRA — PUBLIC NOTICE');
}
const spaced = (s) => s.split('').join('\u200a');

// A sheet pinned to the cork: its title, then three rows (rank, face, name,
// what it stands at), or what to do while there are none.
function sheet(ctx, x, y, rot, spec, list, faceFor, nameOf, said) {
  const w = 560; const h = 594;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(rot);
  ctx.translate(-w / 2, -h / 2);
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetX = 5;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#f6f1e4';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const paper = ctx.createLinearGradient(0, 0, 0, h);
  paper.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
  paper.addColorStop(1, 'rgba(120, 100, 70, 0.10)');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = FAINT;
  ctx.font = `700 17px ${SANS}`;
  ctx.fillText(spaced(spec.kicker), 28, 46);
  ctx.fillStyle = INK;
  ctx.font = `700 42px ${SERIF}`;
  ctx.fillText(fitText(ctx, spec.title, w - 56), 28, 94);
  ctx.fillStyle = SOFT;
  ctx.font = `italic 21px ${SERIF}`;
  ctx.fillText(fitText(ctx, spec.sub, w - 56), 28, 126);
  ctx.fillStyle = INK;
  ctx.fillRect(28, 142, w - 56, 2.5);
  said.push(spec.title);

  const rows = Array.isArray(list) ? list.slice(0, 3) : null;
  if (rows && rows.length) {
    rows.forEach((e, i) => {
      const ry = 156 + i * 116;
      ctx.fillStyle = INK;
      ctx.font = `700 58px ${SERIF}`;
      ctx.fillText(String(i + 1), 30, ry + 80);
      paintFace(ctx, faceFor(e), 80, ry + 12, 92);
      const name = nameOf(e);
      const detail = spec.detail(e);
      ctx.fillStyle = INK;
      ctx.font = `700 29px ${SANS}`;
      ctx.fillText(fitText(ctx, name, w - 220), 192, ry + 50);
      ctx.fillStyle = SOFT;
      ctx.font = `23px ${SANS}`;
      ctx.fillText(fitText(ctx, detail, w - 220), 192, ry + 86);
      if (i < rows.length - 1) {
        ctx.fillStyle = '#d3cab8';
        for (let dx = 28; dx < w - 28; dx += 10) ctx.fillRect(dx, ry + 114, 5, 1.5);
      }
      said.push(`${i + 1}. ${name}: ${detail}`);
    });
  } else {
    const head = rows ? 'None stands on a shared lot yet.' : 'The city has not counted yet.';
    const more = rows
      ? 'Every shop\'s logo block is on the pavement outside it. Anyone can carry one to a shared lot and build it up.'
      : 'This notice fills in once the city has read its lots.';
    ctx.fillStyle = INK;
    ctx.font = `italic 28px ${SERIF}`;
    ctx.fillText(head, 28, 214);
    ctx.fillStyle = SOFT;
    ctx.font = `23px ${SANS}`;
    wrap(ctx, more, w - 56).forEach((l, i) => ctx.fillText(l, 28, 262 + i * 34));
    said.push(head);
  }

  ctx.fillStyle = INK;
  ctx.fillRect(28, 510, w - 56, 1.5);
  ctx.fillStyle = FAINT;
  ctx.font = `italic 18px ${SERIF}`;
  wrap(ctx, spec.rule, w - 56).slice(0, 2).forEach((l, i) => ctx.fillText(l, 28, 540 + i * 24));

  // two pins at the top
  for (const px of [58, w - 58]) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#c8312c';
    ctx.beginPath();
    ctx.arc(px, 18, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.beginPath();
    ctx.arc(px - 3, 15, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
