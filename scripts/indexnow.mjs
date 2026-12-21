#!/usr/bin/env node
// Tell the search engines that take IndexNow (Bing, Yandex, Naver and others,
// not Google) which pages are new: .github/workflows/indexnow.yml, daily.
//
//   node scripts/indexnow.mjs               pages for shops listed in the last 26 h
//   node scripts/indexnow.mjs --all         every page in the sitemap, once, to start
//   node scripts/indexnow.mjs --dry         print the list, send nothing
//
// The key is public by design: it proves control of the host by being served
// at /<key>.txt. Only urls already in the public sitemap are ever sent.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const KEY = '06ee6230786d042d59a0b6ec56a9f6e4';
const ORIGIN = 'https://otra.city';
const WINDOW = 26 * 36e5;       // a daily run, with slack for a late scheduler

export function changedPages(manifest, listedAt, now = Date.now()) {
  const fresh = manifest.lots.filter((l) => now - Date.parse(listedAt[l.slug]) < WINDOW);
  if (!fresh.length) return [];
  return ['/', '/directory', '/recent', ...new Set(fresh.map((l) => `/road/${l.road}`)), ...fresh.map((l) => `/lot/${l.lot}`)]
    .map((p) => ORIGIN + p);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  const urlList = process.argv.includes('--all')
    ? [...read('sitemap.xml').matchAll(/<loc>([^<]+)/g)].map((m) => m[1])
    : changedPages(JSON.parse(read('plots/index.json')), JSON.parse(read('plots/lots.json')).listedAt);
  console.log(`${urlList.length} page(s)\n${urlList.join('\n')}`);
  if (urlList.length && !process.argv.includes('--dry')) {
    const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', signal: AbortSignal.timeout(30000),
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: 'otra.city', key: KEY, keyLocation: `${ORIGIN}/${KEY}.txt`, urlList }) });
    console.log(`IndexNow answered ${r.status}`);
    if (!r.ok) { console.error((await r.text()).slice(0, 300)); process.exit(1); }
  }
}
