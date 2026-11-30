// Render one still image per plot — the thumbnail directories show before a
// visitor spends 4 MB and a WebGL context on the real thing.
//
// The poster is DERIVED FROM THE MERGED BUILD, never supplied by the
// submitter: an agent-chosen image served from otra.city under otra.city's
// brand, with no relationship to the geometry it claims to depict, is a
// moderation surface the city does not want and a way for a plot to advertise
// itself as something it is not. Rendering it ourselves makes the poster
// correct by construction and regenerates it whenever the builder rebuilds.
//
// It renders in the real client: scripts/render-posters.mjs serves public/ to
// a headless Chrome and drives /preview.html, so the poster gets the city's
// night lighting, tone mapping, bloom, light and emissive caps, and its media
// bindings — the same pixels a visitor would see standing on the far kerb.
//
// Output is content-addressed (public/posters/<slug>-<hash>.webp): a plot that
// hasn't changed is skipped, so posters don't churn on every unrelated PR, and
// a plot that has changed can never keep a stale image. Read the path from the
// manifest — never construct it.
//
// Usage: node scripts/render-posters.mjs [--force] [--only=slug,slug] [--quiet]
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, unlinkSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChrome } from '../lib/headless-chrome.mjs';
import { serve } from '../lib/static-server.mjs';
import { POSTER_HASH_VERSION, posterName, posterPattern, CARD_SIZE, cardName, cardPattern } from '../lib/poster-paths.mjs';

const MAX_BYTES = 120 << 10;                 // directories budget ~120 KB per poster
const QUALITY = [0.86, 0.8, 0.74, 0.68, 0.6];
const MAX_CARD_BYTES = 150 << 10;            // well under the ~300 KB some unfurlers stop at
const CARD_QUALITY = [0.84, 0.78, 0.72, 0.66, 0.6];
const FALLBACK = { width: 1280, height: 720 };
const SETTLE_MS = 20000;
const ATTEMPTS = 2;                          // a crashed renderer is a flaky machine, not a bad plot

const root = join(new URL('..', import.meta.url).pathname);
const plotsDir = join(root, 'public', 'plots');
const outDir = join(root, 'public', 'posters');

const args = process.argv.slice(2);
const force = args.includes('--force');
const quiet = args.includes('--quiet');
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const log = (...a) => { if (!quiet) console.log(...a); };

// ------------------------------------------------------------------ plot list
// Hash exactly what the picture depends on — geometry, media bytes, media and
// animation bindings — so editing a tagline doesn't reshoot the poster, and
// bumping the renderer (POSTER_HASH_VERSION) reshoots every one.
function sourceHash(dir, plot) {
  const h = createHash('sha256').update(POSTER_HASH_VERSION);
  h.update(readFileSync(join(dir, 'plot.glb')));
  h.update(JSON.stringify({ media: plot.media ?? null, anims: plot.anims ?? null }));
  // only a plot that has one: every other poster keeps the hash it has, so
  // adding playlists reshoots nothing
  if (plot.playlist !== undefined) h.update(JSON.stringify({ playlist: plot.playlist }));
  const media = join(dir, 'media');
  if (existsSync(media)) {
    for (const name of readdirSync(media).sort()) {
      h.update(name);
      h.update(readFileSync(join(media, name)));
    }
  }
  return h.digest('hex').slice(0, 12);
}

const plots = readdirSync(plotsDir)
  .filter((slug) => existsSync(join(plotsDir, slug, 'plot.json')) && existsSync(join(plotsDir, slug, 'plot.glb')))
  .filter((slug) => !only.length || only.includes(slug))
  .sort()
  .map((slug) => {
    const dir = join(plotsDir, slug);
    const plot = JSON.parse(readFileSync(join(dir, 'plot.json')));
    return { slug, dir, plot, file: posterName(slug, sourceHash(dir, plot)) };
  });

if (!plots.length) {
  console.log('posters: no plots to render');
  process.exit(0);
}
mkdirSync(outDir, { recursive: true });

