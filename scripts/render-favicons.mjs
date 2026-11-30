// Render the site icons from public/favicon.svg — `npm run favicons`.
//
// Until these existed every icon url on otra.city answered 404, so search
// results showed a blank globe beside the name and browser tabs a blank page.
// public/favicon.svg is the one drawing; this writes the two files that cannot
// be an SVG:
//
//   public/favicon.ico           16, 32 and 48 px. Google Search wants a
//                                favicon that is a multiple of 48 px square;
//                                the smaller two are for browsers that still
//                                ask for /favicon.ico on their own.
//   public/apple-touch-icon.png  180 px, square and opaque. iOS rounds the
//                                corners itself and fills transparency with
//                                black, so the SVG's own transparent corners
//                                are filled with its night colour first.
//
// sharp comes with @gltf-transform/functions (through ndarray-pixels); it is
// what turns the SVG into pixels. Every page links the three files in its
// head, and `npm run og:check` fails a page that does not.
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const pub = new URL('../public/', import.meta.url);
const svg = readFileSync(new URL('favicon.svg', pub));
const NIGHT = '#0a0817';                     // the tile's own fill in favicon.svg

// density is in dpi against the SVG's 16-unit box at 72 dpi; 4x headroom, then
// a downscale, gives cleaner edges on the ring than rasterising at size
const raster = (px, opts = {}) => {
  let img = sharp(svg, { density: Math.ceil((72 * px * 4) / 16) }).resize(px, px);
  if (opts.background) img = img.flatten({ background: opts.background });
  return img.png().toBuffer();
};

// An ICO that holds PNGs: a 6-byte header, a 16-byte entry per image, then
// the PNG files back to back. Every browser since IE Vista reads PNG entries.
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0);                  // reserved
  head.writeUInt16LE(1, 2);                  // 1 = icon
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ px, png }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(px >= 256 ? 0 : px, e);  // width (0 means 256)
    head.writeUInt8(px >= 256 ? 0 : px, e + 1);
    head.writeUInt8(0, e + 2);               // no palette
    head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4);            // colour planes
    head.writeUInt16LE(32, e + 6);           // bits per pixel
    head.writeUInt32LE(png.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.png)]);
}

const sizes = [16, 32, 48];
const icoBytes = ico(await Promise.all(sizes.map(async (px) => ({ px, png: await raster(px) }))));
writeFileSync(new URL('favicon.ico', pub), icoBytes);
console.log(`wrote public/favicon.ico (${sizes.join(', ')} px, ${icoBytes.length} bytes)`);

const touch = await raster(180, { background: NIGHT });
writeFileSync(new URL('apple-touch-icon.png', pub), touch);
console.log(`wrote public/apple-touch-icon.png (180 px, ${touch.length} bytes)`);
