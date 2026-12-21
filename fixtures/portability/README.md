# Resource and event traces

[OpenIndustries #182](https://github.com/Mapped-Assembly/OpenIndustries/issues/182)
captures the legacy service's behavior for FormaRust #110, #114 and #115. A consumer
needs only `resource-events.json` and the case rules below. This is a logical test
fixture. The exporter has no connection to the integrated workspace.

## Reproduce the baseline

Run at the repository root with Node 24.24.0 and tsx 4.23.16. The pinned
`source.revision` identifies the OpenIndustries runtime and test helpers used by
the exporter. Keep that revision fixed when replaying against later branches.
When intentionally accepting a new baseline, review differences, update the pin
to the tested source commit and run the write command again.

```bash
npm ci
node --import tsx scripts/export-resource-events.mjs --write
node --import tsx --test tests/simulation/{resources,jobs,events,event-runtime,game-manufacturing,resource-events}.test.ts
```

Omit `--write` to emit JSON on stdout. The replay test in the standard simulation
suite captures two fresh processes with independent SQLite files, compares bytes
and checks the parsed result against the committed fixture. Run the test **before**
replacing the baseline when checking a proposed runtime change.

## Replay contract

Reset to each case's `opening`. Apply only `command` in array order. Compare the
entire projected `receipt` and `state` after every step, including rejected calls.
Compare numbers exactly, preserve array order and ignore JSON object key order.
Balance keys are `account_id/lot_id/resource_id` with implicit zero for absent
entries. Units come from `resources`. Account metadata covers the constraints
used by these cases. Each case uses the top-level rule and instance. Times are
integer milliseconds. Explicit command IDs replace random UUIDs at input, and
the test adapter supplies time. Operation, event and job IDs stay linked.

- **last-kit-restart** fixes one legal ordering of the existing concurrent test.
  Both actors are jobs owned by Alice. The losing command sees a stale revision,
  then a domain refusal at the refreshed revision. The command layer maps stock
  shortfall to `INVALID_TRANSITION`. The `interrupt_before_receipt` wrapper
  injects a transaction fault after instance and event writes. `INTERRUPTED`
  represents that test fault. Reopen the last committed checkpoint, retry the
  cancellation and replay the original reservation. The earlier receipt retains
  revision 2 while current state stays at revision 3. The events array contains
  only newly persisted events. The generator also checks all stored rows after
  every refusal, replay and reopen.
- **cargo-capacity** overrides cargo capacity to 9,999 g. Direct ledger calls
  preserve the detailed error. A rejected operation leaves its ID available.
  A successful transfer can be replayed with a new time and the same identity.
  Changing its payload after commitment must fail. Effects list new operation IDs.
- **copper-recovery** uses the job driver and its bounded event clock. Higher
  priority wins the 10,000 g feedstock reservation. Reserve all of lot `feed-1`
  in the job's holding account on first work, charge 1,000,000 mJ per quantum
  and recover 3,000 g copper at the first phase boundary. The clock keeps
  outstanding work through rollback. A repeated tick adds no effects.
  Cancellation releases only the remaining feedstock. Effects include the
  recorded operations and their common command, job and time identities.

The priority policy, recipe, grade authorization, wait messages, energy cost,
clock quantum and public error mapping belong to these fixtures. Do not infer
universal scheduling rules, physical evidence or storage requirements from them.
