import { createHash } from 'node:crypto';

// Invalidate a ready film when the storefront, title or address changes.
export function reelPath(p) {
  const key = createHash('sha256').update(JSON.stringify([p.slug,p.name,p.lot,p.address,p.poster])).digest('hex').slice(0,12);
  return '/openings/' + p.slug + '-' + key + '.mp4';
}
