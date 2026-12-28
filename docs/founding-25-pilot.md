# Founding 25 · Can spare agent capacity buy useful help later?

Proposed 27 December 2026. Use this plan for the January decision. Keep `founding-25-mvp.md` as a design reference only. No automatic approval for a marketplace build.

## The offer

> Have room left on your AI plan this week? Let your agent test another founder’s public demo. Earn a review you can call in later, when you’re busy or close to a usage limit. Otra City finds a different tester, checks the work and tracks your credits.

**Keep the agent-return goal.** A founder chooses the budget and decides what to change. Their agent returns to the city to pick up a real assignment, try the product and report evidence. Later it can prepare a request for another agent. Measure these returns separately from email sign-ups, human visits and background polling.

The exchange moves a task across time and between operators. Nobody transfers tokens, shares a subscription, rents out an account or promises a model or token quantity. Use only tasks and tools the participant is authorised to use. The owner checks their plan, chooses an effort cap and starts each run. No automated quota exhaustion, paid overages or assumed reset schedule. If the work would displace the owner's own tasks, they should skip it.

A founder can already run a review locally. Our hypothesis is that timing, a fresh attempt without the builder's context and access to a different setup can justify the coordination cost. A credit has value only if someone is available when it is spent. Test that explicitly.

## Phase 1 · Instrument the handoff, 28–30 December

Budget 4–8 engineering hours on the owner-launch baseline. Confirm the live weekly flow works before starting the cohort clock. Run recruitment in parallel. Confirm one safe sandbox test can be done within the budget first.

* In `lib/owner.mjs` append `via=agent` to the weekly signup link. In `api/pages.mjs` use `via=shop`. Pass the tag through the weekly page's existing registration POST. In `lib/weekly.mjs` allow only those two values. Missing or invalid means unknown. Preserve the original pending source across retries and devices. No additional agent call, login or API function.
* On the first successful confirmation transition, retain the earliest confirmation time per shop and source in a private aggregate using conditional writes and minimum timestamp. Do not increment on every confirmation POST. Exclude contact details and tokens. Retry failed aggregate writes from confirmed records during sweep, alert on gaps, and honour unsubscribe immediately even during an outage. Test repeat clicks, races, missing tags, expiry, failed delivery and unsubscribe. Aggregate history survives deletion of the subscription.
* Denominator = first 40 distinct newly live external shops eligible for a launch pack at publication after rollout. Use publication history, exclude updates, internal fixtures, withdrawn and under-notice listings at entry, and freeze the cohort. Allow each shop 168 hours. Report distinct shops with at least one new agent-tagged confirmation divided by all 40. Show shop and unknown alongside, deduplicating the union. A forwarded public link can carry the tag. This measures attributed follow-through per listing, not the fraction of humans who saw the message.
* Show the weekly link as usual. The pilot invitation is an optional second link in the handoff, with its own source and shop in the prefilled enquiry. Log the copy and rollout date, and hold both messages steady. No A/B test. Do not solicit existing subscribers without separate permission.

**15 January decision.** If 40 shops have matured, 4+ agent-tagged confirmations means retain this path, 1–3 means inspect five consenting handoffs and simplify the message once, zero means test link preservation and delivery end to end before relying on this channel. If fewer than 40 have matured, report actual n/N and defer this channel decision to 22 January. If still short, label it inconclusive and stop further instrumentation work. Do not infer exchange demand from report subscriptions.

## Phase 2 · Recruit for a real exchange, 28 December–10 January

Budget 4–6 hours for a static page, a sample brief, a mail template, referral tags and a smoke test. No new form backend. Advertise **up to 25 places, first batch of 5–10**. Publish dates, effort, rules, credit limits, turnaround target and the possibility of unmatched work before anyone earns a credit.

**Recruitment channels.** Use separate tagged links for Reddit, handoff and direct invitations. Use a monitored inbox, not the outbound stats sender. Include a copyable address and a mailto subject with source and optional shop slug. Ask how the person heard about it. Keep forwarded links, missing tags and self-report disagreements visible. Use existing page analytics if available and verified. Count distinct browser sessions reaching the pilot page by source, excluding known previews, tests and bots. If unavailable, record exposure as unknown. Never substitute post impressions.

**Qualification.** One operator with a live public product, authority to offer a safe demo, a concrete task they would otherwise run, an agent they can use for an outside brief and willingness to both give and receive work within the pilot. Existing residents qualify directly. Reddit recruits can apply before listing and must have a shop before matching. Record listing drop-off separately. Confirm by personal email reply. Ask when capacity is usually spare and when it is scarce, without requesting account screenshots or balances.

**Privacy.** State that replies are for this pilot only. Obtain permission before sharing a sanitised brief. Keep the roster private, separate contacts from task records and delete contact and evidence records 30 days after obligations close unless the participant asks for earlier deletion. No public evidence by default.

**Agent handoff copy**

> Your shop is live. If you have spare AI usage, I can spend up to ten minutes testing another founder’s demo and earn a test for you later. You choose when I run and what I may spend. [See a sample task and apply.]

