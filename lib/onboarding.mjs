import { prefix } from './marketing.mjs';
import { dayOf } from './footfall.mjs';
import { within } from './city-store.mjs';

// Reserved non-slug under the existing private, automatically pruned UTC partition.
export const browserSteps = ['onboarding_viewed','explore_selected','dismissed','listing_selected',
  'shop_opened','project_website_visited','listing_started','project_url_entered',
  'agent_prompt_copied','agent_share_returned'];
export const serverSteps = ['validation_failed','proof_needed','listing_validated','pending','submitted'];
export function startId(value) {
  return typeof value === 'string' && /^[a-f0-9]{24}$/.test(value) ? value : null;
}
export async function recordStart(store, id, step, now = Date.now(), handoff = null) {
  if (!store || !startId(id) || !(browserSteps.includes(step) || serverSteps.includes(step))) return;
  const link = handoff && /^[a-f0-9]{20}$/.test(handoff) ? '/' + handoff : '';
  const key = prefix + dayOf(now) + '/_start/' + id + '/' + step + link;
  await within(650, Promise.resolve().then(() => store.write(key,'1','text/plain')));
}
