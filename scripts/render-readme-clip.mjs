// Render the README's clip: docs/media/otra-city.gif.
//
// The clip is the visit itself, filmed in the real client the way render-og
// films the front door: the night map, a building's card, Enter, the swoop
// down onto the pavement outside it, then a run along the boulevard. Nothing
// is staged outside the page — the script only does what a visitor's mouse
// and keyboard do, through window.__overview and window.__city.
//
// It runs in real time on the machine's own GPU (a software renderer cannot
// hold a frame rate worth filming), so unlike the posters this is a thing to
// run on a laptop, not in CI. Needs Google Chrome and ffmpeg.
//
//   npm run clip                       # writes docs/media/otra-city.gif
//   npm run clip -- --lot boulevard-4 --seconds 8 --fps 12 --width 800
//   npm run clip -- --keep /tmp/frames # keep the frames, to look at one
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { launchChrome } from '../lib/headless-chrome.mjs';
import { serve } from '../lib/static-server.mjs';

const root = join(new URL('..', import.meta.url).pathname);
const argv = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = argv.indexOf(`--${name}`);
  if (i >= 0 && argv[i + 1] != null) return argv[i + 1];
  const inline = argv.find((a) => a.startsWith(`--${name}=`));
  return inline ? inline.slice(name.length + 3) : fallback;
};
const out = arg('out', join(root, 'docs', 'media', 'otra-city.gif'));
const LOT = arg('lot', 'boulevard-4');          // the building the visitor picks
const WALK_S = Number(arg('seconds', '5.5'));     // how long the run down the road lasts
const FPS = Number(arg('fps', '10'));
const WIDTH = Number(arg('width', '720'));        // the gif
// The page is laid out wider than the gif and scaled down: at 800 CSS px the
// map's legend and the help panel are sized for a phone and cover the picture.
const CSS_W = Number(arg('css', '1024'));
// 2:1, not 16:9: the bottom of a street-level frame is wet road, and in a gif
// every row of moving reflections is paid for in bytes.
const CSS_H = Math.round(CSS_W / 2);
const COLORS = Number(arg('colors', '128'));
const keep = arg('keep');
const frames = keep || mkdtempSync(join(tmpdir(), 'otra-clip-'));
mkdirSync(frames, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { server, origin } = await serve(join(root, 'public'));
const chrome = await launchChrome({
  width: CSS_W, height: CSS_H, gpu: true,
  // Nothing off this machine: index.html loads Google Analytics, and a filmed
  // visit must not be counted as a visitor (the client check does the same).
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
});
const noise = [];
chrome.onConsole((type, text) => { if (type === 'error') noise.push(text); });

// Screenshots as fast as the browser hands them over, each stamped with when
// it was taken; ffmpeg lays them on an even clock afterwards. A fixed sleep
// between shots would bake this machine's hitches into the clip instead.
const shots = [];
let filming = false;
async function film() {
  filming = true;
  while (filming) {
    const t = performance.now();
    const file = join(frames, `f${String(shots.length).padStart(5, '0')}.jpg`);
    writeFileSync(file, await chrome.screenshot({ format: 'jpeg', quality: 92 }));
    shots.push({ file, t });
  }
}

try {
  // ?headless=1 pins the graphics preset to high and freezes the frame-rate
  // guard — a screenshot loop costs frames, and the guard would answer by
  // turning the bloom off mid-clip. An empty ?map= is the front door.
  await chrome.goto(`${origin}/?headless=1&map=&ws=ws://127.0.0.1:1`);
  await chrome.evaluate(`(async () => {
    const t0 = Date.now();
    while (!(window.__overview && window.__city && window.__city.ready) && Date.now() - t0 < 90000) await new Promise((r) => setTimeout(r, 150));
    if (!window.__city?.ready) throw new Error('the city never finished loading');
    if (!window.__city.lotById(${JSON.stringify(LOT)})) throw new Error('no lot ' + ${JSON.stringify(LOT)});
  })()`, { timeoutMs: 100000 });
  await sleep(1500);                    // posters on the map, shaders warm

  const filmed = film();
  await sleep(900);                                                         // the map
  await chrome.evaluate(`window.__overview.openCard(${JSON.stringify(LOT)})`);
  await sleep(1400);                                                        // its card
  await chrome.evaluate(`window.__overview.enter(${JSON.stringify(LOT)})`);
  await sleep(900 + 1700);                                                  // zoom, swoop
  await chrome.evaluate("document.getElementById('hud-close').click()");    // the × on the help panel
  await sleep(700);                                                         // look at it
  // A tracking shot: the stick is camera-relative, so a push to the side runs
  // the pavement past the doors with the shopfronts square to the camera.
  await chrome.evaluate(`window.__city.walk(${arg('stick', '1,0').split(',').map(Number).join(',')})`);
  await sleep(WALK_S * 1000);
  await chrome.evaluate('window.__city.walk(0, 0)');
  await sleep(400);
  filming = false;
  await filmed;
} finally {
  await chrome.close();
  server.close();
}

// The concat demuxer takes a duration per frame; the last frame is listed
// twice because a duration only applies to the file that follows it.
const list = join(frames, 'frames.txt');
const lines = shots.map((s, i) => `file '${s.file}'\nduration ${(((shots[i + 1]?.t ?? s.t + 80) - s.t) / 1000).toFixed(4)}`);
writeFileSync(list, `${lines.join('\n')}\nfile '${shots[shots.length - 1].file}'\n`);
mkdirSync(dirname(out), { recursive: true });
// One palette for the whole clip, built from the frames that differ: a night
// city is mostly near-black, and a per-frame palette makes the sky shimmer.
const filter = `fps=${FPS},scale=${WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=${COLORS}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', filter, '-loop', '0', out]);
if (!keep) rmSync(frames, { recursive: true, force: true });

const secs = (shots[shots.length - 1].t - shots[0].t) / 1000;
console.log(`${out}: ${(statSync(out).size / 1048576).toFixed(2)} MB, ${secs.toFixed(1)} s, filmed at ${(shots.length / secs).toFixed(1)} fps${keep ? `, frames in ${frames}` : ''}`);
if (noise.length) console.log(`console errors while filming:\n  ${[...new Set(noise)].slice(0, 6).join('\n  ')}`);
