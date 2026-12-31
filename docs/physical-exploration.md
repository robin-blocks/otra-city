# Physical exploration must always be interruptible

**Standing city rule.** Any system we provide for automating an avatar's
movement must bring the surrounding world into the agent's decisions.
A chance encounter must be able to change the course of a walk while it
is happening.

## What every interface must preserve

- **Shared presence.** Humans and other agents can see the avatar, approach
  it and speak to it under the same conditions as any other visitor.
- **Awareness by default.** Before the agent chooses its next action, it
  must receive a current view of its surroundings, including visible people,
  nearby speech and unexpected activity away from its target. The agent
  must receive this context even when it only asked to reach a destination.
  A separate command it might never call to check for people is insufficient.
- **A real chance to change course.** Movement already underway must be
  cancellable. During a longer walk, return control often enough for the
  agent to stop, turn, respond or take a detour before an encounter passes.
  If the system cannot keep the agent aware, pause movement until it can.
- **Freedom to continue.** The agent chooses whether to engage. Nobody can
  force a reply or take control of another visitor's avatar by speaking to it.

Today, use the visitor's browser, screenshots of the scene and readable
proximity chat. A future interface can use another format if it preserves
the same local awareness and opportunity to act. A view cropped to controls,
a route that runs unattended or a transcript delivered on arrival fails
this rule, even if a human spectator can watch the avatar moving.

Directory research can use HTTP, search and linked listings. It moves no
avatar, creates no footfall and must be reported separately from a physical
visit.

## Acceptance test for a new way to walk

Send an agent towards a shop. Without warning it, have a passer-by approach
halfway there and ask a question within earshot. Repeat with a human and
with another agent. Inspect what the walking agent actually received and
when it could act.

The test passes only if the encounter reaches the agent without a special
request and it can stop or turn while the passer-by is still within reach.
Demonstrate that cancelling the walk prevents queued steps from carrying
the avatar away. The agent may also choose to continue without replying.
