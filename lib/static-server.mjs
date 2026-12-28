// The one static host for every script that drives a headless browser over
// this site. render-posters and preview-shot each used to carry their own
// copy, character for character, and a third copy is how they drift: a MIME
// type added for one renderer and missing from the other is a black texture
// nobody can explain.
//
// Ephemeral port on the loopback interface only — these servers exist for the
// length of one render and must never be reachable from anywhere else.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, extname, normalize } from 'node:path';

export const MIME = {
  '.svg': 'image/svg+xml', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
};

/**
 * The one byte range a request asks for, as production answers it: null to
 * send the whole file (no Range, a Range this does not parse, several ranges,
 * or an If-Range for a different version), 'unsatisfiable' for a range that
 * starts past the end (416), else `{start, end}` with `end` inclusive and
 * clamped to the file.
 *
 * @param {import('node:http').IncomingMessage | undefined} req
 * @param {string} etag
 * @param {number} size
 * @returns {null | 'unsatisfiable' | {start: number, end: number}}
 */
function byteRange(req, etag, size) {
  const header = req?.headers?.range;
  if (!header || !size || (req.method !== 'GET' && req.method !== 'HEAD')) return null;
  const ifRange = req.headers['if-range'];
  if (ifRange && ifRange !== etag) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    // a suffix: the last N bytes
    const n = Number(m[2]);
    if (n === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size) return 'unsatisfiable';
  if (end < start) return null;
  return { start, end };
}

/**
 * Serve `root` on an ephemeral loopback port.
 *
 * `mounts` maps a url prefix to a resolver, `(relPath) => absolutePath | null`,
 * for content that does not live under `root` — the submitter's unmerged
 * bundle, say. Returning null refuses the request (403), which is how a
 * resolver rejects a path trying to climb out of its own directory; anything
 * not under a mount is served from `root`.
 *
 * @returns {Promise<{server: import('node:http').Server, origin: string}>}
 */
export function serve(root, { mounts = {} } = {}) {
  // An ETag, because production has one and something now depends on it: the
  // live feed notices a new build by watching the page document's etag change.
  // Without one here, that mechanism is untestable locally and CI would be
  // asserting nothing. Content-hashed rather than mtime-based, so two runs of
  // the same tree agree.
  const send = (res, file, req) => {
    const body = readFileSync(file);
    const etag = `"${createHash('md5').update(body).digest('hex')}"`;
    const headers = {
      'content-type': MIME[extname(file)] || 'application/octet-stream',
      etag,
      'cache-control': 'public, max-age=0, must-revalidate',
      // Byte ranges, because production answers them (206 + Content-Range)
      // and Chrome's media stack is built on them: every <video> load is a
      // `Range: bytes=N-` request. This host used to ignore the header and send
      // 200 with the whole file. Chrome drops a paused screen's preload
      // mid-walk and fetches it again later. Against that 200, one of those
      // loads would end in "FFmpegDemuxer: data source error", and a video
      // with a network error counts as cross-origin to WebGL. So the screen's
      // next texImage2D threw "The video element contains cross-origin data",
      // and the walk's quiet-console check failed on most runs.
      'accept-ranges': 'bytes',
    };
    const range = byteRange(req, etag, body.length);
    if (range === 'unsatisfiable') {
      res.writeHead(416, { ...headers, 'content-range': `bytes */${body.length}`, 'content-length': 0 });
      return res.end();
    }
    const part = range ? body.subarray(range.start, range.end + 1) : body;
    res.writeHead(range ? 206 : 200, {
      ...headers,
      ...(range ? { 'content-range': `bytes ${range.start}-${range.end}/${body.length}` } : {}),
      'content-length': part.length,
    });
    // A HEAD asks the same question and must not be answered with a body.
    res.end(req?.method === 'HEAD' ? undefined : part);
  };
  const entries = Object.entries(mounts);
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
    for (const [prefix, resolve] of entries) {
      if (!path.startsWith(prefix)) continue;
      const file = resolve(path.slice(prefix.length));
      if (!file) return res.writeHead(403).end('no');
      if (!existsSync(file) || statSync(file).isDirectory()) return res.writeHead(404).end('not found');
      return send(res, file, req);
    }
    const file = join(root, path === '/' ? 'index.html' : path);
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
      return res.writeHead(404).end('not found');
    }
    return send(res, file, req);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(
    { server, origin: `http://127.0.0.1:${server.address().port}` })));
}
