// `npm run static:check`: the headless tools' static host answers byte ranges
// the way production does. A second, not a browser.
//
// Why it matters: every <video> load is a Range request. When this host sent
// 200 and the whole file instead, Chrome dropped and re-fetched the screens'
// preloads mid-walk, one load ended in a network error, and a video in that
// state counts as cross-origin to WebGL, so the walk's quiet-console check
// failed on most runs ("The video element contains cross-origin data"). The
// walk only shows this by chance. This check fails every time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../lib/static-server.mjs';

const root = mkdtempSync(join(tmpdir(), 'otra-static-'));
const body = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
writeFileSync(join(root, 'clip.mp4'), body);
const { server, origin } = await serve(root);
const url = `${origin}/clip.mp4`;
const get = async (headers = {}, method = 'GET') => {
  const r = await fetch(url, { method, headers });
  return { status: r.status, h: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
};

test.after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });

test('no Range: 200, the whole file, and ranges advertised', async () => {
  const r = await get();
  assert.equal(r.status, 200);
  assert.equal(r.h.get('accept-ranges'), 'bytes');
  assert.equal(r.h.get('content-length'), '1000');
  assert.deepEqual(r.bytes, body);
});

test("the media stack's opening request, bytes=0-, is a 206 for the whole file", async () => {
  const r = await get({ range: 'bytes=0-' });
  assert.equal(r.status, 206);
  assert.equal(r.h.get('content-range'), 'bytes 0-999/1000');
  assert.deepEqual(r.bytes, body);
});

test('a resume from the middle gets the middle, not the file from byte 0', async () => {
  const r = await get({ range: 'bytes=600-' });
  assert.equal(r.status, 206);
  assert.equal(r.h.get('content-range'), 'bytes 600-999/1000');
  assert.deepEqual(r.bytes, body.subarray(600));
});

test('a closed range, and one that runs past the end, are clamped to the file', async () => {
  const a = await get({ range: 'bytes=100-199' });
  assert.equal(a.status, 206);
  assert.equal(a.h.get('content-range'), 'bytes 100-199/1000');
  assert.deepEqual(a.bytes, body.subarray(100, 200));
  const b = await get({ range: 'bytes=900-5000' });
  assert.equal(b.h.get('content-range'), 'bytes 900-999/1000');
  assert.equal(b.bytes.length, 100);
});

test('a suffix range is the last N bytes', async () => {
  const r = await get({ range: 'bytes=-10' });
  assert.equal(r.status, 206);
  assert.equal(r.h.get('content-range'), 'bytes 990-999/1000');
  assert.deepEqual(r.bytes, body.subarray(990));
});

test('a range that starts past the end is 416, with the size', async () => {
  const r = await get({ range: 'bytes=1000-' });
  assert.equal(r.status, 416);
  assert.equal(r.h.get('content-range'), 'bytes */1000');
});

test('several ranges, or an If-Range for another version, get the whole file', async () => {
  assert.equal((await get({ range: 'bytes=0-9,20-29' })).status, 200);
  assert.equal((await get({ range: 'bytes=0-9', 'if-range': '"not-this-one"' })).status, 200);
  const etag = (await get()).h.get('etag');
  assert.equal((await get({ range: 'bytes=0-9', 'if-range': etag })).status, 206);
});

test('a HEAD with a range answers the same headers and no body', async () => {
  const r = await get({ range: 'bytes=100-199' }, 'HEAD');
  assert.equal(r.status, 206);
  assert.equal(r.h.get('content-length'), '100');
  assert.equal(r.bytes.length, 0);
});
