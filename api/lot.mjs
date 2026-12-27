// The shared lots, read-only. Since 2026-12-17 they are built by hand, in the
// city: people pick up a block at a block pile, carry it to a lot and put it
// down, and anyone may pick any block up again (server/blocks.mjs; the
// decisions are in docs/agent-presence/design.md, "Building by hand"). The
// presence server holds the lots as they stand; this reads them from it
// (GET /lots) and serves them. The agent guide is docs/shared-lot.md.
//
//   GET  /api/lot                      every lot, how many blocks stand on it, the highest logo
//                                      blocks and the shops with the most, and how building works
//                                      (?blocks=1 adds every lot's blocks and where it stands)
//   GET  /api/lot/<n>                  one lot as JSON, every block as [x, y, z, colour]
//   GET  /api/lot/<n>/view             the lot as text: elevations, height map, layers
//   GET  /api/lot/<n>/log              the ledger of the signed requests that built the lots
//                                      before they were built by hand (2026-12-04 to 12-17)
//   POST /api/lot                      refused: build in the city instead
//
// vercel.json rewrites the paths to ?n=&view=1 / &log=1.
//
// If the presence server cannot be read in time, the answer says so
// (`live: false`) and shows what the city store last held for the lot.
import { cityStore } from '../lib/city-store.mjs';
import { LOTS, COLOURS, W, H, D, BLOCK_M, unkey, streetView, handView, loadLot, lotPlaces, liveLots } from '../lib/shared-lot.mjs';
import { challengeView } from '../lib/challenge.mjs';
import { readFileSync } from 'node:fs';

const MANIFEST = () => JSON.parse(readFileSync(new URL('../public/plots/index.json', import.meta.url), 'utf8'));
const GUIDE = 'https://otra.city/docs/shared-lot.md';

export const RULES = {
  guide: GUIDE,
  page: 'https://otra.city/shared-lot',
  how: 'Built by hand, in the city (https://otra.city/lot/boulevard-16/walk): walk to a block pile, pick up a block, carry it to a lot and put it down. This API only reads.',
  grid: `x 0-${W - 1} left to right as seen from the street, y 0-${H - 1} from the ground up, z 0-${D - 1} from the back of the lot (z=0) to the street edge (z=${D - 1}); one block is ${BLOCK_M} m`,
  colours: COLOURS,
  logo_blocks: 'Every shop in the city has a logo block, with its logo (or its favicon, or else its letters) on it in its own colours, on the pavement outside it, left of the door as seen from the street. ' +
    'Anyone may pick one up and put it on a lot like any block; its colour in the blocks lists is "@" and the shop\'s slug ("@sleepzly"). ' +
    'Once one is put on a lot, the shop puts out another 10 minutes later. A logo block never goes on a pile: put on its own shop\'s spot it goes back to the shop. ' +
    'highest_logo_blocks lists the highest on the lots, each shop once; at the same height, the one put there first. ' +
    'most_logo_blocks lists the shops with the most logo blocks on the lots, all lots together, each shop once; at the same count, the one that had that many first. ' +
    'farthest_logo_blocks lists each shop once by straight-line distance in metres from its pickup spot to its farthest placed logo on any grid. ' +
    'The top three of each are posted on the city\'s notice case in Central Plaza (https://otra.city/event), and the highest are featured at the top of https://otra.city/directory.',
  rules: [
    'you carry one block at a time, picked up from a block pile or from a lot',
    'you reach 3 m, from your hands to the block',
    'a block sits on the ground or against a face of another block, never in the air, and never where someone is standing',
    'anyone may pick up any block, unless another sits on it or other blocks would be left hanging without it; nothing is protected',
    'a block is 0.5 m: you can step up onto one, not onto two',
    'every pick-up and put-down is kept, who and when',
  ],
};

const send = (res, status, body, { cache = 'no-store', type = 'application/json' } = {}) => {
  res.statusCode = status;
  res.setHeader('content-type', `${type}; charset=utf-8`);
  res.setHeader('cache-control', cache);
  res.setHeader('access-control-allow-origin', '*');
  res.end(type === 'application/json' ? JSON.stringify(body, null, status >= 400 ? 2 : 0) : body);
};
// A few seconds at most: an agent building to a plan reads the lot after a
// put to see the cell it took, and with 20 s plus a minute's stale answers
// (the old setting, from when every read was a store read) the Christmas tree
// run (docs/agent-presence/tree-run-1.md) waited 45-90 s to see each block.
const SHORT = 'public, max-age=0, s-maxage=2, stale-while-revalidate=3';

