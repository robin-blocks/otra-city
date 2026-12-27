// Exercise the visitor defaults. ?headless=1 would force the high preset.
import assert from 'node:assert/strict';
import { serve } from '../lib/static-server.mjs';
import { launchChrome } from '../lib/headless-chrome.mjs';

const { server, origin } = await serve('public');
try {
  const page = await launchChrome({
    sandbox: true,
    timeoutMs: 90000,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
  });
  try {
    page.onConsole((type, message) => {
      if (type === 'error') console.error(message);
    });
    const resize = (width, height) => page.send('Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 3, mobile: true });
    await resize(390, 844);
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.goto(origin + '/?map=&diagnostics=1&ws=ws://127.0.0.1:1');
    await page.evaluate(`(async () => {
      const end = Date.now() + 45000;
      while (!window.__city?.ready) {
        if (Date.now() > end) throw new Error('City failed to load');
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    })()`);
    async function check(width, height) {
      const stats = await page.evaluate(`new Promise(resolve => requestAnimationFrame(() => {
        const { renderer, composer, perf, errors, street } = window.__city;
        const canvas = renderer.domElement;
        let pixels = 0;
        street.group.traverse(o => {
          const image = o.material?.map?.image;
          if (image) pixels += image.width * image.height;
        });
        resolve({ canvas: [canvas.width, canvas.height], quality: perf.quality,
          targets: [composer.renderTarget1, composer.renderTarget2].map(t => [t.width, t.height]),
          bloom: composer.passes.find(p => p.renderTargetBright).enabled,
          pictures: window.__media.state.pictures, music: window.__media.state.music?.loaded, textures: renderer.info.memory.textures,
          pixels, decoded: window.__media.state.audio.filter(a => a.loaded).length, errors });
      }))`);
      console.log(stats);
      assert.deepEqual(stats.errors, []);
      assert.deepEqual(stats.canvas, [width, height]);
      for (const target of stats.targets) assert.deepEqual(target, stats.canvas);
      assert.equal(stats.bloom, false);
      assert.equal(stats.decoded, 0);
      assert.equal(stats.music, false);
      assert.equal(stats.pictures, 0);
      assert.equal(stats.quality, 'low');
      assert.equal(stats.textures, 0);
      assert.ok(stats.pixels > 0 && stats.pixels < 15e6);
      const layout = await page.evaluate(`(() => {
        const q = selector => document.querySelector(selector);
        const menu = q('.ov-menu');
        const compact = !q('.ov-brand').offsetHeight && !q('.ov-legend').offsetHeight;
        menu.click();
        const expanded = q('.ov-brand').offsetHeight > 0;
        menu.click();
        window.__overview.openCard(window.__city.lots[0].lot);
        const card = q('.ov-card').getBoundingClientRect();
        const action = q('[data-enter]').getBoundingClientRect();
        q('.ov-x').click();
        return { compact, expanded, fits: card.bottom <= innerHeight && card.top >= 0
          && action.height >= 44 && action.bottom <= card.bottom && action.top >= card.top };
      })()`);
      assert.deepEqual(layout, { compact: true, expanded: true, fits: true });
    }
    await check(390, 844);
    await resize(844, 276);
    await new Promise(resolve => setTimeout(resolve, 300));
    await check(844, 276);
    const walk = await page.evaluate(`(async () => {
      const city = window.__city;
      const waitFor = async predicate => {
        const end = Date.now() + 30000;
        while (!predicate()) {
          if (Date.now() > end) throw new Error('Timed out waiting for ' + predicate);
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      };
      const plot = city.lots.find(p => p.media?.audio);
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      window.__overview.enter(plot.lot);
      await waitFor(() => !window.__overview);
      await waitFor(() => window.__media.state.audio.some(a => a.playing));
      city.pause();
      city.walk(0, 1);
      city.step(30);
      city.walk(0, 0);
      const draws = city.renderer.info.render.calls;
      const far = city.lots.find(p => city.lots.every(q =>
        !q.media?.audio || Math.hypot(p.x - q.x, p.z - q.z) > 30));
      city.teleport({ x: far.x, z: far.z });
      city.step(1);
      const released = window.__media.state.audio.every(a => !a.loaded);
      city.setQuality('high');
      const high = city.composer.renderTarget1.width;
      city.setQuality('low');
      const low = city.composer.renderTarget1.width;
      const gallery = city.lots.find(p => p.media?.pictures?.length && p.media?.screens?.length && !p.notice);
      const videoMaps = () => {
        const maps = [];
        city.scene.traverse(o => { if (o.material?.map?.isVideoTexture) maps.push(o.material.map); });
        return maps;
      };
      const media = window.__media;
      media.update(gallery);
      const original = videoMaps();
      const nearby = media.state.pictures;
      media.update({ x: 10000, z: 10000 });
      const empty = !media.state.pictures && original.every(t => !t.image.hasAttribute('src'));
      media.update(gallery);
      const restored = original.length > 0 && original.every(t =>
        videoMaps().some(next => next !== t && next.image === t.image && next.image.hasAttribute('src')));
      document.querySelector('#city-view').dispatchEvent(new Event('webglcontextlost'));
      const report = JSON.parse(localStorage.getItem('otra.city.diagnostics.v1')).at(-1);
      const logged = report.events.some(e => e.event === 'webglcontextlost');
      return { draws, released, high, low, nearby, empty, restored, logged, errors: city.errors };
    })()`);
    console.log(walk);
    assert.ok(walk.draws > 0 && walk.released);
    assert.ok(walk.nearby > 0 && walk.empty && walk.restored && walk.logged);
    assert.equal(walk.high, 1688);
    assert.equal(walk.low, 844);
    assert.deepEqual(walk.errors, []);
  } finally {
    await page.close();
  }
} finally {
  server.close();
}
