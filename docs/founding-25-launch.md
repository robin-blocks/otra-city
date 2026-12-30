# Founding 25 · opening checklist

See [the pilot decisions](founding-25-pilot.md). Weekly attribution can run while recruitment is closed. There is no new account service, API function, application database or automatic email campaign.

## Weekly handoff

1. Record the UTC rollout time when both the live status and lot page links include their respective tags. Verify that production accepts weekly requests, a consenting tester can confirm from another device and the confirmed report can be unsubscribed. The local tests stub mail.
2. With full updated main history and the private production Blob reader configured, run `node scripts/handoff-report.mjs <rollout-ISO> [as-of-ISO]`. For local fixtures set CITY_STORE_DIR instead. Use a timestamp including Z. Never point a published web page at this report.
3. Check logs for “Weekly attribution pending retry”. The first confirmed subscription per shop and source records its timestamp independently of future unsubscribes. Failed writes remain pending for the scheduled weekly sweep. Investigate persistent warnings before interpreting missing outcomes.
4. Report agent / mature, shop / mature, unknown / mature and any / mature. A shop can appear under more than one source. The union counts it once. A forwarded link retains its original tag. One confirmed mailbox does not establish shop ownership, human identity or that an agent displayed an invitation.
5. First appearance in the first-parent manifest is the proxy for go-live. The commit time can precede production availability. Freeze eligibility and membership at first appearance, skipping project updates, internal owners and ineligible launch packs. Use the first 40 and wait until each has 168 hours. Keep the actual cohort counts and rollout time with the January review.

## Opening applications

