// iOS can terminate a tab without delivering an error. Save small checkpoints
// while walking. An interrupted history alone is not proof of a crash.
(() => {
  if (new URLSearchParams(location.search).get('diagnostics') !== '1') return;
  const key = 'otra.city.diagnostics.v1';
  const run = { start: new Date().toISOString(), events: [], samples: [] };
  let history;
  try {
    history = JSON.parse(localStorage.getItem(key) || '[]').slice(-2);
    history.push(run);
    localStorage.setItem(key, JSON.stringify(history));
  } catch { return; }

  function record(event, detail) {
    try {
      const t = Math.round(performance.now());
      if (event) {
        run.events.push({ t, event, detail });
        if (run.events.length > 16) run.events.shift();
      }
      const data = window.__city?.diagnosticSample?.();
      run.samples.push({ t, viewport: [innerWidth, innerHeight], ...data });
      if (run.samples.length > 20) run.samples.shift();
      localStorage.setItem(key, JSON.stringify(history));
    } catch { /* Storage and rendering failures must not interrupt the city. */ }
  }
  // Avoid recording URLs, player names, chat, stack traces or error messages.
  const kind = error => error instanceof Error ? error.constructor.name.slice(0, 40) : 'unknown';
  addEventListener('error', e => record('error', [kind(e.error), e.lineno, e.colno]));
  addEventListener('unhandledrejection', e => record('rejection', kind(e.reason)));
  for (const type of ['webglcontextlost', 'webglcontextrestored', 'webglcontextcreationerror']) {
    addEventListener(type, () => record(type), true);
  }
  document.addEventListener('visibilitychange', () => record(document.visibilityState));
  addEventListener('pagehide', () => record('pagehide'));
  addEventListener('pageshow', () => record('pageshow'));
  record('start');
  setInterval(() => { if (!document.hidden) record(); }, 1000);
})();
