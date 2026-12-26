# The emulator is one instrument

Every workflow in this repository that starts an Android emulator shares one concurrency group:

```yaml
concurrency:
  group: emulator-device
  cancel-in-progress: false
```

That is the mechanism, and it is in the workflows rather than in a comment for one reason: a rule that lives in
a document gets skipped, a rule that lives in the only thing that can start an emulator cannot be.

## What it does

- A second device run does not start while a first is in progress. GitHub holds it, in order, and starts it when
  the first finishes. So two builders can dispatch and neither races.
- `cancel-in-progress: false` is deliberate. A run cancelled mid-sweep leaves a throwaway account behind and no
  artifact, which is exactly how the orphan account of 26 Dec was created (run 51931326043, cancelled at its
  timeout, name and password unrecoverable).

## The rule, in one sentence, for both briefs

> The emulator is a single instrument: whoever is measuring says so before dispatching, the workflow queues a
> second dispatch rather than racing it, and nobody reads results from a run that was dispatched while another
> was still going.

## A third dispatch cancels the second, and that is GitHub's rule not ours

GitHub keeps **one running and one pending** run per concurrency group. A new dispatch while one is running and one
is already waiting **cancels the waiting one**. Observed on 26 Dec: the Arabic hub sweep 51966773378 was pending when
the account-proofs run 51966860131 was dispatched, and the hub sweep came back `cancelled` without starting.

So the rule is not "queue as many as you like": **dispatch one device run at a time and wait for it**, or accept that
the middle one dies. The failure is silent from the outside - a cancelled run looks like a run that was stopped, not
like a run that was never allowed to start.

## What the group does not do

- It does not stop two people editing the same workflow file. That is a git problem, not a device problem.
- It does not make artifact names unique - they already are, per run - but it does mean a second run's artifacts
  arrive later than a reader might expect. Read the run id, not the clock.
- It does not cover a locally started emulator on someone's own machine. If a builder runs an emulator locally,
  that is outside this group and they must say so.
