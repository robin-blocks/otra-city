// Give every shop's logo block its logo, in its own colours (Robin,
// 2026-12-19: "use their colour scheme and logo wherever possible").
//
// A listing submitted from now on gets `logo_block` at submit
// (api/submit.mjs). This fills it in for the shops already in the city, the
// same way: the logo the listing sent (`template.logo_url`), else the first
// icon its page names that reads, else its /favicon.ico (lib/logo-icon.mjs),
// with its page's theme-color as `theme`. Everything fetched is the listing's
// own, and only read: the pixels are kept, the file is not.
//
// The city's own lots (otra.city urls) are left alone: they would all wear
// the city's favicon. A shop that already has an icon is skipped unless
// --all is given.
//
// Usage: node scripts/logo-icons.mjs [--all] [--only=slug,slug]
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fetchAsset } from '../lib/fetch-asset.mjs';
import { fetchSiteMeta } from '../lib/site-meta.mjs';
import { iconFrom, findIcon, wornAs, themeOf } from '../lib/logo-icon.mjs';

const PLOTS = new URL('../public/plots/', import.meta.url).pathname;
const all = process.argv.includes('--all');
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };

const todo = [];
for (const slug of readdirSync(PLOTS).sort()) {
  const file = join(PLOTS, slug, 'plot.json');
  if (!existsSync(file)) continue;
  if (only.length && !only.includes(slug)) continue;
  const plot = JSON.parse(readFileSync(file, 'utf8'));
  if (plot.type !== 'shop' || !plot.url || hostOf(plot.url) === 'otra.city') continue;
  if (plot.logo_block?.icon && !all) continue;
  todo.push({ slug, file, plot });
}

async function one({ slug, file, plot }) {
  let block = null;
  const logoUrl = plot.template?.logo_url;
  if (logoUrl) {
    try {
      const icon = iconFrom(await fetchAsset(logoUrl, { maxBytes: 2 << 20, label: 'logo', timeoutMs: 8000 }));
      if (icon) block = { icon, from: 'logo', url: logoUrl };
    } catch { /* gone: try the page */ }
  }
  const meta = await fetchSiteMeta(plot.url);
  if (!block) block = await findIcon({ meta, url: plot.url, fetchImage: fetchAsset });
  const theme = themeOf(meta, plot.url);
  const next = { ...(block || {}), ...(theme ? { theme } : {}) };
  if (!Object.keys(next).length) return `  ${slug}: nothing read: its block wears its letters`;
  if (JSON.stringify(next) === JSON.stringify(plot.logo_block)) return `  ${slug}: unchanged`;
  plot.logo_block = next;
  writeFileSync(file, `${JSON.stringify(plot, null, 2)}\n`);
  return `  ${slug}: wears ${wornAs(next)}` +
    (next.icon ? ` (${next.icon.rows[0].length}x${next.icon.rows.length}, ${next.icon.palette.length} colours, ${next.url})` : '') +
    (next.theme ? `, theme ${next.theme}` : '');
}

// a few at a time: each is a page and an icon or two, from different hosts
const out = [];
const queue = [...todo];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const job = queue.shift();
    try { out.push(await one(job)); } catch (e) { out.push(`  ${job.slug}: failed: ${String(e.message || e).slice(0, 80)}`); }
  }
}));
console.log(out.sort().join('\n'));
const worn = out.filter((l) => / wears (your|your page)/.test(l) && !/your letters/.test(l)).length;
console.log(`logo icons: ${todo.length} shops looked at, ${worn} wear a logo or icon`);
