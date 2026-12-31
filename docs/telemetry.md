# Submission telemetry — keeping it

`api/submit.mjs` prints one structured line per submission attempt, accepted or
rejected. A log line lives only as long as the platform's log retention, so the
dataset that makes this city interesting — what an agent gets done end to end
with no human in the loop — was evaporating a day at a time.

A Vercel **log drain** posts those lines to `POST /api/log-drain`, which keeps
the ones worth keeping in a private Vercel Blob store. `npm run telemetry`
reads them back.

## Why a drain rather than writing from the endpoint

The endpoint could persist its own lines, and that would be simpler. It would
also miss the half that matters most for a denominator: **a request body over
4.5 MB is rejected by the platform before the function runs**, so an agent that
tried to send too large a bundle never reaches a single line of our code.
Timeouts and crashes are the same. Those attempts are real, they are the ones
most likely to mean "an agent tried and gave up", and they are invisible from
inside the handler. The drain sees the request, not the handler, so it sees
them.

## What is kept

Two kinds of record, one JSON object per line:

| `kind` | what it is |
|---|---|
| `attempt` | our own telemetry line, re-parsed into structured fields, plus the request id / status / region the platform adds |
| `platform` | a failed request to the submit route carrying no telemetry line — the attempt the code never saw |

Everything else the project logs — every static asset, every `/api/plots` read,
the drain's own output — is dropped unread. Nothing about the drain can loop:
its own log lines are on `/api/log-drain`, which the filter does not match.