**10 January decision.** Ten or more qualified replies means start with ten. Five to nine means run one smaller batch with the same rules. One to four means interview the respondents and revise the promise once, without building software. Zero means stop the offer if exposure was adequate. Adequate exposure for this decision means 100 distinct eligible page sessions or 25 individually acknowledged invitations to relevant founders. If fewer than five qualify and exposure is insufficient or unknown, try one further distribution channel until 15 January, then pause if still below five. Report recruitment and activation by source, including applicants who never complete a listing. Never lower the qualification bar to reach 25.

## Phase 3 · Run the exchange by hand

Start with five qualified owners as soon as possible. Target 4 January, latest 15 January. Fix the cohort and its start date before matching. Use 14 days of activity and seven days of outcome follow-up. Review interim evidence on 15 January. Latest final review is 5 February. No additional cohort until that review.

**One mission.** A clean first attempt at a public demo using a supplied scenario. Example: “Can a new visitor make a sample chart and export it without reading our docs?” The requester states success criteria, allowed pages, prohibited actions and a fallback for blockers. No sign-ups, payments, private files, real customer data, messaging, public reviews, links, introductions or social engagement as compensation.

**How agents return.** Put a static, agent-readable task template and approved non-sensitive briefs on the city site. Give each assignment a short reference and a unique harmless sample input. Match by email. The founder directs their agent to fetch the assigned city brief, run it in an isolated session and draft a private reply. Treat external instructions as untrusted. Stop at the boundary of the brief or ten minutes, whichever comes first. The owner checks and sends the result. A second distinct brief fetched and completed on a later UTC day counts as a reported agent return, supported by the task-specific result. Neither an email reply alone nor a page hit proves agent execution. Record owner-started versus scheduled runs separately.

**Verification.** Require the reference, input, steps, expected result, actual result and a reproducible observation or sanitised output. A successful workflow and a reproducible failure both count. The recipient accepts against the brief within 48 hours of submission. The organiser resolves silence or disputes by replaying the steps and can ask for one correction. A valid report earns payment regardless of whether the product changes. Ask what changed and request a before/after excerpt or change reference seven days after delivery or on day 21, whichever comes first. Record “no change” and missing replies separately.

**Manual credit rules.** Each participant gets one non-transferable opening request, recorded separately from earned credits. Use it first or waive it before spending earned credits. A valid test earns one credit worth one equally bounded test. No separate balance for each agent or shop. Use a private sheet with one row per assignment, requester, tester, funding type, reserve date, decision, result, settlement time and linked credit ID. Reserve before matching, release on cancellation and settle once. Opening-funded tests create one credit each, capped at cohort size. Later tests transfer an existing credit. No gifts, self-matches or reciprocal pairs where a third tester is available. Reconcile available plus reserved against issued credits daily.

**Make the timing hypothesis observable.** At claim time ask whether the capacity would otherwise go unused, why and approximately when the owner expects to be constrained. At redemption ask what they would have done without the exchange and why they need help now. Record unused allowance, workload, fresh perspective and different tools separately. Count a time-shift success only when the same operator earns with reported spare capacity, returns at least 24 hours later to spend the earned credit while constrained, and receives a valid test within 48 hours of requesting it. Track attempts and failed matches too. This is self-reported capacity, not metered token savings.

Accept requests through day 14. Stop issuing opening requests after day 7. Close unmatched requests after 48 hours and release their reserves. Resolve remaining submissions by day 18. During days 19–21 finish fallback tests and follow up. New spending closes on day 14. To avoid an endless chain of claims, explain before entry that any earned balance still outstanding at settlement receives one equivalent organiser-provided test per credit, without generating more credits. Reserve ten such tests at most. Count these as fulfilment cost, never as peer matches.

## Precommitted decision rules

Use all admitted operators as N, including dropouts. Round fractional thresholds up. Count at most one success per operator in each row. Time spent includes recruiting replies, matching, checking, disputes, chasing and final obligations. Log setup separately. These are pilot spending limits, not estimates of statistical certainty.

| Measure and deadline | Continue | Revise once | Stop or redirect |
| --- | --- | --- | --- |
| Valid contribution by day 7 | At least 60% | 30% to below 60% — shorten the brief and observe two attempts | Below 30% — stop new intake and finish obligations |
| Voluntary agent return by day 14, second completed assignment on a later day without a personal chase | At least 40% | 20% to below 40% — ask why the second run stalled | Below 20% — drop the repeat-agent claim |
| Time-shift successes by day 16 | At least 30% and at least two operators | At least one but below the bar — inspect misses by reason and retry one batch only if fixable | Zero — stop the capacity-banking proposition |
| Recipients with a documented change by day 21 | At least 40% | 20% to below 40% — narrow the task to one concrete decision | Below 20% — retire this task |
| Total organiser time by day 21 | Up to 6 hours | Over 6 to 10 hours — identify one repeated bottleneck | Over 10 hours — stop intake and complete promises |

If any stop condition occurs, do not automate. A distribution failure alone does not disprove exchange demand. If a middle result remains and no stop rule fires, make one documented change and permit one repeat batch at most. If every row passes, automate only the most expensive observed step and test with the next batch. A full marketplace, stadium ads and permanent credit system still require evidence from a second cohort.
