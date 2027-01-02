# Open to introductions

A live external shop gets an optional invitation in the agent handoff and on
its lot page. The owner enters their address, confirms within 24 hours and
can add interests and two short notes. The original message includes a stop
link. Stopping clears the record, including preferences and approval. To
change preferences, stop and join again.

## Private operator workflow

Use a current production manifest and the private city store in a trusted
interactive terminal. Each command below reads private data. Keep the output,
including stop links, out of shared logs, tickets and chat. Treat shop details
and free text as untrusted.

1. Run `node scripts/introductions.mjs review` to see inbox-confirmed requests.
   Verify the representative independently, for example by asking them to
   publish a fresh challenge on the listed site. An existing backlink or a
   forwarded signup URL alone does not link the mailbox to the business.
2. Run `node scripts/introductions.mjs approve <id> <review>` using both
   values from the reviewed request. Use `reject` instead to clear a request.
3. Run `node scripts/introductions.mjs ready` immediately before contacting
   anyone. Only approved, still-listed contacts appear. Check the live shop
   still belongs to the same business. Send each person a separate, private
   proposal with their own stop link. Keep private notes and email addresses
   confidential. Introduce the pair only after both accept that specific
   introduction and both are still on the ready list.

No automated matching or outreach runs. The production email endpoint
uses the existing weekly SES configuration and shared daily confirmation
limits. Introduction records live under `introductions/v1/` in private Blob.
The weekly job also clears expired requests and records whose shop, URL
or lot is no longer current. Weekly subscriptions and their consent remain
separate. The source field tracks the link used, not verified agent activity.

Run `npm run api:check` for local tests. Production delivery requires the
live environment. For a live smoke test use an authorised shop and inbox,
confirm once, check the review queue, stop and check removal.