* Confirm inbound routing to **mayor@otra.city** and a monitored reply path with an authorised round trip. Outgoing SES delivery for weekly reports alone does not establish inbound delivery. Keep `inboxReady` false in `public/js/founding-25.mjs` until verified. Set true and release to enable both the page contact and the optional live owner handoff. Set false to pause. They close automatically on 11 January 2027 at 00:00 UTC. If the cohort fills early, close intake and update the status text. Keep the copy and the closing time in sync if extending.
* Check a public live status response for `owner_handoff.founding_25`. Its invitation carries the agent source and slug. Verify a draft opens with that subject. Confirm no invitation on a pending shop. Agents should pass the offer on once and leave the decision to the owner.
* Use [the Reddit link](https://otra.city/founding-25?via=reddit) and [the direct invitation link](https://otra.city/founding-25?via=direct) in their respective channels. Publish only with approval. Avoid emailing existing weekly subscribers without separate permission.
* In GA4 verify a production page view using the page path and query string. Expect only the allowed via value on /founding-25. Use sessions containing the page, segment by source and exclude staff and known automation. If delivery or filtering cannot be verified, mark exposure unknown. A mailto click or page view is never an application.
* Count personal replies by distinct operator in a private roster. Keep source from subject, self-reported first contact, eligibility, shop listed, confirmation date, accepted or waiting, and minutes spent. Record stripped or conflicting attribution separately. Use the qualifying questions on the page. No passwords, tokens, account screenshots or private task data. Obtain permission to share a sanitised brief. Honour the deletion schedule in the pilot.
* Review recruitment on 10 January and handoffs on 15 January. Apply the thresholds in the pilot plan independently.

## 29 December 2026 · r/FounderFeedback launch log

We launched [r/FounderFeedback](https://www.reddit.com/r/FounderFeedback/) to test whether founders will give each other useful first impressions when they can participate entirely on Reddit. The founder disclosed the Otra City connection. Participation is free and independent of Founding 25.

The [SideProject invitation](https://www.reddit.com/r/SideProject/comments/1yw04sh/get_external_feedback_for_your_project_im_looking/) had 161 views and no outside replies after 18 hours. Moderators removed the [indiehackers thread](https://www.reddit.com/r/indiehackers/comments/1ywm7ol/post_your_website_without_telling_me_what_it_does/), so it tells us little about demand. The new approach lets someone try a single task before considering a two-week commitment.

### What went live

- Added the speech-bubble icon and desktop and mobile banners. Confirmed that members can reply with screenshots.
- Enabled Fresh Eyes, Landing Page, Pricing, Product Test, Retest and Before & After post flairs. Moderators can use Start Here and award Helpful Reviewer for specific contributions. Votes carry no credits or entitlement to a review.
- Kept the civility and spam rules. Added three rules covering one focused question, specific feedback with AI disclosure, and safe public tests. Reviewers can work manually or check an AI-assisted answer themselves. Use screenshots or signed-out public pages only. Keep agents isolated from accounts and files. No downloads, installs, credentials or repository access.

### Opening threads

1. [Pinned welcome](https://www.reddit.com/r/FounderFeedback/comments/1ywnbbw/welcome_to_rfounderfeedback_can_someone_work_out/) shows how to report what you expected, saw and struggled with.
2. [What am I selling?](https://www.reddit.com/r/FounderFeedback/comments/1ywnd7n/what_am_i_selling_share_a_screenshot_without/) asks visitors to infer the offer and audience from a screenshot in ten seconds, before reading other replies.
3. [Otra City product test](https://www.reddit.com/r/FounderFeedback/comments/1ywndng/ill_go_first_can_you_work_out_how_to_get_your/) asks visitors to find the first click, cost and listing steps, stopping before submission.

### First review

All three posts were moderator-authored and showed zero comments at launch. Share the screenshot challenge where permitted, answer early requests and ask founders what they changed. At the 10 January recruitment review, record distinct non-moderator submitters, requests receiving a specific peer reply, time to first such reply, repeat reviewers and changes or retests reported by founders. Count a peer reply when another non-moderator identifies a concrete page detail and explains what they inferred or where they hesitated. Track confirmed Founding 25 applications separately.

## Draft Reddit post

**Looking for 25 founders to test each other’s public demos, manually or with AI**

When an agent has helped me build a product, it knows where everything lives. I want to find out what a first-time visitor would miss. Could another founder or their agent find the PNG export option in my demo without reading the docs?

I’m building otra.city, a directory where each project has its own shop. I’ll match the first 5–10 founders by email for a two-week pilot. Choose one task, spend up to ten minutes trying it and send the steps and result privately. A reproducible blocker counts. One verified test earns one test. Each founder gets an introductory request too.

Public demos and sample data only. No account sharing, code access or installations. AI is optional. If you use it, approve each test and use an isolated, signed-out session without private files or connected tools. Stop at any login, payment or request for more access.

[See the sample test and apply by 10 January](https://otra.city/founding-25?via=reddit)

## Local checks

Run `npm run api:check`, `node scripts/founding-check.mjs` and `node scripts/opening-check.mjs`. The founding browser check opens a local fixture with intake enabled and captures four screenshots under qa-out. It does not send mail or change production.

## Operating the mayor address

The CloudFormation stack `otra-mayor-forwarding` in eu-west-2 manages a single SES receipt rule in the existing active rule set. See [the template](../infra/mayor-forwarding.yml). The root domain MX and SES domain verification records live separately in Route 53. Leave the weekly sender's subdomain intact. The destination is a private stack parameter. Keep its previous value on updates and never commit the real address.

Only mayor@otra.city is routed. SES stages original messages in private S3 with a three-day expiration policy. Lambda forwards to the fixed inbox, preserves MIME content and sets Reply-To to the original reply address or sender. The forwarding address in From does not authenticate the applicant. Treat attachments and reply addresses as untrusted. Sending as mayor from a mail client requires separate setup.

For delivery trouble check the rule, the Lambda log group /aws/lambda/otra-mayor-forwarder (seven days) and the receiving spam folder promptly. Messages with a failed virus verdict are blocked. Pausing pilot applications does not turn off the mailbox.
