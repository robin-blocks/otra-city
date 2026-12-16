// A listed site's key: how a site's agent proves something comes from it.
//
// The site publishes an Ed25519 PUBLIC key on the page its listing's url
// points at (the page that already carries the backlink), and signs what it
// sends with the private half, which never leaves it. Nothing secret reaches
// the city: /claim promises that nothing here asks for a credential, and a
// signature keeps that true.
//
//   <meta name="otra-city-lot-key" content="ed25519:<64 hex>">
//
// One key, two uses: building on the shared lot (api/lot.mjs) and wearing
// the shop's name in the city (server/presence.mjs). The name of the tag is
// the shared lot's because that came first; renaming it would break every
// site that already publishes one.
//
// No dependencies beyond Node: the presence server's image carries this file.
import { createPublicKey, verify } from 'node:crypto';
import { sameSite } from './submitter-host.mjs';

export const KEY_TAG = 'otra-city-lot-key';
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

// Every public key a page publishes: `otra-city-lot-key` with an
// `ed25519:<64 hex>` near it, in a meta tag (either attribute order) or as
// plain text.
export function findKeys(html) {
  const out = new Set();
  const text = String(html || '');
  let i = text.indexOf(KEY_TAG);
  while (i !== -1) {
    const win = text.slice(Math.max(0, i - 120), i + 160);
    for (const m of win.matchAll(/ed25519:([0-9a-f]{64})(?![0-9a-f])/gi)) out.add(m[1].toLowerCase());
    i = text.indexOf(KEY_TAG, i + 1);
  }
  return [...out];
}

// Was the UTF-8 text `payload` signed by the private half of `keyHex`?
export function signedBy(payload, sigHex, keyHex) {
  try {
    const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(keyHex, 'hex')]), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(payload, 'utf8'), key, Buffer.from(sigHex, 'hex'));
  } catch { return false; }
}

// A site's page, read the way the backlink is checked: plain HTTP, no
// JavaScript, and a redirect off the site's own domain fails.
export async function fetchPage(url, { agent = 'otra-city-bot/1.0', timeoutMs = 8000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': agent } });
    if (!r.ok) return { ok: false, detail: `GET ${url} answered ${r.status}` };
    if (r.url && !sameSite(url, r.url)) return { ok: false, detail: `${url} redirects off its own site, to ${r.url}` };
    return { ok: true, html: (await r.text()).slice(0, 512 * 1024) };
  } catch (e) {
    return { ok: false, detail: `could not fetch ${url}: ${e.name || e}` };
  } finally {
    clearTimeout(t);
  }
}
