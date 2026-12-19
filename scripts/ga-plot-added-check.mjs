// node --test scripts/ga-plot-added-check.mjs
// The plot_added event: which diffs count as a new plot, what GA4 is sent,
// and that a missing secret or a failed send never fails the step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addedSlugs, plotEvent, payloads, send, main, CLIENT_ID } from './ga-plot-added.mjs';

test('only a new plot.json counts, once per slug', () => {
  const diff = [
    'public/plots/pitchmargin/plot.json',
    'public/plots/pitchmargin/plot.glb',
    'public/plots/pitchmargin/media/pic-1.png',
    'public/plots/srt-delivery-check/plot.json',
    'public/plots/index.json',                       // the manifest is not a plot
    'public/plots/a/b/plot.json',                    // nested: not a plot directory
    'public/posters/pitchmargin.png',
    '',
  ].join('\n');
  assert.deepEqual(addedSlugs(diff), ['pitchmargin', 'srt-delivery-check']);
  assert.deepEqual(addedSlugs(''), []);
});

test('the event carries public facts about the plot and nothing about a person', () => {
  const e = plotEvent('pitchmargin', { category: 'productivity', type: 'shop', url: 'https://x', builder: 'someone' }, 'auto-merge');
  assert.deepEqual(e, {
    name: 'plot_added',
    params: { plot_slug: 'pitchmargin', plot_category: 'productivity', plot_type: 'shop', landed_via: 'auto-merge' },
  });
  // a plot.json that will not parse still counts, as (none)
  assert.equal(plotEvent('x', null, 'push').params.plot_category, '(none)');
  // GA4 drops a parameter value over 100 characters
  assert.equal(plotEvent('x', { category: 'c'.repeat(150) }, 'push').params.plot_category.length, 100);
});

test('events go 25 to a request under one fixed client id, with no session', () => {
  const events = Array.from({ length: 30 }, (_, i) => plotEvent(`p${i}x`, {}, 'push'));
  const bodies = payloads(events);
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies.map((b) => b.events.length), [25, 5]);
  for (const b of bodies) {
    assert.equal(b.client_id, CLIENT_ID);
    for (const e of b.events) {
      assert.ok(!('session_id' in e.params) && !('engagement_time_msec' in e.params),
        'a session or engagement time would count the bot as a visitor');
    }
  }
});

test('send posts to /mp/collect, or the validation endpoint, with the secret in the query', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return { status: 204, text: async () => '' }; };
  await send({ client_id: CLIENT_ID, events: [] }, { secret: 's/3', fetchImpl });
  await send({ client_id: CLIENT_ID, events: [] }, { secret: 's', validate: true,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { status: 200, text: async () => '{"validationMessages":[]}' }; } });
  assert.match(calls[0].url, /^https:\/\/www\.google-analytics\.com\/mp\/collect\?measurement_id=G-[A-Z0-9]+&api_secret=s%2F3$/);
  assert.match(calls[1].url, /\/debug\/mp\/collect\?/);
  assert.equal(calls[0].init.method, 'POST');
});

test('no usable --from is a no-op, not an error', async () => {
  assert.equal(await main(['--to', 'HEAD'], {}), 0);
  assert.equal(await main(['--from', '0'.repeat(40), '--to', 'HEAD'], {}), 0);
});
