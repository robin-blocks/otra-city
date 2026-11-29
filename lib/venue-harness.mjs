// Drive public/venue.html headless: serve public/ through the site's one
// static host (lib/static-server.mjs), open the fixture for one venue, and
// expose the page's __venue API as awaitable helpers. venue-check, venue-shot
// and venue-bench all use it, so what they measure is exactly what a
// visitor's browser runs.
import { join } from 'node:path';
import { serve } from './static-server.mjs';
import { launchChrome } from './headless-chrome.mjs';

export const PUBLIC_DIR = join(new URL('..', import.meta.url).pathname, 'public');

export async function openFixture({ venue, tier = null, fast = true, street = true, bundle = null, cam = null,
  width = 1536, height = 864, gpu = false, timeoutMs = 60000, onEvaluate = null } = {}) {
  const { server, origin } = await serve(PUBLIC_DIR);
  const chrome = await launchChrome({ width, height, gpu });
  const problems = [];
  chrome.onConsole((type, text) => { if (type === 'error') problems.push(text); });
  const q = new URLSearchParams();
  if (venue) q.set('venue', venue);
  if (tier !== null) q.set('tier', String(tier));
  if (fast) q.set('fast', '1');
  if (!street) q.set('street', '0');
  if (bundle) q.set('bundle', bundle);
  if (cam) q.set('cam', cam);
  await chrome.goto(`${origin}/venue.html?${q}`);
  // module scripts with top-level await may still be running after `load`
  const deadline = Date.now() + timeoutMs;
  while (!(await chrome.evaluate('!!window.__venue && !!window.__venue.def'))) {
    if (Date.now() > deadline) throw new Error('fixture did not initialise (no window.__venue)');
    await new Promise((r) => setTimeout(r, 200));
  }
  // `opts` passes through so a caller can raise the evaluate budget for one
  // call — see `coplanar` below, and the SDK mount in venue-check, both of
  // which are slow for reasons that have nothing to do with the fixture.
  // Optional diagnostics only: preserve every expression, ordering and timeout.
  // The start event is emitted BEFORE dispatch, so even a stuck CDP call is named.
  let evaluation = 0;
  const ev = async (expr, opts) => {
    const id = ++evaluation, started = Date.now();
    const emit = (event) => { try { onEvaluate?.({ id, expression: expr.slice(0, 240), ...event }); } catch { /* diagnostics cannot change the gate */ } };
    emit({ phase: 'start', at: new Date(started).toISOString(), timeoutMs: opts?.timeoutMs ?? 60000 });
    try {
      const value = await chrome.evaluate(expr, opts);
      emit({ phase: 'end', elapsedMs: Date.now() - started });
      return value;
    } catch (error) {
      emit({ phase: 'error', elapsedMs: Date.now() - started, error: String(error?.message || error) });
      throw error;
    }
  };
  const api = {
    chrome, origin, server, problems,
    evaluate: ev,
    def: () => ev('JSON.stringify(window.__venue.def)').then(JSON.parse),
    setTier: (t) => ev(`window.__venue.setTier(${t === null ? 'null' : t})`),
    setCam: (name) => ev(`window.__venue.setCam(${JSON.stringify(name)})`),
    setPos: (x, z) => ev(`window.__venue.setPos(${x}, ${z})`),
    setLocal: (x, z) => ev(`window.__venue.setLocal(${x}, ${z})`),
    step: (frames = 30, dt = 1 / 60, opts) => ev(`JSON.stringify(window.__venue.step(${frames}, ${dt}))`, opts).then(JSON.parse),
    // WAIT FOR THE GPU WITHOUT HOLDING THE PAGE. `step` returns as soon as its
    // one frame's GL commands are queued, not when they have been drawn, and
    // software GL on a runner takes around ten seconds to rasterise a frame
    // with a match in it. The debt is collected by whichever evaluate next
    // makes a synchronous GL call (a link status after a mount, a getError):
    // that one call blocks the page's main thread until everything queued
    // before it has drained, and its own evaluate budget pays for frames it
    // never asked for. On 2026-11-11 that was 47 s of a 60 s budget on a GREEN
    // run, and twice it was over.
    //
    // So before a step that is known to compile, settle the queue here first:
    // a fence goes in behind everything already submitted and is POLLED, each
    // poll its own short evaluate, the main thread free in between. Nothing is
    // asserted and no GL state moves — no error flag is read (getError would
    // drain the queue too, and eat the flag a check may be about to read), no
    // framebuffer is touched. Resolves to the milliseconds it waited.
    async settle({ timeoutMs: budget = 300000, every = 250 } = {}) {
      const id = ++evaluation, started = Date.now();
      const emit = (event) => { try { onEvaluate?.({ id, expression: 'settle: wait for queued GL to drain (fence, polled)', ...event }); } catch { /* diagnostics cannot change the gate */ } };
      emit({ phase: 'start', at: new Date(started).toISOString(), timeoutMs: budget });
      try {
        const armed = await chrome.evaluate(`(() => { const gl = window.__venue.renderer.getContext();
          if (!gl.fenceSync) return false;
          window.__venueFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); return true; })()`);
        let polls = 0;
        for (; armed;) {
          polls += 1;
          const done = await chrome.evaluate(`(() => { const gl = window.__venue.renderer.getContext(); const f = window.__venueFence;
            if (!f) return true;
            const s = gl.getSyncParameter(f, gl.SYNC_STATUS);
            if (s !== gl.SIGNALED && !gl.isContextLost()) return false;
            gl.deleteSync(f); window.__venueFence = null; return true; })()`);
          if (done) break;
          if (Date.now() - started > budget) throw new Error(`queued GL did not drain within ${budget} ms`);
          await new Promise((r) => setTimeout(r, every));
        }
        const elapsedMs = Date.now() - started;
        emit({ phase: 'end', elapsedMs, polls, fence: armed });
        return elapsedMs;
      } catch (error) {
        emit({ phase: 'error', elapsedMs: Date.now() - started, error: String(error?.message || error) });
        throw error;
      }
    },
    stats: () => ev('JSON.stringify(window.__venue.stats())').then(JSON.parse),
    state: () => ev('JSON.stringify(window.__venue.state())').then(JSON.parse),
    // its own timeout: thousands of rays per camera is CPU work that has
    // nothing to do with how fast the runner's renderer is, and it must not
    // be the call that trips the fixture's default evaluate budget
    coplanar: (opts = {}) => chrome.evaluate(`JSON.stringify(window.__venue.coplanar(${JSON.stringify(opts)}))`, { timeoutMs: 180000 }).then(JSON.parse),
    walkability: (opts = {}) => ev(`JSON.stringify(window.__venue.walkability(${JSON.stringify(opts)}))`).then(JSON.parse),
    spawnClearance: (opts = {}) => ev(`JSON.stringify(window.__venue.spawnClearance(${JSON.stringify(opts)}))`).then(JSON.parse),
    routeFromCity: (opts = {}) => ev(`JSON.stringify(window.__venue.routeFromCity(${JSON.stringify(opts)}))`).then(JSON.parse),
    async waitLoaded(ms = 90000) {
      const until = Date.now() + ms;
      for (;;) {
        const s = await api.state();
        const v = s.venues.find((x) => x.id === venue) || s.venues[0];
        if (v?.loaded) return v;
        if (v?.error) throw new Error(v.error);
        if (Date.now() > until) throw new Error('venue did not load in time');
        await ev('window.__venue.step(1)');
        await new Promise((r) => setTimeout(r, 250));
      }
    },
    async shot() {
      const b64 = await ev(`(() => { const u = window.__venue.renderer.domElement.toDataURL('image/png'); return u.slice(u.indexOf(',') + 1); })()`);
      return Buffer.from(b64, 'base64');
    },
    async close() {
      await chrome.close().catch(() => {});
      server.close();
    },
  };
  return api;
}
