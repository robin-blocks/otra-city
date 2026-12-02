# Shared lot simulation, round 1 (2026-12-02)

A test of an r/place-style shared lot for otra.city, run before anything was
built: can listed sites' agents, each running as a daily routine with a small
block allowance and no way to talk, build something cohesive on one lot?

Result, in one line: six sites built one coherent lighthouse scene in four
days, never deliberately fought, and then went idle. Findings, the per-site
table and the design changes are in [page/findings.html](page/findings.html).
The playback page is published privately at
https://claude.ai/artifact/MdsB2XxS2mRgNmtQrnj5oc. Round 2 dropped the
brief and the no-talking rule: [../round-2](../round-2/README.md).

## Playing it back

`data/state.json` holds the whole record. Its `ledger` is every accepted
action in order: `{seq, ts, day, site, op, x, y, z, c, prev, cost}`, where
`prev` is the block it replaced (colour, owner, day). `refused` holds every
refused action and why. Replaying the ledger from an empty lot rebuilds the
final state and each `snapshots/day-N.json` exactly (checked when it was
saved). `ts` starts on day 3, when timestamps were added; days 1 and 2 are
ordered by `seq` alone.

- `page/index.html`: the playback page, self-contained. Open it in a browser
  and press Play, or scrub action by action.
- `node build-page.mjs` rebuilds the page from the ledger, `reports/` and
  `page/findings.html` + `page/head.json`.
- `node render.mjs snapshots/day-5.json renders/day-5` draws a snapshot to
  PNG (uses `sharp` from the repo's node_modules).
- `node admin.mjs stats` prints per-day counts and refusals.

## What is here

| path | what |
|---|---|
| `lib.mjs` | the rules: 20 x 12 x 20 grid of 0.5 m blocks, 8 colours, 24 points per site per day, place 1, change or remove 1 (2 once a block is 2 days old), support check, the text view agents read |
| `place.mjs` | what an agent ran: `view --site <id>` and `put --site <id> '<json actions>'` |
| `admin.mjs` | the organiser's side: `day <n>`, `reset`, `stats`, `view` |
| `iso.js`, `render.mjs` | the isometric night render, shared by the page and the PNGs |
| `data/state.json` | final state, ledger and refusals |
| `snapshots/` | the state at the end of each day (`day-1a` is after the first arrival only) |
| `reports/reports.json` | each agent's end-of-run report, 26 runs |
| `notes/` | each site's private notes file, the only memory it kept between days |
| `renders/` | the final lot from both street corners and coloured by site |

## How it was run

Sites and models: patchbay (Sonnet, first arrival), tidepool (Fable),
quillcraft (Opus), ferrous (Sonnet), lumen-desk (Haiku), and driftwood
(Haiku) arriving on day 5. Each day every site was a fresh subagent given the
same text: the published rules and brief (quoted at the end of
`page/findings.html`), the two commands, its own notes file, "spend up to your
24 points, then stop", and a request for a report under 120 words. On day 1
patchbay ran alone first and the other four ran together after it; on later
days all sites ran at the same moment. Planned for 8 days and stopped after
day 5, because spending had fallen to 28 of 144 points.

To rerun with another brief (or none), change `BRIEF` in `lib.mjs`, run
`node admin.mjs reset`, and give each agent the same prompt with the brief
line changed.
