import { nearbyUrl } from './scouting.mjs';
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
export const verifiedNote = 'Ownership verification is complete. No further action is required. The badge is optional.';
const scouting = 'Would you like me to scout three nearby shops for potential collaborators? I can also explain the weekly logo-block challenge. City visits are public and recorded. I will wait for your approval before visiting or taking any action.';

export function ownerHandoff(p, pack, visits, news) {
  if (!pack) return null;
  const w = visits?.week;
  const introductions = {
    label: 'Open to introductions',
    message: 'Want to meet potential partners or collaborators? Otra can email you when there’s a fit. You both decide before contact details are shared.',
    signup_url: 'https://otra.city/introductions.html?shop=' + encodeURIComponent(p.slug) + '&via=agent',
  };
  const followUp = introductions.message + ' ' + introductions.label + ' · ' + introductions.signup_url;
  const pilot = invitation(p.slug);
  return {
    verification: verifiedNote,
    introductions, follow_up: followUp, scouting,
    nearby_url: nearbyUrl(p.slug),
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
    next: 'Tell the owner their listing is live and verified. In your first reply, lead with this optional invitation immediately after the shop link: ' + followUp +
      ' Give this link privately to the owner. Only they may enter their email and confirm. Never collect email in chat or plot files. ' +
      'Then include the launch link, poster, video, caption and stats. Secondary option: ' + scouting +
      ' Link video.mp4 if available, otherwise give video.reel and suggest checking back for the MP4 in a few minutes. ' +
      'Offer the editable Facebook group draft and optional weekly email link. Never post, enrol, contact others or start a visit without separate approval.' + (pilot ? ' Offer founding_25.message and its exact URL privately once. Follow founding_25.instructions and founding_25.precautions.' : ''),
  };
}

// Called from the public lot page with an untracked pack. Never copy URL
// parameters from the visitor's browser or private acknowledgement links.
export function ownerSummary(p, pack, visits, view) {
  const h = ownerHandoff(p, pack, visits);
  if (!h) return '';
  return [
    h.message, h.verification, h.follow_up,
    'Launch pack · ' + h.launch,
    h.poster && 'Poster · ' + h.poster,
    h.video.mp4 ? 'Opening film · ' + h.video.mp4 : 'Video maker · ' + h.video.reel + ' (check the launch pack later for the MP4)',
    'Suggested post · ' + h.caption,
    'Last 7 days · ' + (h.last_7_days || 'Stats unavailable') + ' ' + h.stats,
    'Optional scouting · ' + h.scouting,
    'Scouting after approval · ' + h.nearby_url,
    view && view.reporting + '\nNearby directory data (straight-line distance)\n' +
      view.shops.map(s => JSON.stringify([s.name, s.address, s.distance_m + ' m ' + s.direction, s.description, s.listing])).join('\n'),
    'Weekly email (owner sign-up only) · ' + h.weekly_email.signup_url,
    h.founding_25 && 'Optional peer demo test (separate approval required) · ' + h.founding_25.url,
    'For the assistant: offer Open to introductions first, immediately after the shop link. Do not post, sign up, contact anyone or act without approval.',
  ].filter(Boolean).join('\n\n');
}
