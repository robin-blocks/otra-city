// Only render a live shop, and never attach an old film to a changed listing.
import { readFileSync, existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { reelPath } from '../lib/reel-path.mjs';
import { launchPack } from '../lib/launch-pack.mjs';

const [slug, expected] = process.argv.slice(2);
if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) throw Error('Invalid shop slug');
const shop = JSON.parse(readFileSync('public/plots/index.json')).lots.find(p => p.slug === slug);
if (!launchPack(shop)) throw Error('Missing or inactive shop');
const path = reelPath(shop);
if (expected) {
  if (expected !== path) throw Error('Storefront changed during rendering. Discarding film.');
} else if (!existsSync('public' + path)) {
  const until = Date.now() + 5 * 60_000;
  for (;;) {
    try {
      const response = await fetch('https://otra.city/api/plots/' + slug, { signal: AbortSignal.timeout(10000) });
      if (response.ok) {
        const status = await response.json();
        if (status.live && status.position?.lot === shop.lot &&
            status.position.address === shop.address && status.poster === (shop.poster ? 'https://otra.city' + shop.poster : null)) {
          console.log('path=' + path);
          break;
        }
      }
    } catch (error) { console.error(error.message); }
    if (Date.now() >= until) throw Error('Storefront not live yet. Retry the workflow after deployment.');
    await delay(10000);
  }
}
