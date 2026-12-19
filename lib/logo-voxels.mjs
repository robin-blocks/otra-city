// A submitted logo, turned into a solid object you can walk around.
//
// The first shopfronts had a logo sculpture inside — PromptFrenzy's bolt is a
// 12x12 ASCII bitmap extruded into boxes (poc/blender/02_build_shop.py). This
// does the same thing to whatever logo a listing sends: decode it, knock it
// down to a coarse grid, and extrude the cells that survive.
//
// The cost is deliberately bounded at both ends. The grid is capped at
// GRID_MAX, so an intricate logo becomes a chunky one rather than an expensive
// one; and each row of live cells is merged into runs before it becomes
// geometry, which takes a typical mark from ~250 boxes to ~60. A logo costs
// single-digit milliseconds and a couple of thousand triangles against a
// 50,000 budget.
//
// PNG only, and that is a decision rather than a limitation: a logo worth
// extruding has an alpha channel, alpha means PNG, and PNG is the one format
// that decodes here without a dependency or a browser. Anything else still
// gets used — flat, on the sign — and the report says why it was not built in
// three dimensions, which is the cheapest possible way to teach an agent to
// send the better asset next time.
import { inflateSync } from 'node:zlib';

export const GRID_MAX = 22;      // cells across the logo's bounding box
const ALPHA_ON = 128;            // a pixel counts as ink at or above this alpha
const LUMA_ON = 0.62;            // ...or, for an opaque logo, this far from the
                                 // background corner colour
const MIN_CELLS = 6;             // fewer live cells than this is not a logo
const MAX_RUNS = 420;            // hard ceiling on emitted boxes

// ------------------------------------------------------------- png decode
// Enough of the format for real logos: 8- and 16-bit, greyscale, truecolour,
// palette and either with alpha. Adam7 interlacing is refused — it is vanishing
// rare outside of the 1990s and supporting it would double this function.
// `lowDepth` also reads 1-, 2- and 4-bit greyscale and palette images, which
// a 3D mark refuses (palette art, not logos) but a favicon often is: the
// logo block's face reads them (lib/logo-icon.mjs).

const BYTES_PER_PIXEL = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function unfilter(data, width, height, bpp, stride) {
  const out = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = data[pos++];
    const row = out.subarray(y * stride, (y + 1) * stride);
    const prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    data.copy(row, 0, pos, pos + stride);
    pos += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= bpp ? prev[i - bpp] : 0;
      switch (filter) {
        case 1: row[i] = (row[i] + a) & 255; break;
        case 2: row[i] = (row[i] + b) & 255; break;
        case 3: row[i] = (row[i] + ((a + b) >> 1)) & 255; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          row[i] = (row[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
          break;
        }
        default: break;   // 0: none
      }
    }
  }
  return out;
}

/** Decode a PNG buffer to { width, height, px } with px as RGBA bytes.
 *  Returns null for anything it cannot read — never throws. */
