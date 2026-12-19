import { linkedInPost } from './linkedin.mjs';

// Build only from the deployed manifest. A requested lot can change.
export function launchPack(p) {
  if (!p?.lot || !p.address || !p.slug || !p.name || p.name === 'Listing withdrawn' ||
      p.notice || !p.url || /^https?:\/\/(www\.)?otra\.city([/?#]|$)/i.test(p.url)) return null;
  const url = 'https://otra.city/lot/' + p.lot;
  const share_url = url + '?launch=' + encodeURIComponent(p.slug);
  return {
    pack_url: url + '#launch',
    image_url: /^\/posters\/[a-z0-9-]+\.webp$/.test(p.poster) ? 'https://otra.city' + p.poster : null,
    share_url,
    announcement: p.name + ' has a shop at ' + p.address + ' in otra.city. Take a look around! ' + share_url,
    // the same link, so a LinkedIn post's visits count as `referred` too
    linkedin_post: linkedInPost({ name: p.name, address: p.address, url: share_url, linkedin: p.linkedin }),
  };
}