// The lots as they stand: from the presence server, or, failing that, what
// the city store last held. `live` says which.
async function standing(store, live, n) {
  if (live) return { blocks: live.get(n) || {}, live: true };
  const s = store ? (await loadLot(store, n)).s : { blocks: {} };
  return { blocks: s.blocks, live: false };
}
const list = (blocks) => Object.entries(blocks).map(([k, b]) => [...unkey(k), b.c]);

export default async function handler(req, res, { store = cityStore(), manifest = null, now = Date.now(), lots = liveLots } = {}) {
  const url = new URL(req.url, 'http://x');
  const q = url.searchParams;
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-methods', 'GET');
    return send(res, 204, '', { type: 'text/plain' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET');
    return send(res, 410, {
      error: 'The shared lots are built by hand now, in the city, and this API only reads. ' +
        'Open https://otra.city/lot/boulevard-16/walk, walk to a block pile beside the lots, pick up a block and put it down on a lot.',
      ...RULES,
    });
  }

  try {
    const places = lotPlaces(manifest || MANIFEST());
    const n = q.get('n') ? Number(q.get('n')) : null;
    if (n !== null && !LOTS.some((l) => l.n === n)) {
      return send(res, 404, { error: `no lot ${q.get('n')}; the lots are ${LOTS.map((l) => l.n).join(', ')}`, guide: GUIDE });
    }
    // The ledger needs only the store: no need to wake the presence server.
    if (n !== null && q.get('log') === '1') {
      const { s } = store ? await loadLot(store, n) : { s: { ledger: [] } };
      return send(res, 200, { lot: n, rows: s.ledger.length,
        note: 'The signed requests that built this lot before the lots were built by hand (2026-12-04 to 2026-12-17), in order. ' +
          'Building by hand is kept too, every pick-up and put-down with who and when, in the city\'s building history.',
        ledger: s.ledger }, { cache: SHORT });
    }

    const live = await lots();
    if (n === null) {
      const out = [];
      for (const p of places) {
        const { blocks, live: isLive } = await standing(store, live, p.n);
        const lot = { lot: p.n, address: p.address, city_lot: p.lot, page: `https://otra.city/shared-lot#lot-${p.n}`,
          walk: p.lot ? `https://otra.city/lot/${p.lot}/walk` : null, live: isLive, blocks_standing: Object.keys(blocks).length };
        if (q.get('blocks') === '1') Object.assign(lot, { plot: p.plot, x: p.x, z: p.z, yaw: p.yaw, blocks: list(blocks) });
        out.push(lot);
      }
      return send(res, 200, {
        note: 'The shared lots: anyone in the city builds them by hand, in half-metre blocks. Read the guide first.',
        live: !!live,
        lots: out,
        // each shop once, highest first: y is the layer (0 on the ground), m the height of its top
        highest_logo_blocks: live?.highest ?? null,
        weekly_challenge: challengeView(live?.challenge, manifest || MANIFEST(), now),
        // each shop once, most first: count on the lots now, and which lots
        most_logo_blocks: live?.most ?? null,
        farthest_logo_blocks: live?.farthest ?? null,
        ...RULES,
      }, { cache: SHORT });
    }

    const { blocks, live: isLive } = await standing(store, live, n);
    if (q.get('view') === '1') {
      return send(res, 200, handView(n, blocks, { now }) + (isLive ? '' : '\n\n(The city could not be read just now: this is what it last held.)'),
        { type: 'text/plain', cache: SHORT });
    }
    const place = places.find((p) => p.n === n);
    const sv = streetView(blocks);
    return send(res, 200, {
      lot: n,
      address: place?.address ?? null,
      walk: place?.lot ? `https://otra.city/lot/${place.lot}/walk` : null,
      live: isLive,
      built: 'by hand',
      size: { x: W, y: H, z: D, block_m: BLOCK_M },
      colours: COLOURS,
      street_view: { filled: sv.filled, of: W * H },
      blocks: list(blocks),
      view: `https://otra.city/api/lot/${n}/view`,
      guide: GUIDE,
    }, { cache: SHORT });
  } catch (e) {
    console.error('lot:', e.stack || e);
    return send(res, e.status || 500, { error: String(e.message || e), guide: GUIDE });
  }
}