export function decodePNG(buf, { lowDepth = false } = {}) {
  try {
    if (!buf || buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return null;
    let pos = 8;
    let hdr = null;
    let palette = null;
    let trns = null;
    const idat = [];
    while (pos + 8 <= buf.length) {
      const len = buf.readUInt32BE(pos);
      const tag = buf.toString('ascii', pos + 4, pos + 8);
      const body = buf.subarray(pos + 8, pos + 8 + len);
      if (tag === 'IHDR') {
        hdr = {
          width: body.readUInt32BE(0),
          height: body.readUInt32BE(4),
          depth: body[8],
          colour: body[9],
          interlace: body[12],
        };
      } else if (tag === 'PLTE') palette = Buffer.from(body);
      else if (tag === 'tRNS') trns = Buffer.from(body);
      else if (tag === 'IDAT') idat.push(Buffer.from(body));
      else if (tag === 'IEND') break;
      pos += 12 + len;
    }
    if (!hdr || !idat.length || hdr.interlace) return null;
    const { width, height, depth, colour } = hdr;
    if (!width || !height || width * height > 8e6) return null;
    const low = depth < 8;
    if (low ? !(lowDepth && (colour === 0 || colour === 3) && [1, 2, 4].includes(depth))
      : depth !== 8 && depth !== 16) return null;   // sub-byte depths are palette art, not logos
    const channels = BYTES_PER_PIXEL[colour];
    if (!channels) return null;

    const sample = depth / 8;
    const bpp = Math.max(1, channels * sample);    // filters work in whole bytes
    const stride = Math.ceil((width * channels * depth) / 8);
    const raw = unfilter(inflateSync(Buffer.concat(idat)), width, height, bpp, stride);

    const px = Buffer.alloc(width * height * 4);
    const at = low
      ? (row, i) => {                                // one channel, packed from the high bit
        const bit = i * depth;
        return (raw[row * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
      }
      : (row, i) => raw[row * stride + i * sample];  // high byte of 16-bit
    const grey = low ? (v) => Math.round((v * 255) / ((1 << depth) - 1)) : (v) => v;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        const i = x * channels;
        let r; let g; let b; let a = 255;
        if (colour === 3) {
          const idx = at(y, i);
          if (!palette || idx * 3 + 2 >= palette.length) return null;
          [r, g, b] = [palette[idx * 3], palette[idx * 3 + 1], palette[idx * 3 + 2]];
          if (trns && idx < trns.length) a = trns[idx];
        } else if (colour === 0 || colour === 4) {
          r = g = b = grey(at(y, i));
          if (colour === 4) a = at(y, i + 1);
        } else {
          r = at(y, i);
          g = at(y, i + 1);
          b = at(y, i + 2);
          if (colour === 6) a = at(y, i + 3);
        }
        px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = a;
      }
    }
    return { width, height, px };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------- ico decode
// A favicon.ico: a little directory of images, each a PNG or a bitmap (the
// header of a .bmp without its file header, twice as tall as the image: the
// colours, then a one-bit mask where 1 is transparent). The biggest, deepest
// image is read, since everything downstream shrinks it anyway. 32-bit
// bitmaps carry their own alpha; 24-bit and palette ones (1, 4, 8 bits) use
// the mask. Compressed bitmaps are refused. Never throws: null instead.

export const isIco = (buf) => !!buf && buf.length >= 6 && buf.readUInt16LE(0) === 0 && buf.readUInt16LE(2) === 1;

function decodeIcoBitmap(d) {
  if (d.length >= 8 && d.readUInt32BE(0) === 0x89504e47) return decodePNG(d, { lowDepth: true });
  if (d.length < 40) return null;
  const head = d.readUInt32LE(0);
  const w = d.readInt32LE(4);
  const tall = d.readInt32LE(8);
  const h = Math.floor(Math.abs(tall) / 2);
  const bits = d.readUInt16LE(14);
  const comp = d.readUInt32LE(16);
  if (head < 40 || w <= 0 || h <= 0 || w > 512 || h > 512) return null;
  if (comp !== 0 && !(comp === 3 && bits === 32)) return null;
  let p = head + (comp === 3 && head === 40 ? 12 : 0);   // bitfield masks follow a short header
  let palette = null;
  if (bits <= 8) {
    if (![1, 4, 8].includes(bits)) return null;
    const n = d.readUInt32LE(32) || 1 << bits;
    palette = d.subarray(p, p + n * 4);
    p += n * 4;
  } else if (bits !== 24 && bits !== 32) return null;
  const stride = Math.ceil((w * bits) / 32) * 4;
  const maskStride = Math.ceil(w / 32) * 4;
  const maskAt = p + stride * h;
  if (maskAt > d.length) return null;
  const up = tall > 0;   // rows are stored bottom first unless the height is negative
  const px = Buffer.alloc(w * h * 4);
  let alpha = false;
  for (let y = 0; y < h; y++) {
    const row = p + (up ? h - 1 - y : y) * stride;
    for (let x = 0; x < w; x++) {
      let r; let g; let b; let a = 255;
      if (bits === 32) {
        const o = row + x * 4;
        [b, g, r, a] = [d[o], d[o + 1], d[o + 2], d[o + 3]];
        if (a) alpha = true;
      } else if (bits === 24) {
        const o = row + x * 3;
        [b, g, r] = [d[o], d[o + 1], d[o + 2]];
      } else {
        const bit = x * bits;
        const i = ((d[row + (bit >> 3)] >> (8 - bits - (bit & 7))) & ((1 << bits) - 1)) * 4;
        if (i + 2 >= palette.length) return null;
        [b, g, r] = [palette[i], palette[i + 1], palette[i + 2]];
      }
      const o = (y * w + x) * 4;
      px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = a;
    }
  }
  // the mask, unless 32-bit colours carried an alpha of their own
  if (!(bits === 32 && alpha) && maskAt + maskStride * h <= d.length) {
    for (let y = 0; y < h; y++) {
      const row = maskAt + (up ? h - 1 - y : y) * maskStride;
      for (let x = 0; x < w; x++) px[(y * w + x) * 4 + 3] = (d[row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255;
    }
  }
  return { width: w, height: h, px };
}

/** Decode a .ico buffer to { width, height, px } (RGBA bytes), from its
 *  biggest, deepest image; null for anything it cannot read. */
export function decodeICO(buf) {
  try {
    if (!isIco(buf)) return null;
    const n = buf.readUInt16LE(4);
    if (!n || n > 64 || buf.length < 6 + n * 16) return null;
    const entries = [];
    for (let i = 0; i < n; i++) {
      const o = 6 + i * 16;
      const size = buf.readUInt32LE(o + 8);
      const at = buf.readUInt32LE(o + 12);
      if (size && at + size <= buf.length) {
        entries.push({ side: (buf[o] || 256) * (buf[o + 1] || 256), bits: buf.readUInt16LE(o + 6), at, size });
      }
    }
    entries.sort((a, b) => b.side - a.side || b.bits - a.bits);
    for (const e of entries) {
      const img = decodeIcoBitmap(buf.subarray(e.at, e.at + e.size));
      if (img) return img;
    }
    return null;
  } catch {
    return null;
  }
}

/** A PNG or a .ico, the two formats a logo can come in. `lowDepth` as for
 *  decodePNG; a .ico's PNG images are always read with it. */
export function decodeImage(buf, opts = {}) {
  return isIco(buf) ? decodeICO(buf) : decodePNG(buf, opts);
}

// --------------------------------------------------------------- voxelise

const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Which pixels are "ink". A logo with transparency is read by its alpha; a
 *  logo on a solid background is read by distance from that background, taken
 *  from the corners so a dark mark on white and a white mark on dark both
 *  work. */
function inkMask(img) {
  const { width: w, height: h, px } = img;
  const alphaAt = (x, y) => px[(y * w + x) * 4 + 3];
  let transparent = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (alphaAt(x, y) < ALPHA_ON) transparent++;
  const sampled = Math.ceil(h / 2) * Math.ceil(w / 2);
  const hasAlpha = transparent > sampled * 0.04;

  const mask = new Uint8Array(w * h);
  if (hasAlpha) {
    for (let i = 0; i < w * h; i++) mask[i] = px[i * 4 + 3] >= ALPHA_ON ? 1 : 0;
    return mask;
  }
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]
    .map(([x, y]) => luma(px[(y * w + x) * 4], px[(y * w + x) * 4 + 1], px[(y * w + x) * 4 + 2]));
  const bg = corners.reduce((a, b) => a + b, 0) / corners.length;
  for (let i = 0; i < w * h; i++) {
    const l = luma(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    mask[i] = Math.abs(l - bg) >= (1 - LUMA_ON) ? 1 : 0;
  }
  return mask;
}

/**
 * Turn a logo image into merged unit cells on a grid.
 *
 * Returns null when there is nothing worth building — an image we cannot read,
 * a mark too sparse to be a logo, or one so busy that thresholding it fills the
 * whole square (a photo, or a screenshot sent by mistake).
 *
 * `runs` are [x, y, length] in grid cells with y counted downward from the top,
 * already merged along x. `cols`/`rows` give the grid the runs live on.
 */
export function voxeliseLogo(buf, { grid = GRID_MAX } = {}) {
  const img = decodeImage(buf);   // a favicon.ico builds a mark as well as a png
  if (!img) return null;
  const mask = inkMask(img);
  const { width: w, height: h } = img;

  // crop to the ink, so a logo with generous padding still fills its grid
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0 || y1 < y0) return null;
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;

  // the longer side gets `grid` cells; the shorter keeps the aspect ratio
  const cols = cw >= ch ? grid : Math.max(3, Math.round((cw / ch) * grid));
  const rows = ch > cw ? grid : Math.max(3, Math.round((ch / cw) * grid));

  // a cell is ink if enough of the source pixels under it are
  const cells = new Uint8Array(cols * rows);
  let live = 0;
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const sx0 = x0 + Math.floor((gx * cw) / cols);
      const sx1 = x0 + Math.max(Math.floor(((gx + 1) * cw) / cols), Math.floor((gx * cw) / cols) + 1);
      const sy0 = y0 + Math.floor((gy * ch) / rows);
      const sy1 = y0 + Math.max(Math.floor(((gy + 1) * ch) / rows), Math.floor((gy * ch) / rows) + 1);
      let on = 0; let total = 0;
      for (let y = sy0; y < Math.min(sy1, h); y++) {
        for (let x = sx0; x < Math.min(sx1, w); x++) { total++; on += mask[y * w + x]; }
      }
      if (total && on / total >= 0.45) { cells[gy * cols + gx] = 1; live++; }
    }
  }
  const area = cols * rows;
  if (live < MIN_CELLS || live > area * 0.93) return null;   // nothing, or a solid block

  // merge each row into runs — the whole reason this stays cheap
  const runs = [];
  for (let gy = 0; gy < rows && runs.length < MAX_RUNS; gy++) {
    let gx = 0;
    while (gx < cols) {
      if (!cells[gy * cols + gx]) { gx++; continue; }
      let len = 1;
      while (gx + len < cols && cells[gy * cols + gx + len]) len++;
      runs.push([gx, gy, len]);
      gx += len;
    }
  }
  if (runs.length > MAX_RUNS) return null;
  return { cols, rows, runs, cells: live, aspect: cols / rows };
}

/**
 * A voxelised logo as text, a row of `#` (ink) and `.` per grid row, top to
 * bottom: how a shop's mark is kept in its plot.json (`template.mark`), so
 * the page can paint the shop's logo block without the logo itself, which
 * lives in the glb only as geometry (docs/agent-presence/design.md, "Logo
 * blocks"). The same rows the template's category icons are written in.
 */
export function markRows({ cols, rows, runs } = {}) {
  if (!cols || !rows || !Array.isArray(runs)) return null;
  const grid = Array.from({ length: rows }, () => Array(cols).fill('.'));
  for (const [gx, gy, len] of runs) for (let i = 0; i < len; i++) if (grid[gy] && gx + i < cols) grid[gy][gx + i] = '#';
  return grid.map((r) => r.join(''));
}
