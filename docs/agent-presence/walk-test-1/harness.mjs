// Can a Claude model walk otra.city with only a human's controls?
//
// The agent sees exactly what a visitor sees (a screenshot of the real client)
// and has exactly a visitor's controls: hold W/A/S/D (+Shift to run) for some
// milliseconds, and drag the mouse sideways to turn the camera. No coordinates,
// no map, no feedback beyond the next picture.
//
// The world is stepped deterministically (window.__city.step), so a key held
// for 1000 ms moves the avatar exactly as far as one second of real play,
// however fast this machine renders. Thinking time does not move the world —
// the city is static for a solo walk — so wall time = model time + overhead,
// and game time = the sum of how long keys were held.
//
// Needs Google Chrome and the Claude API: npm install --no-save @anthropic-ai/sdk,
// then sign in (ant auth login) or set ANTHROPIC_API_KEY. Run from the repo root:
//
//   node docs/agent-presence/walk-test-1/harness.mjs survey
//   node docs/agent-presence/walk-test-1/harness.mjs dry   --from=<slug>
//   node docs/agent-presence/walk-test-1/harness.mjs run   --from=<slug> --to=<slug> --effort=low|medium --turns=40 --label=x
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { serve } from '../../../lib/static-server.mjs';
import { launchChrome } from '../../../lib/headless-chrome.mjs';

const ROOT = join(import.meta.dirname, '../../../public');
const argv = process.argv.slice(2);
const mode = argv[0];
const arg = (k, d) => {
  const hit = argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const W = 1280, H = 720, SHOT_SCALE = 0.8; // the model sees 1024 x 576
const OUT = arg('out', join('qa-out', 'walk-test', arg('label', mode)));
mkdirSync(OUT, { recursive: true });

// ------------------------------------------------------------------ the city
const { server, origin } = await serve(ROOT);
const page = await launchChrome({
  width: W, height: H, gpu: true,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
});
const ev = (expr, ms = 60000) => page.evaluate(expr, { timeoutMs: ms });
const call = (fn, a) => ev(`(${String(fn)})(${JSON.stringify(a === undefined ? null : a)})`);

await page.goto(`${origin}/?ws=ws://127.0.0.1:1&headless=1`);
await ev(`(async () => {
  const t0 = Date.now();
  while (!document.getElementById('stats')?.dataset.load && Date.now() - t0 < 90000) await new Promise((r) => setTimeout(r, 150));
})()`, 120000);
await call(() => {
  const c = window.__city;
  c.pause(); // one clock only: ours
  c.controls.enableDamping = false;
  const el = c.renderer.domElement;
  el.setPointerCapture = () => {};
  el.releasePointerCapture = () => {};
});

const pos = () => call(() => {
  const p = window.__player;
  return { x: +p.pos.x.toFixed(2), z: +p.pos.z.toFixed(2), yaw: +p.yaw.toFixed(3) };
});
const settle = (frames = 30) => call((n) => { window.__city.step(n, 1 / 60); }, frames);
const teleport = async (slug) => {
  const ok = await call((s) => window.__city.teleport(s), slug);
  if (!ok) throw new Error(`no lot ${slug}`);
  await settle(90);
  return pos();
};
const shot = async (file) => {
  await settle(2);
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: W, height: H, scale: SHOT_SCALE } });
  if (file) writeFileSync(file, png);
  return png.toString('base64');
};

// A visitor's controls, nothing else.
const KEYCODE = { W: 'KeyW', A: 'KeyA', S: 'KeyS', D: 'KeyD', Shift: 'ShiftLeft' };
async function holdKeys(keys, ms) {
  const before = await pos();
  await call((a) => {
    const p = window.__player;
    for (const k of a.codes) p.keys.add(k);
    window.__city.step(Math.round(a.ms / (1000 / 60)), 1 / 60);
    p.keys.clear();
    window.__city.step(12, 1 / 60); // let the walk come to rest, as letting go does
  }, { codes: keys.map((k) => KEYCODE[k]), ms });
  const after = await pos();
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  const expected = ((keys.includes('Shift') ? 5.6 : 3.2) * ms) / 1000;
  const moving = keys.some((k) => k !== 'Shift');
  return { before, after, moved: +moved.toFixed(2), expected: +expected.toFixed(2), blocked: moving && moved < expected * 0.3 };
}
async function dragMouse(dx) {
  // exactly what OrbitControls does with a horizontal drag of dx pixels
  await call((d) => {
    const c = window.__city;
    c.controls.rotateLeft((2 * Math.PI * d * c.controls.rotateSpeed) / c.renderer.domElement.clientHeight);
    c.step(4, 1 / 60);
  }, dx);
}

