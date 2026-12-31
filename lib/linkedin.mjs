// `linkedin`: a listing's LinkedIn page. A company or showcase page, or for
// one person's project their own profile.
//
// It is the one social link a listing carries, and it is there for two
// reasons: the listing page links it (and names it in the page's JSON-LD
// `sameAs`), and it is the page otra.city tags when it features a shop on its
// own LinkedIn page (Robin, 2026-12-19). In a 2026-12-19 read of 73 outside
// shops, one linked a LinkedIn page from its own site, so the field is how
// the city learns it at all.
//
// Only linkedin.com urls of those shapes, stored in one form: a field called
// `linkedin` that pointed anywhere else would be a link the page mislabels.
export const LINKEDIN_MAX = 200;

// The stored form: https, www., the kind of page, its id, a trailing slash.
export const LINKEDIN_RE = /^https:\/\/www\.linkedin\.com\/(company|showcase|school|in)\/[A-Za-z0-9_.~%-]{2,100}\/$/;

/**
 * The stored form of what was sent, or what was sent unchanged when it is not
 * a LinkedIn page url (the validator then says so). Accepts what people paste:
 * no scheme, http, a country subdomain (uk.linkedin.com), a deeper path
 * (/company/x/about/), a tracking query. A string of only spaces is ''.
 */
export function normaliseLinkedIn(v) {
  if (typeof v !== 'string') return v;
  let s = v.trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let u;
  try { u = new URL(s); } catch { return v; }
  const host = u.hostname.toLowerCase();
  if (!/^https?:$/.test(u.protocol) || !(host === 'linkedin.com' || host.endsWith('.linkedin.com'))) return v;
  const m = /^\/(company|showcase|school|in)\/([^/?#]+)/i.exec(u.pathname);
  if (!m) return v;
  const out = `https://www.linkedin.com/${m[1].toLowerCase()}/${m[2]}/`;
  return LINKEDIN_RE.test(out) ? out : v;
}

export const isLinkedIn = (v) => typeof v === 'string' && v.length <= LINKEDIN_MAX && LINKEDIN_RE.test(v);

// "linkedin.com/company/acme": how the page shows the link
export const linkedInLabel = (v) => String(v).replace(/^https:\/\/www\./, '').replace(/\/$/, '');

/**
 * The LinkedIn page a site links to for itself, read off its html, or null.
 * A company or showcase page first; a profile only when the page links exactly
 * one, because a page that links several people is showing a team or quoting
 * testimonials, and none of them is the project. LinkedIn's own page (a share
 * widget's) is never it.
 */
export function linkedInOnPage(html) {
  const seen = new Set();
  for (const m of String(html || '').matchAll(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|showcase|school|in)\/[A-Za-z0-9_.~%-]+/gi)) {
    const v = normaliseLinkedIn(m[0]);
    if (isLinkedIn(v) && !/\/(company|showcase)\/linkedin\/$/i.test(v)) seen.add(v);
  }
  const all = [...seen];
  const org = all.find((v) => !/\/in\//.test(v));
  if (org) return org;
  const people = all.filter((v) => /\/in\//.test(v));
  return people.length === 1 ? people[0] : null;
}

// otra.city's own LinkedIn page (Robin, 2026-12-19)
export const OTRA_LINKEDIN = 'https://www.linkedin.com/company/otra-city/';

// A LinkedIn post the shop's OWNER may use to say they are listed: the
// launch pack and an accepted submission's `share` both offer it. It names
// otra.city's page, and the shop's own page when the listing sent a company
// or showcase page (a profile is the person posting, so it is not named).
//
// An "@name" only becomes a tag on LinkedIn when it is typed and picked from
// the list LinkedIn shows; pasted, it stays plain text. So the text carries
// each tag as "@name", `tags` says which page each one is, and the note says
// how to make them real. Nothing here posts anything: the owner might not.
export function linkedInPost({ name, address, url, linkedin, detail }) {
  const own = isLinkedIn(linkedin) && /\/(company|showcase)\//.test(linkedin);
  const who = own ? `@${name}` : name;
  const tags = [{ text: '@otra.city', page: OTRA_LINKEDIN }];
  if (own) tags.push({ text: `@${name}`, page: linkedin });
  return {
    text: `${who} now has a shop ${address ? `at ${address} ` : ''}in @otra.city, the AI tools directory you can walk around. ${detail || 'Take a look.'} ${url}`,
    tags,
    note: 'Optional, and the owner\'s call: a post for LinkedIn if they want to say the project is listed. ' +
      'LinkedIn makes an @name a tag only when it is typed and picked from the list LinkedIn shows, so retype ' +
      (own ? `@otra.city and @${name} before posting (when posting as ${name}'s own page, drop its own tag). ` : '@otra.city before posting. ') +
      'Posting it changes nothing about the listing, and neither does not posting it.',
  };
}