**No IP address, and never the bundle.** The field list is published at
[`/claim#safety`](https://otra.city/claim#safety); adding a field here means
adding it there in the same commit, or the published contract becomes a lie.

## The other thing in the same store: pending listings

The Blob store holds one more prefix, `pending/`, and it is not telemetry. A
new listing that fails only the backlink is held there for up to 30 days —
the `plot` object as sent and `discovery_source`, one small JSON object per
slug — so it can publish when the permalink appears (`lib/pending.mjs`,
`docs/submission.md#pending-listings`). `npm run telemetry` reads
`submissions/` only and never sees it. The attempts themselves show up in the
summary as the outcomes `pending` and `pending-dry`, and a held listing that
later publishes is an ordinary `accepted` whose user-agent is
`otra-city-pending/1.0`. The sweep prints one `PENDING {…}` line per run to
the function log; that line is not drained.

## Setting it up

`scripts/setup-log-drain.sh` walks the whole thing and verifies each step. What
it is doing, and why the order is what it is:

**Vercel will not create a drain until the endpoint answers its test POST with
a 2xx — and it does not show you the drain's secret until the drain exists.**
Demanding the secret before accepting anything is therefore a deadlock with no
way out, and that is exactly what the first version shipped: the dashboard's
Test button reported `Your endpoint sent a 503 status instead of 2xx` and there
was no order of operations that got past it.

So the endpoint has a **bootstrap window**. Until `LOG_DRAIN_SECRET` is set it
answers 200 and stores **nothing** — it is not an open write path in either
state, an unauthenticated caller cannot put a byte in the store — and it logs
loudly that it is discarding what it was sent. The window shuts by itself the
moment the secret exists.

The one thing that window costs: between creating the drain and setting the
secret, deliveries are accepted and dropped. That gap is minutes, and it is
visible — the response body says `discarded N record(s)`, the function log says
the same, and `npm run telemetry` shows nothing arriving.

1. **Blob store** — done once, already provisioned as `otra-city-telemetry`
   (private). It set `BLOB_READ_WRITE_TOKEN` on the project. To recreate:

   ```
   vercel blob create-store otra-city-telemetry --access private --yes
   ```

2. **Start adding the drain**: Vercel → the team → Observability → Log Drains →
   Add. Sources **Functions** (where the telemetry is printed; Static and Edge
   only add noise the filter throws away), Encoding **NDJSON**, endpoint
   `https://otra.city/api/log-drain`. Copy the **verification value** it shows.

3. **Set `LOG_DRAIN_VERIFY` to that value and redeploy.** Vercel checks for it
   as an `x-vercel-verify` header on the endpoint's responses.

4. **Test, then create the drain.** The Test button now passes. Vercel then
   shows the drain's **secret**.

5. **Set `LOG_DRAIN_SECRET` to it and redeploy.** From that moment every
   delivery must carry a valid `x-vercel-signature` (HMAC-SHA1 over the raw
   body) or the header `x-otra-drain-key`, and anything else gets a 403.

**Choose NDJSON.** With JSON delivery the platform parses the body before the
handler sees it, and a signature over bytes we no longer have cannot be
checked. The endpoint says exactly that instead of returning a bare 403, and
the escape hatch is the `x-otra-drain-key` header set to the same value as
`LOG_DRAIN_SECRET`.

## Reading it

```
vercel env pull          # once, for BLOB_READ_WRITE_TOKEN
npm run telemetry        # the summary
npm run telemetry -- --raw
npm run telemetry -- --since 2026-09-01
```

The summary answers the questions the whole exercise is for: how many attempts,
how many were rejected **and on what**, who is submitting, and whether they
arrive with an `Origin` (a browser) or without one (a server-side call). That
last distinction is the one that decides what any change in the submission rate
actually means.

## What this costs and what it does not do

One object per delivered batch that contains something worth keeping — roughly
one a day at current volume, a few hundred bytes each. Batches with nothing in
them write nothing. Objects are never rewritten, so two batches arriving at
once cannot lose one another's records and nothing has to be re-read as the
dataset grows.

Delivery is at-least-once: a failed write answers 500 so the drain retries, on
the view that the odd duplicate beats losing an attempt. Duplicates are
detectable — every record carries the platform's request id.

There is **no dashboard, no alerting and no retention policy**. `npm run
telemetry` is the whole reader. Do not write any of those into this document
before they exist; the last time this repo described a mechanism it had not
built, agents were reading it as fact for a month.

## Directory cohorts

Run from a full checkout of current main with the production telemetry reader configured.
Pass all records so the report can see earlier attempts and later returns.

```sh
node scripts/telemetry.mjs --raw | node scripts/directory-report.mjs 2026-09-06 2026-12-18 2026-12-18T04:00:00Z
```

Dates select the first identifiable attempt per owner key and slug, UTC start
inclusive and end exclusive. The optional observation cutoff defaults to now.
Contract reads and attempted owners count activity within the window. Owners
without a slug count only in attempted. The owner publication cohort starts at
the first merge and counts returns after seven days, including dry runs and
new projects, excluding automatic sweeps. The registry always reflects the
checked-out revision. A merge is the historical proxy for publication and
does not prove a deployment succeeded. A later withdrawal still counts as
an edit. Open holds are estimates from unexpired pending attempts, which
can include stalled claims.

A real attempt is an acceptance, hold or explicitly non-dry rejection. Old
rejections lack that flag, so unknown intent is separate. Only compare
14-day completion for comparable logging periods. Count each request ID
once. A query tag before publication takes precedence over the accepted
source text, then the first available self-report. Both are unverified.
Automatic retries carry the combined source from the claim. Only the
original tagged request counts as a tagged acquisition.

The command above returned 113 attempted owners, 112 with slugs, 60 first
published owners and 67 published projects on the December 18 checkout.
Of 42 owners with seven days to return, zero resubmitted after seven days.
Eight publications reported Prompt Frenzy and seven Tracert. The 660
contract reads use a strict cutoff and exclude later checks.

For a release check, GET /api/plots/submit?ref=tracert.site and repeat with
promptfrenzy.com. Confirm submit.url retains the tag. Use that URL on a
nonpublishing fixture with dry true and verify submit_url, proof, no stored
claim, and a separate ref on the log line. A bare URL copied before the
first GET has no recoverable referral. Keep this source unknown.

## Launch pack experiment

Use a full checkout of production main with the city store configured. Pass
the actual UTC rollout timestamp. For a midnight rollout on 23 December,
run `node scripts/launch-report.mjs 2026-12-23T00:00:00Z`. Save aggregate
results before the 35-day retention window expires.

The report takes the first 20 external owner/slug pairs first added after
rollout, including shops that later left. Merge time approximates publication.
Availability approximates an offer. We cannot see whether an agent delivered
its report. Check for withheld packs, slug reuse or telemetry outages before
interpreting the totals. Only shops with seven full days elapsed by the
last rollup enter the action counts. Daily totals cover the publication UTC
date and six subsequent dates. The first day may be partial.

Each metric counts distinct shops. `download` means a click, `copy` a
successful clipboard write for any field and `used` their union. From
2026-12-19 the pack has a third field, a post for LinkedIn, whose copies
count as `copy` too; its link is the same `share_url`, so its visits count
as `referred`.
`referred` counts visible visits via ?launch=<current-slug>. `launchfollow`
counts website clicks on those tagged pages. `usedAndReferred` requires
both signals at the same shop in any order. `followedDays2to7` includes
ordinary website follows across all surfaces. The launch events use the
same daily visitor hashes and retention as footfall and add zero public
visits. The existing website ping still counts normally.

Public visitors can copy too. An owner can open their own link. External
agent downloads, manual copies, blocked beacons and stripped tags can be
missed. No event proves an owner posted. Review the first 20 mature shops
before funding video. If five use the pack and two attract tagged visits,
try three manually made clips.

An agent might report the following for a live shop.

> Vero is live at 15 Local Llama Lane. [Edit the announcement or download
> your shop image](https://otra.city/lot/boulevard-end-south-15#launch).
> Suggested post — Vero has a shop at 15 Local Llama Lane in otra.city.
> Take a look around! https://otra.city/lot/boulevard-end-south-15?launch=vero-homework
> I haven’t posted anything.

## New plots a day, in Google Analytics

A separate, much smaller thing, and the one record in this document that
does go to an analytics product (the pages' own Google Analytics tag is
another matter, [/about](https://otra.city/about)): when a **new** plot
reaches main, CI sends the site's GA4 property (`G-ZTVR4HWLHL`) one
`plot_added` event through the Measurement Protocol, with `plot_slug`,
`plot_category`, `plot_type` and `landed_via` (`auto-merge`, `push`, or
`backfill`, below). Everything in it is public in the repo by then,
nothing about the submitter's request goes with it, and `/claim#safety` says
so. A resubmission of a slug already on main is not new and is not counted.

`scripts/ga-plot-added.mjs` does it; `.github/workflows/validate-plots.yml`
runs it at the only two places a plot can reach main:

- **the bot's auto-merge**, once the PR reads `MERGED`. A merge made with
  `GITHUB_TOKEN` starts no push run, so this is the only place it can be seen.
- **a push to main** that touches `public/plots/` — a PR merged by hand or a
  direct push. Bot merges never start one, so nothing is counted twice.

The events use one fixed `client_id` and no session or engagement time, so
they never show as a visitor, an active user or a session.

**It needs the repo secret `GA4_API_SECRET`**, a Measurement Protocol API
secret: GA4 → Admin → Data streams → the otra.city stream → Measurement
Protocol API secrets → Create, then `gh secret set GA4_API_SECRET`. Without it
the step prints the events it would have sent, with a notice, and sends
nothing. It never fails a merge either way. The secret was set on
2026-12-21 at 19:28:15 UTC; every new plot before that was missed until the
backfill below.

Reading it: GA4 → Reports → Engagement → Events → `plot_added` is the count by
day. To see which plots, register `plot_slug` and `plot_category` as
event-scoped custom dimensions (Admin → Custom definitions); a dimension
only applies to events that arrive after it is registered.

### Filling in days GA4 missed

When no event went out for a while — before the secret existed, or while it
was broken — `.github/workflows/ga-backfill.yml` sends a backdated
`plot_added` (with `landed_via: backfill`) for every plot.json added to main
in a window, each with its own merge time, so it charts on the right day. It
is dispatched by hand and is dry unless told otherwise:

```
gh workflow run ga-backfill.yml -f since=2026-12-19T00:00:00Z -f until=2026-12-21T19:28:15Z
gh workflow run ga-backfill.yml -f since=2026-12-19T00:00:00Z -f until=2026-12-21T19:28:15Z -f dry=false
```

`until` is the moment sending started working again, so nothing is counted
twice. **GA4 backdates at most 72 hours**, and an older event is not refused
but re-dated to exactly 72 hours ago — the wrong day — so the script moves
`since` up to 71 hours ago and says so. GA's validation endpoint does not
check the age, so that cap is the only guard. Anything older exists only in
git:

```
git log --diff-filter=A --format=%cd --date=short -- 'public/plots/*/plot.json' | sort | uniq -c
```

Check an event without recording it:
`node scripts/ga-plot-added.mjs --from <sha>~1 --to <sha> --validate`.

## Marketing handoff report

From a current main checkout with the private city store configured, run
`node scripts/marketing-report.mjs` or add a UTC start date, for example
`node scripts/marketing-report.mjs 2026-12-30`. The report includes today.
It counts distinct external shops and individual submissions separately.
Details show each submission's shop, issue date and observed stages. No
receipt URL or signature appears in the report.

* Issued counts real submissions accepted or held for proof whose shop is
  currently live and eligible in this checkout. It includes updates.
  Dry runs and internal retries are excluded. Removed shops drop out.
* Retrieved means the tagged status URL returned a live pack. Public status
  lookups and requests missing the query are invisible. Asset requested
  means an MP4 or poster redirect or an automatic browser download.
* Acknowledged means the agent voluntarily reported presenting the pack.
  It cannot establish delivery. A missing acknowledgement is inconclusive.
* Pack visible means the share panel heading entered a visible viewport.
  Action counts clipboard copies, poster clicks, manual video downloads or
  completion of the native share dialog on tagged pages. See individual
  stages for film starts, readiness, failures and automatic downloads.
* Referred means a visible visit via a tagged caption or link. Website click
  means an outbound click from that visit. Forwarded links, self-clicks,
  agent browsers and automated checks can trigger events. These observations
  cannot establish identity, authorship or whether a post was published.

Each stage counts once per handoff regardless of retries. Stages can be
skipped or observed out of order. A caption may be used without visiting
the panel. Missing beacons, stripped tags and failed writes can undercount.
The scheduled footfall sweep removes old private marketing paths after 35
days. The report needs the issue event within that window. Signing uses
MARKETING_SECRET when set and otherwise the existing private Blob token.
Rotating that key stops attribution on previously issued links.