// ------------------------------------------------------------------ modes
if (mode === 'survey') {
  const lots = await call(() => window.__city.lots.map((l) => ({ slug: l.slug, name: l.name, cat: l.category, road: l.road, addr: l.address })));
  const rows = [];
  for (const l of lots) {
    if (!l.slug) continue;
    const p = await teleport(l.slug);
    rows.push({ ...l, x: p.x, z: p.z });
  }
  writeFileSync(join(OUT, 'lots.json'), JSON.stringify(rows, null, 1));
  console.log(rows.length, 'lots ->', join(OUT, 'lots.json'));
} else if (mode === 'dry') {
  const from = arg('from');
  console.log('spawn', await teleport(from));
  await shot(join(OUT, '00-spawn.png'));
  console.log('W 1000ms', await holdKeys(['W'], 1000));
  await shot(join(OUT, '01-w.png'));
  await dragMouse(180);
  console.log('dragged 180px');
  await shot(join(OUT, '02-drag.png'));
  console.log('W 1000ms', await holdKeys(['W'], 1000));
  console.log('Shift+W 1000ms', await holdKeys(['W', 'Shift'], 1000));
  await shot(join(OUT, '03-after.png'));
} else if (mode === 'run') {
  await run();
}

await page.close();
server.close();

// ------------------------------------------------------------------ the agent
async function run() {
  const from = arg('from'), to = arg('to');
  const effort = arg('effort', 'medium');
  const maxTurns = Number(arg('turns', 40));
  const targetName = await call((s) => window.__city.lots.find((l) => l.slug === s)?.name, to);
  const goal = await teleport(to); // where a visitor stands outside that door
  const start = await teleport(from);
  const straight = Math.hypot(goal.x - start.x, goal.z - start.z);
  console.log(`from ${from} to ${to} ("${targetName}"), straight line ${straight.toFixed(1)} m`);

  const client = new Anthropic();
  const tools = [
    {
      name: 'hold_keys',
      description: 'Hold one or more keyboard keys down for a number of milliseconds, then let go. W walks forward (away from the camera), S back, A left, D right, relative to the way the camera faces; W+A, W+D etc. walk diagonally. Add Shift to run. Walking is about 3.2 m per second, running about 5.6.',
      strict: true,
      input_schema: {
        type: 'object',
        properties: {
          keys: { type: 'array', items: { type: 'string', enum: ['W', 'A', 'S', 'D', 'Shift'] } },
          ms: { type: 'integer', description: 'How long to hold them, 100 to 4000.' },
        },
        required: ['keys', 'ms'],
        additionalProperties: false,
      },
    },
    {
      name: 'drag_mouse',
      description: 'Drag the mouse sideways across the view to turn the camera around your character, as a visitor does. Positive pixels drag to the right, negative to the left. Dragging about 360 pixels turns the view half way round.',
      strict: true,
      input_schema: {
        type: 'object',
        properties: { pixels: { type: 'integer', description: '-720 to 720' } },
        required: ['pixels'],
        additionalProperties: false,
      },
    },
    {
      name: 'arrived',
      description: 'Say that you are standing on the pavement right outside the door of the shop you were sent to. This ends the walk.',
      strict: true,
      input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    },
  ];
  const system = `You are a visitor walking around otra.city, a 3D night city of lit shopfronts, in a web browser. You see the screen as an image after each thing you do, and you have only the controls a person has: the keyboard (W/A/S/D, Shift to run) and dragging the mouse to turn the camera. Nothing else tells you where you are. Your character is the small figure in the middle of the view. Shop names are lit on the shopfronts and on signboards by the road.`;
  const messages = [{
    role: 'user',
    content: [
      { type: 'text', text: `Walk to the shop called "${targetName}" and stop on the pavement right outside its door. When you are there, call arrived. Here is what you see now.` },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: await shot(join(OUT, '000-start.png')) } },
    ],
  }];

  const log = [];
  const t0 = Date.now();
  let modelMs = 0, gameMs = 0, blocked = 0, minDist = straight, arrivedAt = null, cost = 0;
  let turn = 0;
  const PRICE = { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 }; // $/M, Opus 5.5
  for (; turn < maxTurns; turn++) {
    const tm = Date.now();
    const res = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort },
      cache_control: { type: 'ephemeral' },
      system,
      tools,
      messages,
    });
    const thinkMs = Date.now() - tm;
    modelMs += thinkMs;
    const u = res.usage;
    cost += ((u.input_tokens || 0) * PRICE.in + (u.output_tokens || 0) * PRICE.out
      + (u.cache_read_input_tokens || 0) * PRICE.cacheRead + (u.cache_creation_input_tokens || 0) * PRICE.cacheWrite) / 1e6;
    const fellBack = (u.iterations ?? []).some((e) => e.type === 'fallback_message');
    messages.push({ role: 'assistant', content: res.content });
    if (res.stop_reason === 'refusal') { log.push({ turn, refusal: res.stop_details }); break; }
    const uses = res.content.filter((b) => b.type === 'tool_use');
    const said = res.content.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
    if (!uses.length) {
      log.push({ turn, thinkMs, said, note: 'no action' });
      messages.push({ role: 'user', content: [{ type: 'text', text: 'Carry on: use the controls, or call arrived if you are at the door.' }] });
      continue;
    }
    const results = [];
    const actions = [];
    let done = false;
    for (const u2 of uses) {
      let out = 'done';
      if (u2.name === 'hold_keys') {
        const ms = Math.max(100, Math.min(4000, u2.input.ms | 0));
        const r = await holdKeys(u2.input.keys, ms);
        gameMs += ms;
        if (r.blocked) blocked += 1;
        actions.push({ hold: u2.input.keys.join('+'), ms, moved: r.moved, blocked: r.blocked, at: r.after });
      } else if (u2.name === 'drag_mouse') {
        const px = Math.max(-720, Math.min(720, u2.input.pixels | 0));
        await dragMouse(px);
        gameMs += 300; // a drag takes a person about this long
        actions.push({ drag: px });
      } else if (u2.name === 'arrived') {
        done = true;
        actions.push({ arrived: true });
      }
      results.push({ tool_use_id: u2.id, out });
    }
    const p = await pos();
    const dist = Math.hypot(goal.x - p.x, goal.z - p.z);
    minDist = Math.min(minDist, dist);
    const frame = join(OUT, `${String(turn + 1).padStart(3, '0')}.png`);
    const img = await shot(frame);
    log.push({ turn, thinkMs, outTokens: u.output_tokens, fellBack, said: said.slice(0, 300), actions, dist: +dist.toFixed(2) });
    console.log(`t${turn + 1} ${(thinkMs / 1000).toFixed(1)}s ${JSON.stringify(actions)} dist ${dist.toFixed(1)} m${said ? ` "${said.slice(0, 120)}"` : ''}`);
    if (done) { arrivedAt = { turn: turn + 1, dist: +dist.toFixed(2) }; break; }
    // every tool gets its result; the picture rides on the last one
    messages.push({
      role: 'user',
      content: results.map((r, i) => ({
        type: 'tool_result',
        tool_use_id: r.tool_use_id,
        content: i === results.length - 1
          ? [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: img } }]
          : r.out,
      })),
    });
  }
  const p = await pos();
  const finalDist = Math.hypot(goal.x - p.x, goal.z - p.z);
  const summary = {
    from, to, targetName, effort,
    straightLineM: +straight.toFixed(1),
    humanWalkS: +(straight / 3.2).toFixed(1),
    turns: Math.min(turn + 1, maxTurns),
    arrived: arrivedAt,
    success: !!arrivedAt && arrivedAt.dist <= 3,
    finalDistM: +finalDist.toFixed(2),
    minDistM: +minDist.toFixed(2),
    wallS: +((Date.now() - t0) / 1000).toFixed(1),
    modelS: +(modelMs / 1000).toFixed(1),
    gameS: +(gameMs / 1000).toFixed(1),
    blockedMoves: blocked,
    costUSD: +cost.toFixed(2),
  };
  writeFileSync(join(OUT, 'log.json'), JSON.stringify({ summary, log }, null, 1));
  console.log(JSON.stringify(summary, null, 1));
}
