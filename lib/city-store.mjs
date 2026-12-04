// Small private storage for things the city keeps between requests: visit
// counts (lib/footfall.mjs) and the newest line of each shop's changelog
// (lib/changelog.mjs).
//
// The same private Vercel Blob store the telemetry and pending listings use,
// when its token is set; a directory when CITY_STORE_DIR is (the local harness
// and `npm run api:check`). Neither: null, and every caller carries on without
// it — a badge with no count, a board with no line — never an error a visitor
// or a submitter sees.
//
// Paths are plain strings with `/` in them. `list(prefix)` returns every path
// under a prefix; `remove` takes a list.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';

function blobBackend() {
  let mod;
  const blob = async () => (mod ??= await import('@vercel/blob'));
  return {
    kind: 'blob',
    async list(prefix) {
      const { list } = await blob();
      const out = [];
      let cursor;
      do {
        const page = await list({ prefix, cursor, limit: 1000 });
        cursor = page.cursor;
        for (const b of page.blobs) out.push(b.pathname);
      } while (cursor);
      return out;
    },
    async read(path) {
      const { get } = await blob();
      const r = await get(path, { access: 'private', useCache: false });
      if (!r || r.statusCode !== 200) return null;
      return new Response(r.stream).text();
    },
    async write(path, text, contentType = 'application/json') {
      const { put } = await blob();
      await put(path, text, { access: 'private', contentType, addRandomSuffix: false, allowOverwrite: true });
    },
    async remove(paths) {
      if (!paths.length) return;
      const { del } = await blob();
      for (let i = 0; i < paths.length; i += 500) await del(paths.slice(i, i + 500));
    },
    // A read that remembers which version it saw, and a write that only lands
    // if nobody has written since (etag null: only if nothing is there yet).
    // A write that lost the race throws an error with `conflict: true`.
    async readVersioned(path) {
      const { get } = await blob();
      const r = await get(path, { access: 'private', useCache: false }).catch((e) => {
        if (e?.name === 'BlobNotFoundError') return null;
        throw e;
      });
      if (!r || r.statusCode !== 200) return null;
      return { text: await new Response(r.stream).text(), etag: r.blob.etag };
    },
    async writeIfMatch(path, text, etag) {
      const { put } = await blob();
      try {
        await put(path, text, { access: 'private', contentType: 'application/json', addRandomSuffix: false,
          ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }) });
      } catch (e) {
        const lost = () => Object.assign(new Error('written by someone else first'), { conflict: true });
        if (e?.name === 'BlobPreconditionFailedError') throw lost();
        // a create that found something already there: the library has no
        // error of its own for that, so look rather than parse its message
        if (!etag && await this.readVersioned(path).catch(() => null)) throw lost();
        throw e;
      }
    },
  };
}

function dirBackend(dir) {
  const file = (p) => join(dir, ...p.split('/'));
  const walk = (d) => {
    let out = [];
    let names = [];
    try { names = readdirSync(d); } catch { return out; }
    for (const n of names) {
      const f = join(d, n);
      if (statSync(f).isDirectory()) out = out.concat(walk(f));
      else out.push(relative(dir, f).split(sep).join('/'));
    }
    return out;
  };
  return {
    kind: 'dir',
    async list(prefix) { return walk(dir).filter((p) => p.startsWith(prefix)).sort(); },
    async read(path) { try { return readFileSync(file(path), 'utf8'); } catch { return null; } },
    async write(path, text) { mkdirSync(dirname(file(path)), { recursive: true }); writeFileSync(file(path), text); },
    async remove(paths) { for (const p of paths) rmSync(file(p), { force: true }); },
    // The same contract as the Blob backend's, with the content's hash as the
    // etag. Check-then-write is atomic here because a local harness is one
    // process and nothing awaits between the two.
    async readVersioned(path) {
      try {
        const text = readFileSync(file(path), 'utf8');
        return { text, etag: createHash('sha256').update(text).digest('hex') };
      } catch { return null; }
    },
    async writeIfMatch(path, text, etag) {
      let now = null;
      try { now = createHash('sha256').update(readFileSync(file(path), 'utf8')).digest('hex'); } catch { /* not there yet */ }
      if (now !== (etag || null)) throw Object.assign(new Error('written by someone else first'), { conflict: true });
      mkdirSync(dirname(file(path)), { recursive: true });
      writeFileSync(file(path), text);
    },
  };
}

export function cityStore() {
  if (process.env.CITY_STORE_DIR) return dirBackend(process.env.CITY_STORE_DIR);
  if (process.env.BLOB_READ_WRITE_TOKEN) return blobBackend();
  return null;
}

export async function readJson(store, path) {
  try { return JSON.parse(await store.read(path)); } catch { return null; }
}

// A read that may not hold up the page it is for: whatever it was, after `ms`
// the caller gets `fallback` and the page goes out without it.
export function within(ms, promise, fallback = null) {
  let t;
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((r) => { t = setTimeout(() => r(fallback), ms); }),
  ]).finally(() => clearTimeout(t));
}
