// node --test scripts/linkedin-alert-check.mjs — which plot changes open a
// linkedin-lead issue, and what the issue says (no network, no gh)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedPlots, leads, issueFor, marker, main } from './linkedin-alert.mjs';

const LI = 'https://www.linkedin.com/company/acme-tools/';

test('added, modified and renamed plot.json files are read; other files are not', () => {
  const out = changedPlots([
    'A\tpublic/plots/new-shop/plot.json',
    'M\tpublic/plots/old-shop/plot.json',
    'R087\tpublic/plots/was/plot.json\tpublic/plots/moved-shop/plot.json',
    'A\tpublic/plots/new-shop/plot.glb',
    'M\tpublic/plots/index.json',
    'D\tpublic/plots/gone/plot.json',
  ].join('\n'));
  assert.deepEqual(out, [
    { slug: 'moved-shop', added: true },
    { slug: 'new-shop', added: true },
    { slug: 'old-shop', added: false },
  ]);
});

test('a lead is a LinkedIn page that is new or different; anything else is not', () => {
  const got = leads([
    { slug: 'a', before: null, after: { linkedin: LI } },                              // new listing with one
    { slug: 'b', before: { name: 'B' }, after: { linkedin: LI } },                      // added on resubmission
    { slug: 'c', before: { linkedin: LI }, after: { linkedin: LI } },                   // unchanged
    { slug: 'd', before: { linkedin: LI }, after: { linkedin: 'https://www.linkedin.com/company/other/' } }, // changed
    { slug: 'e', before: null, after: { name: 'E' } },                                  // none
    { slug: 'f', before: null, after: { linkedin: 'https://x.com/acme' } },             // not a LinkedIn page
    { slug: 'g', before: { linkedin: LI }, after: null },                               // unreadable now
  ]).map((l) => l.slug);
  assert.deepEqual(got, ['a', 'b', 'd']);
});

test('the issue names the shop, its address, both links and how to tag it', () => {
  const after = { name: 'Acme', linkedin: LI, url: 'https://acme.example', tagline: 'Tools.', category: 'agents', builder: 'Codex' };
  const { title, body } = issueFor({ slug: 'acme', added: true, after, before: null, lot: 'central-plaza-5', address: '5 Central Plaza' });
  assert.equal(title, 'LinkedIn: Acme at 5 Central Plaza');
  assert.match(body, /^A new shop has listed at 5 Central Plaza\./);
  assert.ok(body.includes(`**LinkedIn:** ${LI}`));
  assert.ok(body.includes('https://otra.city/lot/central-plaza-5'));
  assert.ok(body.includes('https://otra.city/s/acme'));
  assert.match(body, /company page, so otra\.city's LinkedIn page can tag it/);
  assert.match(body, /utm_campaign=spotlight/);
  assert.ok(body.endsWith(marker('acme', LI)));
});

test('a profile is flagged as a person, who the page can only tag if they follow it', () => {
  const after = { name: 'Solo', linkedin: 'https://www.linkedin.com/in/solo-maker/' };
  const { body } = issueFor({ slug: 'solo', added: false, after, before: { name: 'Solo' }, lot: null, address: null });
  assert.match(body, /^A shop already in the city added its LinkedIn page\./);
  assert.match(body, /person's profile/);
  assert.ok(body.includes('https://otra.city/s/solo'));
});

test('no usable range is nothing checked, never a failure', async () => {
  assert.equal(await main(['--to', 'HEAD'], {}), 0);
  assert.equal(await main(['--from', '0000000000000000000000000000000000000000', '--to', 'HEAD'], {}), 0);
});
