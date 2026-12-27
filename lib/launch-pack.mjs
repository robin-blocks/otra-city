import { groupPost } from '../public/js/community.mjs';
import { filmOptions } from '../public/js/opening-options.mjs';
import { isFacebook } from './facebook.mjs';
import { linkedInPost } from './linkedin.mjs';

// Build only from the deployed manifest. A requested lot can change.
export function launchPack(p) {
  if (!p?.lot || !p.address || !p.slug || !p.name || p.name === 'Listing withdrawn' ||
      p.notice || !p.url || /^https?:\/\/(www\.)?otra\.city([/?#]|$)/i.test(p.url)) return null;
  const url = 'https://otra.city/lot/' + p.lot;
  const share_url = url + '?launch=' + encodeURIComponent(p.slug);
  return {
    facebook_group: groupPost(p),
    video: filmOptions(p),
    video_url: 'https://otra.city/opening.html?plot=' + encodeURIComponent(p.slug),
    facebook_post: {
      text: p.name + ' is now open at ' + p.address + ' in otra.city. Explore the shop here ' + share_url + '&utm_source=facebook&utm_medium=social&utm_campaign=shop_opening',
      city_page: 'https://www.facebook.com/profile.php?id=61597827704437',
      page: isFacebook(p.facebook) ? p.facebook : null,
      note: 'For the owner to edit. Confirm the Page or profile before selecting a tag on Facebook.',
    },
    pack_url: url + '#launch',
    image_url: /^\/posters\/[a-z0-9-]+\.webp$/.test(p.poster) ? 'https://otra.city' + p.poster : null,
    share_url,
    announcement: p.name + ' has a shop at ' + p.address + ' in otra.city. Take a look around! ' + share_url,
    // the same link, so a LinkedIn post's visits count as `referred` too
    linkedin_post: linkedInPost({ name: p.name, address: p.address, url: share_url + '&utm_source=linkedin&utm_medium=social&utm_campaign=shop_opening', linkedin: p.linkedin }),
  };
}
