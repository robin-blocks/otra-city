// What a shop's logo block shows on its faces: one answer for the city's
// page, which paints it into a texture (js/logo-blocks.js), and for the
// pages the server draws, which write it as an svg (api/pages.mjs). Pure: no
// three.js, no DOM.
//
// Best first (Robin, 2026-12-19: "use their colour scheme and logo wherever
// possible"):
//   icon     the shop's logo or favicon as pixels in its own colours
//            (`logo_block.icon`, lib/logo-icon.mjs). One that fills its square
//            (an app icon) fills the face; one with a clear ground sits on the
//            shop's own colour, or on light or dark when that colour would
//            swallow it.
//   mark     its 3D logo's shape (`template.mark`), in light or dark on its colour
//   letters  its initials, as its shopfront's flat mark has them
// The face's ground is the shop's own colour where it has one: the accent it
// sent, then its primary, then its page's theme-color (`logo_block.theme`);
// only then the colour the city gave it.
export const FACE_GREY = '#8c8994';
const LIGHT = '#f6f4ef';
const DARK = '#17151f';
const MIN_CONTRAST = 2.2;
const FILLED = 0.85;          // an icon this solid fills the face
export const BORDER = 'rgba(0, 0, 0, 0.28)';

export const isHex = (h) => typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h);
export function lum(hex) {
  const n = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export const contrast = (a, b) => {
  const x = lum(a); const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
// a shop's letters, as its shopfront's flat mark has them (lib/template-atlas.mjs)
export const lettersOf = (name) => (name || '?').split(/\s+/).filter(Boolean).map((s) => s[0]).join('').slice(0, 3).toUpperCase() || '?';
// a mark worth drawing: a shape, not a smear (a wide wordmark voxelised into
// a 22 x 10 grid can come out as one line of dots)
export const goodMark = (rows) => Array.isArray(rows) && rows.length >= 3 &&
  rows.filter((r) => typeof r === 'string' && r.includes('#')).length >= 3;
// pixels worth drawing, in the shape lib/logo-icon.mjs keeps them
export function goodIcon(icon) {
  const { palette, rows } = icon || {};
  if (!Array.isArray(palette) || !palette.length || palette.length > 36 || !palette.every(isHex)) return false;
  if (!Array.isArray(rows) || !rows.length || rows.length > 32) return false;
  const w = rows[0]?.length;
  if (!w || w > 32) return false;
  let solid = 0;
  for (const r of rows) {
    if (typeof r !== 'string' || r.length !== w) return false;
    for (const ch of r) {
      if (ch === '.') continue;
      const i = parseInt(ch, 36);
      if (!(i < palette.length)) return false;
      solid++;
    }
  }
  return solid >= 6;
}

// The shop's own colours, its own choice first. A template shop's `color` is
// its own when it sent it (`template.accent` "listing"); a hand-built shop
// chose everything about itself.
export function ownColours(lot) {
  const t = lot?.template;
  const own = [(!t || t.accent === 'listing') ? lot?.color : null, t?.primary, lot?.logo_block?.theme];
  return [...new Set(own.filter(isHex).map((h) => h.toLowerCase()))];
}

/** A plot (or a manifest lot) as what its logo block's faces show. */
export function faceOf(lot) {
  const own = ownColours(lot);
  const city = isHex(lot?.color) ? lot.color.toLowerCase() : FACE_GREY;
  const icon = goodIcon(lot?.logo_block?.icon) ? lot.logo_block.icon : null;
  if (icon) {
    const counts = new Map();
    let solid = 0; let all = 0;
    for (const r of icon.rows) {
      for (const ch of r) {
        all++;
        if (ch !== '.') { solid++; counts.set(ch, (counts.get(ch) || 0) + 1); }
      }
    }
    const main = icon.palette[parseInt([...counts].sort((a, b) => b[1] - a[1])[0][0], 36)];
    const fill = solid / all >= FILLED;
    const bg = fill ? main
      : [...own, city].find((c) => contrast(c, main) >= MIN_CONTRAST) || (lum(main) > 0.3 ? DARK : LIGHT);
    return { kind: 'icon', bg, fill, icon, main };
  }
  const bg = own[0] || city;
  const ink = lum(bg) > 0.42 ? DARK : LIGHT;
  if (goodMark(lot?.template?.mark)) return { kind: 'mark', bg, ink, mark: lot.template.mark };
  return { kind: 'letters', bg, ink, letters: lettersOf(lot?.name || lot?.slug) };
}

/**
 * The face drawn in a `size` square: its ground, then `cells`, rectangles of
 * one colour each (a row's run of a colour is one), or `letters` with the
 * font size to start from. A filled icon reaches nearly to the edge; anything
 * else keeps a margin of its ground round it, as a sign does.
 */
export function faceDrawing(face, size = 128) {
  const margin = face.kind === 'icon' && face.fill ? Math.round(size * 0.06) : Math.round(size * 0.11);
  const inner = size - margin * 2;
  const out = { size, bg: face.bg, border: BORDER, cells: [], letters: null };
  const grid = face.kind === 'icon' ? face.icon.rows : face.kind === 'mark' ? face.mark : null;
  if (!grid) {
    const n = face.letters.length;
    out.letters = { text: face.letters, colour: face.ink, size: Math.round(size * (n === 1 ? 0.66 : n === 2 ? 0.52 : 0.38)), inner };
    return out;
  }
  const rows = grid.length;
  const cols = Math.max(...grid.map((r) => r.length));
  const cell = inner / Math.max(rows, cols);
  const ox = (size - cols * cell) / 2;
  const oy = (size - rows * cell) / 2;
  const colourOf = (ch) => (face.kind === 'icon' ? (ch === '.' ? null : face.icon.palette[parseInt(ch, 36)]) : ch === '#' ? face.ink : null);
  grid.forEach((r, gy) => {
    let gx = 0;
    while (gx < r.length) {
      const c = colourOf(r[gx]);
      let len = 1;
      while (gx + len < r.length && r[gx + len] === r[gx]) len++;
      if (c) out.cells.push({ x: ox + gx * cell, y: oy + gy * cell, w: len * cell, h: cell, colour: c });
      gx += len;
    }
  });
  return out;
}

/**
 * The face painted on a canvas, `size` square at (x, y), with a thin darker
 * border so it reads as a block's face from across the street: the logo
 * blocks' texture (js/logo-blocks.js) and the notice case (js/notice-case.js).
 */
export function paintFace(ctx, face, x, y, size) {
  const d = faceDrawing(face, size);
  ctx.fillStyle = d.bg;
  ctx.fillRect(x, y, size, size);
  for (const c of d.cells) {
    ctx.fillStyle = c.colour;
    ctx.fillRect(Math.floor(x + c.x), Math.floor(y + c.y), Math.ceil(c.w), Math.ceil(c.h));
  }
  if (d.letters) {
    const { text, colour, inner } = d.letters;
    let px = d.letters.size;
    ctx.save();
    ctx.fillStyle = colour;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    do {
      ctx.font = `800 ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      px -= 4;
    } while (ctx.measureText(text).width > inner && px > 16);
    ctx.fillText(text, x + size / 2, y + size / 2 + size / 32);
    ctx.restore();
  }
  const line = Math.max(2, Math.round(size * 0.047));
  ctx.strokeStyle = d.border;
  ctx.lineWidth = line;
  ctx.strokeRect(x + line / 2, y + line / 2, size - line, size - line);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => +v.toFixed(2);
/** The face as an svg, for a page the server writes. */
export function faceSvg(face, { size = 64, title = '' } = {}) {
  const d = faceDrawing(face, 128);
  const body = d.letters
    ? `<text x="64" y="68" text-anchor="middle" dominant-baseline="middle" font-family="system-ui,-apple-system,'Segoe UI',sans-serif" font-weight="800" font-size="${d.letters.size}" fill="${d.letters.colour}">${esc(d.letters.text)}</text>`
    : d.cells.map((c) => `<rect x="${n2(c.x)}" y="${n2(c.y)}" width="${n2(c.w + 0.3)}" height="${n2(c.h + 0.3)}" fill="${c.colour}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="${size}" height="${size}" role="img"${title ? ` aria-label="${esc(title)}"` : ''} shape-rendering="crispEdges">` +
    `${title ? `<title>${esc(title)}</title>` : ''}<rect width="128" height="128" rx="6" fill="${d.bg}"/>${body}` +
    `<rect x="3" y="3" width="122" height="122" rx="4" fill="none" stroke="${d.border}" stroke-width="6"/></svg>`;
}