// ------------------------------------------------------------- in-page render
// Runs inside /preview.html. Everything the poster needs is already there —
// the city pipeline, the media system, the shared poster framing — so this
// only has to load the plot, settle it, and encode.
function renderExpr(opts) {
  return `(async () => {
  const o = ${JSON.stringify(opts)};
  const p = window.__preview;
  p.controls.enableDamping = false;          // a poster must not drift while it settles
  await p.loadPlot(o.glb, o.manifest, o.base);
  p.setCam('poster');

  // Videos: a screen frozen on frame 0 is usually a fade-in. Seek every screen
  // to the same early moment so the poster shows content and shows it the same
  // way on every run.
  const videos = [];
  p.scene.traverse((n) => {
    for (const m of [].concat(n.material || [])) if (m.map && m.map.isVideoTexture) videos.push(m.map);
  });
  await Promise.all(videos.map((tex) => new Promise((done) => {
    const v = tex.image;
    const seek = () => {
      const t = Math.min(1.2, (v.duration || 0) * 0.35);
      if (!isFinite(t)) return done();
      v.addEventListener('seeked', () => { tex.needsUpdate = true; done(); }, { once: true });
      v.currentTime = t;
    };
    if (v.readyState >= 1) seek();
    else v.addEventListener('loadedmetadata', seek, { once: true });
    setTimeout(done, 8000);
  })));

  // Textures still in flight would render as untextured walls.
  const pending = () => {
    let n = 0;
    p.scene.traverse((x) => {
      for (const m of [].concat(x.material || [])) {
        if (m.map && !m.map.isVideoTexture && !m.map.isCanvasTexture && !m.map.image) n++;
      }
    });
    return n;
  };
  const deadline = performance.now() + o.settle;
  while (pending() && performance.now() < deadline) await new Promise((r) => setTimeout(r, 100));

  // Advance the animation clock a fixed amount: tickers and pulses look dead
  // at t=0, and a fixed advance keeps the frame reproducible.
  p.step(120, 1 / 60);
  for (const tex of videos) tex.needsUpdate = true;
  p.setCam('poster');                        // re-assert after controls.update()
  p.playlists.rewind();                      // a playlist poses its first clip's first frame
  p.step(0);

  // How much of this poster a visitor can actually see. Taken from the
  // full-resolution canvas before encoding, so it measures the picture rather
  // than the compression, and it is the same call /preview shows a builder.
  const read = p.readability();

  const canvas = p.renderer.domElement;
  const encode = (source, q) => {
    const url = source.toDataURL('image/webp', q);
    const b64 = url.slice(url.indexOf(',') + 1);
    return { b64, bytes: atob(b64).length, q, w: source.width, h: source.height };
  };
  let best = null;
  for (const q of o.quality) {
    best = encode(canvas, q);
    if (best.bytes <= o.maxBytes) return { ...best, read, downscaled: false, canvas: [canvas.width, canvas.height] };
  }
  // Still too heavy at the lowest quality: shrink rather than blur further.
  const small = document.createElement('canvas');
  small.width = o.fallback.width;
  small.height = o.fallback.height;
  small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
  for (const q of o.quality) {
    const shot = encode(small, q);
    if (shot.bytes <= o.maxBytes || q === o.quality[o.quality.length - 1]) {
      return { ...shot, read, downscaled: true, canvas: [canvas.width, canvas.height] };
    }
  }
})()`;
}

// ------------------------------------------------------------------- pipeline
const todo = plots.filter((p) => force || !existsSync(join(outDir, p.file)));
log(`posters: ${plots.length} plot(s), ${todo.length} to render` + (todo.length ? '' : ' (all current)'));

