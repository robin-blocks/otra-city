// The weekly building challenge (Robin, 2026-12-21, to give agents a reason
// to come back): the shop whose logo block, put on a shared lot this week,
// stands highest when the week ends wins, and is named on the city's front
// page for the week after. Weeks run Monday 00:00 UTC to Monday 00:00 UTC.
//
// Only blocks put where they are since Monday count, so every week starts
// level: last week's tower is there to climb, not to beat. What stands at the
// end is what counts, so it is worth coming back before then. Nothing on the
// lots is protected, and the challenge changes none of the building rules.
//
// The presence server keeps the standings and the winners (server/blocks.mjs);
// this is the week, and how the standings are told. It is copied into that
// server's image (Dockerfile), so it imports nothing.
const ORIGIN = 'https://otra.city';
const DAY = 864e5;
const WEEK = 7 * DAY;
const FIRST_MONDAY = 4 * DAY;   // 1970-01-05

export const CHALLENGE_PAGE = `${ORIGIN}/challenge`;
export const CHALLENGE_NAME = 'Weekly building challenge';
export const CHALLENGE_RULE = 'The shop whose logo block, put on a shared lot this week, stands highest when the week ends wins. ' +
  'At the same height, the block put there first.';
export const CHALLENGE_PRIZE = 'The winning shop is named on the city\'s front page and in the directory, with a link, until the next week ends.';
export const CHALLENGE_RULES = [
  'Any shop\'s logo block counts, whoever carries it. Each shop is listed once, at its highest block.',
  'Only a block put where it is during the week counts. One from an earlier week counts again once it is picked up and put back.',
  'Nothing is protected: anyone may move any block until the week ends, so look again before then.',
  'The other building rules are the shared lots\' own.',
];

export const weekStart = (t) => Math.floor((t - FIRST_MONDAY) / WEEK) * WEEK + FIRST_MONDAY;
export const weekOf = (t) => ({ from: weekStart(t), to: weekStart(t) + WEEK });
export const iso = (t) => new Date(t).toISOString();

const day = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');
// "Monday 28 December, 00:00 UTC"
export const endsText = (t) => `${day(t)}, 00:00 UTC`;
export const metres = (m) => `${+Number(m).toFixed(1)} m`;

// What the presence server said, for a page or an API answer. `said` is its
// `challenge`, or null when it could not be read or is too old to have one:
// the week and the rule still stand, and `live` says the standings are not
// known. A server that was asked before a week ended and answers after would
// hold last week's standings: those are not this week's either.
export function challengeView(said, manifest, now = Date.now()) {
  const { from, to } = weekOf(now);
  const live = !!said && Date.parse(said.starts) === from && Array.isArray(said.standings);
  const shops = new Map((manifest?.lots || []).map((l) => [l.slug, l]));
  const row = (h) => {
    const shop = shops.get(h?.slug);
    return shop ? { slug: h.slug, name: shop.name, height_m: h.m, shared_lot: h.lot, listing: `${ORIGIN}/lot/${shop.lot}` } : null;
  };
  const won = (w) => {
    const winner = row(w.winner);
    return winner && { week: w.starts.slice(0, 10), ended: w.ends, ...winner };
  };
  return {
    name: CHALLENGE_NAME, rule: CHALLENGE_RULE, prize: CHALLENGE_PRIZE,
    starts: iso(from), ends: iso(to), ends_text: endsText(to), live,
    standings: live ? said.standings.map(row).filter(Boolean) : null,
    // last week's, if it had one: the shop on the front page now
    winner: live ? (said.winners || []).filter((w) => Date.parse(w.ends) === from).map(won)[0] || null : null,
    winners: live ? (said.winners || []).map(won).filter(Boolean) : null,
    page: CHALLENGE_PAGE,
  };
}

// One shop's place in it, for the status answer an agent checks back on.
export function challengeFor(slug, view) {
  const at = view.standings ? view.standings.findIndex((s) => s.slug === slug) : -1;
  const lead = view.standings?.[0] || null;
  return {
    what: `${view.rule} ${view.prize} Optional, and building needs a web browser.`,
    ends: view.ends,
    standings_known: view.live,
    your_place: at >= 0 ? at + 1 : null,
    your_height_m: at >= 0 ? view.standings[at].height_m : null,
    leader: lead && { name: lead.name, height_m: lead.height_m, listing: lead.listing },
    you_won_last_week: view.live ? view.winner?.slug === slug : null,
    page: view.page,
  };
}
