# Mobile onboarding and agent referrals

The mobile front door at / shows the introduction until the visitor takes an action or dismisses it. Reopen it through Menu → How it works. Explicit map links, walks, embeds, desktop and personalised links keep their own entry points. The count uses the same eligible shops as discovery. The prompt generator on /claim works on desktop too. It preserves referral labels, prefers a requested vacant lot, and reads the existing submission contract. Website input stays in the browser until the visitor hands it off.

## Check locally

- Run `npm run api:check` for the contract, local submissions and funnel fixtures.
- Run `node scripts/onboarding-check.mjs` with Chrome installed. Screenshots go into ignored qa-out/onboarding/. The test simulates clipboard success and failure. It never sends a real submission.
- Before release on phones, check Safari and Chrome, translated labels, reduced viewport height with the keyboard open, native sharing, Back and a real agent dry run. The preview only loads its film on demand.
- Ask five first-time visitors what a shop represents and how they would list their project. Record unaided task completion separately from analytics.

## Private reporting

On up-to-date main with private city store access, run `node scripts/onboarding-report.mjs YYYY-MM-DD` using the UTC rollout date within the last 35 days. Omit the date for the retained window. A private fixture store can use CITY_STORE_DIR. The command prints counts only.

A journey is a random per-tab code reused for up to a day. Browser steps send no URL or prompt contents. The code in the agent guide travels into submit.url and retries. Only the submission handler writes validation, pending and submission events. Issued handoff IDs join to the existing launch metrics. The footfall rollup prunes the same daily marketing partitions. No new function or secret is required.

- Compare mobileWelcome.shop_opened and mobileWelcome.listing_started to mobileWelcome.onboarding_viewed. These overlap. The menu can reopen the introduction.
- Compare all.agent_prompt_copied to all.listing_started. The former means the clipboard API succeeded. A share-sheet return is separate. Neither establishes delivery or publication.
- Inspect copied.proof_needed, validation_failed and listing_validated. A single journey can encounter all three. submitted means accepted for publication. pending is a hold.
- listing_published requires a linked handoff plus a first listing date in the current registry on or after submission. Updates are excluded. The registry can lag, and withdrawn shops can disappear. sevenDayCopyToPublication uses the first copy UTC date and the six following dates, excluding immature journeys. A null rate means no mature denominator.
- live_status_read, pack_visible and pack_action describe signed-link activity. Forwarding, blocked telemetry, lost query tags and repeat visitors limit attribution. These are observations, not identity checks. Copying captions, requesting downloads or completing native sharing does not prove a public post.
- Keep `node scripts/marketing-report.mjs` for agent-first submissions and `node scripts/handoff-report.mjs ROLLOUT_ISO` for confirmed weekly opt-ins. A weekly confirmation verifies access to an inbox, not ownership or interest in a collaboration. Use the separate pilot record for confirmed collaborations and voluntary returns.