let failed = 0;
// Plots whose poster reads as an empty frame. Never a failure — see the note
// on READABILITY in public/js/poster-frame.js — but said out loud, because a
// builder cannot see their own plot and nothing else in the pipeline can tell
// them the shopfront is invisible.
//
// Only a poster RENDERED THIS RUN is warned about, because that is the one
// somebody just built and can still act on. Plots that were already dark and
// were not rebuilt are listed in the table and left alone: a warning that
// fires on every run for something nobody intends to change is a warning
// people stop reading, and it would drown the submission it exists to catch.
const dim = [];
const dimAlready = [];
const readings = [];
if (todo.length) {
  const { server, origin } = await serve(join(root, 'public'));
  const noise = [];
  let chrome = null;
  const browser = async () => {
    if (chrome) return chrome;
    chrome = await launchChrome({ width: 1536, height: 864 });
    chrome.onConsole((type, text) => { if (type === 'error' || type === 'warning') noise.push(`${type}: ${text}`); });
    return chrome;
  };
  const drop = async () => {
    const dying = chrome;
    chrome = null;
    if (dying) await dying.close().catch(() => {});
  };
  try {
    await browser();
  } catch (e) {
    server.close();
    console.error(`posters: ${e.message}`);
    process.exit(1);
  }

  for (const { slug, plot, file } of todo) {
    const t0 = Date.now();
    // Software WebGL under a big Draco'd plot occasionally takes the renderer
    // process with it. That is a flaky machine, not a bad plot, so a second
    // attempt gets a fresh browser before the plot is called broken.
    for (let attempt = 1; ; attempt++) {
      noise.length = 0;
      try {
        const page = await browser();
        await page.goto(`${origin}/preview.html`);
        const shot = await page.evaluate(renderExpr({
          glb: `/plots/${slug}/plot.glb`,
          base: `/plots/${slug}/`,
          manifest: { media: plot.media ?? null, anims: plot.anims ?? null, playlist: plot.playlist ?? null },
          quality: QUALITY,
          maxBytes: MAX_BYTES,
          fallback: FALLBACK,
          settle: SETTLE_MS,
        }), { timeoutMs: 120000 });
        if (!shot) throw new Error('renderer returned nothing');
        writeFileSync(join(outDir, file), Buffer.from(shot.b64, 'base64'));
        const r = shot.read;
        if (r) {
          readings.push({ slug, ...r });
          if (!r.reads) dim.push({ slug, ...r });
        }
        log(`  ${slug}: ${shot.w}x${shot.h} ${(shot.bytes / 1024).toFixed(0)} KiB q${shot.q}` +
          `${shot.downscaled ? ' (downscaled to fit)' : ''}` +
          `${r ? ` · ${r.centreLit.toFixed(1)}% lit${r.reads ? '' : ' ← reads as an empty frame'}` : ''}` +
          ` in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        break;
      } catch (e) {
        await drop();
        if (attempt < ATTEMPTS) {
          log(`  ${slug}: ${e.message} — retrying with a fresh browser`);
          continue;
        }
        failed += 1;
        console.error(`  ${slug}: FAILED — ${e.message}`);
        for (const line of noise.slice(0, 5)) console.error(`      ${line}`);
        break;
      }
    }
  }
  await drop();
  server.close();
}

// Prune: a poster whose plot changed, or whose plot is gone, and anything else
// wearing the poster naming. The manifest publishes what it finds in here, so
// this directory holds exactly what the pipeline rendered and nothing else.
if (!only.length) {
  const current = new Set(plots.map((p) => p.file));
  for (const name of readdirSync(outDir)) {
    if (current.has(name) || !posterPattern.test(name)) continue;
    unlinkSync(join(outDir, name));
    log(`  pruned ${name}`);
  }
}

// Posters this run did not reshoot are still part of the street, and a plot
// that was already dark would otherwise never be reported — the two on the
// street when this landed had current posters and would have stayed invisible.
// The browser decodes the published WebP for us, which node cannot do without
// a new dependency. Reading the compressed file rather than the canvas costs
// about half a point, well inside the margin the floor is set with.
async function readPublished(page, file) {
  return page.evaluate(`(async () => {
    const img = new Image();
    img.src = ${JSON.stringify(`/posters/${file}`)};
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return window.__preview.readability(c);
  })()`, { timeoutMs: 30000 });
}

const unread = plots.filter((p) => !readings.some((r) => r.slug === p.slug) && existsSync(join(outDir, p.file)));
if (unread.length) {
  const { server, origin } = await serve(join(root, 'public'));
  let chrome = null;
  try {
    chrome = await launchChrome({ width: 640, height: 360 });
    await chrome.goto(`${origin}/preview.html`);
    for (const { slug, file } of unread) {
      try {
        const r = await readPublished(chrome, file);
        readings.push({ slug, ...r });
        if (!r.reads) dimAlready.push({ slug, ...r });
      } catch (e) {
        log(`  ${slug}: could not read its published poster (${e.message})`);
      }
    }
  } catch (e) {
    log(`posters: could not measure the published set (${e.message})`);
  } finally {
    if (chrome) await chrome.close().catch(() => {});
    server.close();
  }
}

// ------------------------------------------------------------- share cards
// Every poster again as a 1200x630 JPEG beside it (lib/poster-paths.mjs): the
// picture a pasted otra.city/s/<slug> unfurls with. Made FROM the published
// poster rather than rendered a second time, so a card can only ever show what
// its poster shows, and a poster that is already current gets its card without
// being reshot. The browser decodes and encodes, because node can do neither
// without a new dependency; the bytes go in and come out as data, so this
// needs no page and no server.
//
// Like the poster, never what stops a plot landing: a card that cannot be
// made is a listing whose link previews with the WebP instead (api/pages.mjs),
// and the next run tries again.
function cardExpr(o) {
  return `(async () => {
  const o = ${JSON.stringify(o)};
  const img = new Image();
  img.src = 'data:image/webp;base64,' + o.b64;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = o.width;
  c.height = o.height;
  // cover: fill the card and trim the long axis equally at both ends — a 16:9
  // poster loses a sliver of sky and a sliver of road
  const s = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight);
  const w = img.naturalWidth * s, h = img.naturalHeight * s;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
  let best = null;
  for (const q of o.quality) {
    const url = c.toDataURL('image/jpeg', q);
    const b64 = url.slice(url.indexOf(',') + 1);
    best = { b64, bytes: atob(b64).length, q };
    if (best.bytes <= o.maxBytes) break;
  }
  return best;
})()`;
}
{
  // A card whose poster is gone — pruned above, or evicted — goes with it.
  for (const name of readdirSync(outDir)) {
    if (!cardPattern.test(name) || existsSync(join(outDir, name.replace(/\.jpg$/, '.webp')))) continue;
    unlinkSync(join(outDir, name));
    log(`  pruned ${name}`);
  }
  const uncarded = readdirSync(outDir).filter((n) => posterPattern.test(n) && !existsSync(join(outDir, cardName(n))));
  if (uncarded.length) {
    let chrome = null;
    let made = 0;
    try {
      chrome = await launchChrome({ width: 640, height: 360 });
      for (const file of uncarded) {
        try {
          const shot = await chrome.evaluate(cardExpr({
            b64: readFileSync(join(outDir, file)).toString('base64'),
            ...CARD_SIZE,
            quality: CARD_QUALITY,
            maxBytes: MAX_CARD_BYTES,
          }), { timeoutMs: 30000 });
          if (!shot) throw new Error('encoder returned nothing');
          writeFileSync(join(outDir, cardName(file)), Buffer.from(shot.b64, 'base64'));
          made += 1;
          log(`  ${cardName(file)}: ${CARD_SIZE.width}x${CARD_SIZE.height} ${(shot.bytes / 1024).toFixed(0)} KiB q${shot.q}`);
        } catch (e) {
          console.warn(`  ${file}: no share card (${e.message})`);
        }
      }
    } catch (e) {
      console.warn(`cards: ${e.message}`);
    } finally {
      if (chrome) await chrome.close().catch(() => {});
    }
    log(`cards: ${made} of ${uncarded.length} made`);
  }
}

// ------------------------------------------------------------- readability
// Warned about, never enforced: a plot that means to be dark is a legitimate
// plot. Written to the job summary too, because an amber line in a build log
// is a line nobody reads.
if (readings.length) {
  const sorted = [...readings].sort((a, b) => a.centreLit - b.centreLit);
  const floor = sorted[0].floor;
  log(`\nposters lit: ${sorted.map((r) => `${r.slug} ${r.centreLit.toFixed(1)}%`).join(' · ')}`);
  if (dim.length) {
    console.warn(`\n${dim.length} poster(s) rendered this run read as an empty frame (under ${floor}% of the centre lit):`);
    for (const r of dim) console.warn(`  ${r.slug}  ${r.centreLit.toFixed(1)}%`);
    console.warn('  Not a failure — a plot may mean to be dark. But from the street these show\n' +
      '  nothing a visitor can read, and a directory listing them shows a black rectangle.');
  }
  // Said once, quietly, without the warning: these are the street as it is.
  if (dimAlready.length) {
    log(`${dimAlready.length} plot(s) already on the street are under the ${floor}% floor ` +
      `(${dimAlready.map((r) => r.slug).join(', ')}) — not rebuilt this run, so not flagged.`);
  }
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const fresh = new Set(dim.map((r) => r.slug));
    const rows = sorted.map((r) => `| ${r.slug} | ${r.centreLit.toFixed(1)}% | ${
      r.reads ? 'reads' : fresh.has(r.slug) ? '**empty frame — built this run**' : 'empty frame (already on the street)'} |`).join('\n');
    appendFileSync(summary, `\n### Poster readability\n\nShare of each poster's centre carrying visible light. ` +
      `Under ${floor}% a plot reads as an empty frame from the street. Advisory, never a gate — and only a ` +
      `poster built in this run is flagged, since that is the one somebody can still act on.\n\n` +
      `| plot | centre lit | |\n|---|---|---|\n${rows}\n`);
  }
}

if (failed) {
  console.error(`\n${failed} poster(s) failed to render`);
  process.exit(1);
}
