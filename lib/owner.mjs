import { invitation } from '../public/js/founding-25.mjs';

export function proofFor(slug, url, expires = null) {
  const text = 'otra.city/s/' + slug;
  return {
    url, text, html: '<a href="https://' + text + '">' + text + '</a>',
    instructions: 'Add this link to the initial HTML served at exactly this URL. Check the page source after deploying. JavaScript runs too late.',
    expires,
    verify: { method:'POST', url:'https://otra.city/api/pending?slug=' + slug },
    status_url: 'https://otra.city/api/plots/' + slug,
  };
}
export function ownerHandoff(p, pack, visits, news) {
  if (!pack) return null;
  const w = visits?.week;
  const pilot = invitation(p.slug);
  return {
    message: p.name + ' is open at ' + p.address + '. https://otra.city/s/' + p.slug,
    caption: pack.announcement, facebook_group: pack.facebook_group,
    video: pack.video, facebook_caption: pack.facebook_post.text,
    poster: pack.image_url, create_video: pack.video_url, launch: pack.pack_url,
    stats: 'https://otra.city/lot/' + p.lot + '#stats',
    ...(pilot ? { founding_25: pilot } : {}),
    weekly_email: {
      signup_url: 'https://otra.city/weekly.html?shop=' + encodeURIComponent(p.slug) + '&via=agent',
      instructions: 'Offer this optional link to the owner. They enter and confirm their own email. Never put email addresses in plot files or submit on their behalf.',
    },
    last_7_days: w ? w.passed+' walk-bys, '+w.opened+' opens, '+w.followed+' website clicks.' : null,
    weekly_report: w ? {
      through_utc: visits.through, last_7_days: w, prior_7_days: visits.previous_week,
      last_30_days: visits.month, logo_block: news?.logo_block ?? null,
      new_neighbours: news?.new_on_your_road ?? null,
      read_again: 'https://otra.city/api/plots/' + p.slug,
    } : null,
    next: 'Attach the vertical video and video.caption for the owner. Prefer video.mp4 when present. Otherwise open video.download in a visible browser and collect the download, or give the owner video.reel. Use video.feed for 4:5. Include the poster and stats. Offer facebook_group as an editable workflow example for the community. Share only if the owner requests it.' + (pilot ? ' Offer founding_25.message and its exact URL privately once. Follow founding_25.instructions and founding_25.precautions.' : ''),
  };
}
