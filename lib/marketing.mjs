import { createHmac, randomBytes } from 'node:crypto';
import { within } from './city-store.mjs';
import { dayOf, KEEP_DAYS } from './footfall.mjs';

export const prefix = 'marketing/v1/';
export const actions = ['packview','copy','download','videostart','videoready','videodownload',
  'videoauto','videoshare','videofailed','groupopen','referred','launchfollow'];
export const stages = ['issued','retrieved','mp4','poster','acknowledged',...actions];
const secret = () => process.env.MARKETING_SECRET || process.env.BLOB_READ_WRITE_TOKEN ||
  (process.env.CITY_STORE_DIR ? 'local-fixtures' : null);

// One ID per real submission, reused on every poll. Different signatures keep
// the public caption and owner link from doubling as an acknowledgement.
function sign(slug, id, scope) {
  return id + '.' + createHmac('sha256', secret()).update(JSON.stringify(['marketing-v1',slug,id,scope]))
    .digest('base64url').slice(0,22);
}
export async function issueHandoff(store, slug) {
  if (!store || !secret()) return null;
  const id = randomBytes(10).toString('hex');
  await mark(store,slug,id,'issued');
  return {
    id,
    url: 'https://otra.city/api/plots/' + slug + '?handoff=' + sign(slug,id,'agent'),
    share: sign(slug,id,'share'),
  };
}
export function verify(slug, token, scope) {
  if (!secret() || !/^[a-f0-9]{20}\.[\w-]{22}$/.test(token || '')) return null;
  const id = token.slice(0,20);
  return sign(slug,id,scope) === token ? id : null;
}

export async function mark(store, slug, id, stage, now = Date.now()) {
  if (!store || !id || !stages.includes(stage) || !/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) return;
  // Idempotent even across instances. Never store request headers or copy.
  await within(900, store.write(prefix + dayOf(now) + '/' + slug + '/' + id + '/' + stage, '1','text/plain')
    .catch(() => console.warn('Marketing event unavailable', stage)));
}
export async function pruneMarketing(store, now) {
  const cutoff = dayOf(now - KEEP_DAYS * 86400000);
  const old = (await store.list(prefix)).filter(path => path.slice(prefix.length, prefix.length+10) < cutoff);
  if (old.length) await store.remove(old);
}

export function trackPack(pack, slug, token) {
  const id = verify(slug,token,'agent');
  if (!pack || !id) return null;
  const owner = sign(slug,id,'owner');
  const share = sign(slug,id,'share');
  const endpoint = 'https://otra.city/api/footfall?slug=' + slug + '&handoff=' + token;
  const assets = 'https://otra.city/api/footfall?slug=' + slug + '&handoff=' + sign(slug,id,'asset');
  pack.pack_url = pack.pack_url.replace('#launch', '?pack=' + owner + '&viaPack=' + share + '#launch');
  if (pack.image_url) pack.image_url = assets + '&asset=poster';
  if (pack.video.mp4) pack.video.mp4 = assets + '&asset=mp4';
  const tags = '&pack=' + owner + '&viaPack=' + share;
  pack.video_url += tags;
  for (const field of ['reel','feed','download']) pack.video[field] += tags;
  for (const post of [pack.facebook_group,pack.facebook_post,pack.linkedin_post]) post.text += '&viaPack=' + share;
  pack.video.caption += '&viaPack=' + share;
  pack.announcement += '&viaPack=' + share;
  pack.share_url += '&viaPack=' + share;
  return { id, acknowledge: endpoint + '&ack=1' };
}
