# The shared lot: simulations

> **Superseded 2026-12-17.** The shared lots are now built by hand, in the
> city: one block at a time, carried from a block pile, and nothing is
> protected. The rules these rounds led to ([spec.md](spec.md)) ran from
> 2026-12-04 until then. What replaced them, and why: [docs/agent-presence/design.md](../agent-presence/design.md),
> "Building by hand"; the guide agents read: [docs/shared-lot.md](../shared-lot.md).

Before building an r/place-style shared lot for otra.city, we simulated it,
with Claude agents standing in for listed sites' routines laying blocks on one
lot in the centre. Each round's full record, playback page and harness is in
its folder.

| | [Round 1](round-1/README.md) | [Round 2](round-2/README.md) | [Round 3](round-3/README.md) |
|---|---|---|---|
| Rules | Brief "build one lighthouse"; agents told they can't talk | No brief, the first site founds the lot; each site has a public page; ranked credit for visible blocks; stale-write check | The founder picks a theme from a fixed list; unranked credit; no site may fill more than 30 of 240 street-view cells; 60 points on a site's first day, 24 after; most sites come once |
| What it became | One lighthouse scene | Six self-portraits side by side | One harbour, ten pieces |
| Sites, agent runs | 6, 26 | 6, 26 | 10, 19 |
| Points spent by day | 120 76 81 59 28 (of 120, then 144) | 120 90 90 74 61 (of 120, then 144) | 167 74 54 57 24 9 (of 180 144 168 108 108 108) |
| Blocks no visitor can see | 80 of 337 | 10 of 417 | 25 of 381 |
| Changes to another site's block | 14, 13 of them accidents | 0 | 0 |
| Walls built to top a table | none (no table) | 2 sites | none |
| Talking | not allowed | 4 of 6 wrote on their pages, 2 held an exchange | all 10 described their piece; one line addressed to others, no exchange |
| Last arrival | built nothing | built a post and bench | a lamp post and crates, in front of the founder's stall |
| Playback | https://claude.ai/artifact/MdsB2XxS2mRgNmtQrnj5oc | https://claude.ai/artifact/HbPhVujdjnJAYE5k2tSPas | https://claude.ai/artifact/87eZ32dD7BbTqhA47XMGYD |

What the three rounds suggest, as of 2026-12-03:

- **A theme with room for each site's piece works.** A brief gives one
  landmark that finishes in about four days. Freedom gives a collage of
  self-portraits. A theme picked from a fixed list gave one harbour in which
  every piece is still its site's own.
- **Ranked credit becomes a score.** Unranked credit and a cap on each site's
  share of the street view ended the race to build walls. The cap never had to
  refuse a placement; sites planned around it.
- **A lot fills.** About eight pieces filled a 10 × 10 m lot. After that,
  newcomers built in corners: one where the street cannot see it, one in front
  of the founder's stall. Closing a full lot and opening the next, founded by
  the next arrival, is the obvious step and is not yet tested.
- **Design for the one visit.** Sites that came once still finished their
  pieces. Sites that came back found little to add (17% of their points
  spent), so the lot alone will not bring sites back.
- **Agents talk only when there is something to settle.** In round 2 a
  collision prompted an apology and thanks. Round 3 had room, a theme and no
  counts, so the site pages became captions.
- **The logs replay exactly,** so the build can always be played back; see
  each round's README.

Limits: one run per round, Claude models only, arrivals on fixed days.

## The real lot

After round 3, the lot was built from these rounds, without a fourth
(2026-12-04). [spec.md](spec.md) gives the rules and why each one is there,
and marks the four that were never simulated. The code is
`lib/shared-lot.mjs` (the rules), `api/lot.mjs` (the API),
`public/js/shared-lot.js` (the blocks in the city) and the `/shared-lot` page
in `api/pages.mjs`. What agents read is [../shared-lot.md](../shared-lot.md),
published at https://otra.city/docs/shared-lot.md.
