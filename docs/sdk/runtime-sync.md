# Ordered runtime observation

Step 5 of #119, tracked in #128. `observeOpenForma` provides a portable read-only
subscription over negotiated **full snapshots**. It polls the installed control-v2
host using the same configurable HTTP transport as the command client. No browser,
React, Supabase, cloud account or LLM is required.

```ts
import { observeOpenForma } from 'open-industries/openforma';

const observer = observeOpenForma({ endpoint: configuredURL, machineId }, {
  pollIntervalMs: 50,
  staleAfterMs: 1000,
  requestTimeoutMs: 3000,
  queueCapacity: 8,
});
observer.start();
try {
  for await (const view of observer) {
    // Render the status as well as telemetry. Retained state may be stale.
    showConnectionStatus(view.status, view.lastError, view.droppedUpdates);
    if (view.fresh) displayAuthoritativeState(view.telemetry);
  }
} finally {
  observer.dispose();
}
```

`view()` also returns a defensive copy of the latest status/state for render loops.
There is one async-iterator consumer per observer; concurrent pending `next()` calls
are rejected. `stop()` aborts observation and retains explicitly stale last-known
state. `start()` can restart a stopped/failed observer. `dispose()` permanently
aborts I/O, clears timers and queued notifications, closes the owned source and
resolves pending iteration. Breaking `for await` disposes automatically. Disposing
an observer does not release or stop a controlled machine.

## Ordering and recovery

Requires OpenForma's additive `state_sync` capability, format
`forma.control-state` version 1, full snapshots and an opaque negotiated epoch.
Implemented in [OpenForma #101](https://github.com/Mapped-Assembly/OpenForma/pull/101).
The original unversioned `/state` API remains supported by `OpenFormaClient.snapshot`,
but this observer rejects hosts without the synchronization capability.

Each frame carries a host epoch and per-machine observation revision shared across
HTTP and WebSocket readers. Revisions order samples, not commands, scene edits or
physics mutations. Within an epoch, duplicate and older revisions are discarded
and counted; a revision gap is harmless because every accepted frame is complete.
An unexpected epoch triggers renegotiation before its state can be accepted.
Uptime and command `ack_seq` are never used as restart IDs or revision substitutes.

Only one read is in flight per observer. Requests have abortable deadlines, and
lifecycle generations prevent delayed responses from a stopped/disposed session
from publishing. A transport that ignores abort may finish remote work, but its
late result cannot overwrite current observation state. Custom transports must
honor AbortSignal to free their own resources.

Failure changes `status` to `reconnecting` and `fresh` to false immediately. A
pending request without fresh state changes `status` to `stale` after the freshness
deadline. Previous telemetry remains available with its original `receivedAt`,
explicitly not current. Reconnection renegotiates capabilities/epoch and obtains a
full snapshot; only then does the view become `live`. Repeated unchanged/older
revisions cannot refresh the freshness deadline and eventually force resync.

Backoff starts at 100 ms, doubles to a 5 s cap, and allows eight retries by default.
`reconnectDelayMs`, `maxReconnectDelayMs` and `maxReconnectAttempts` configure these
bounds. Exhaustion produces `failed`; restarting requires an explicit `start()`.
A successful fresh frame resets the retry budget. Error counters and `lastError`
remain available after recovery; a live status means current observation succeeded,
not that the historical error disappeared.

## Bounded delivery and event limitations

The default queue holds eight view notifications (configurable 1–1024). Slow
readers drop the oldest notification in favor of the newest full state, incrementing
`droppedUpdates`. Non-live status transitions clear outdated queued views so an
outage does not leave old fresh frames waiting to be rendered. The drop count also
includes those cleared views. This is a state subscription, not an audit log.

Upstream recent events are bounded to 20 entries. They are validated and deduplicated
by event ID within an epoch. Missing IDs increment `eventGaps`; event history is
not synthesized or silently declared complete. A queue overflow may lose event
notifications even though the newest full state is available. Consumers requiring
complete action evidence must read authoritative action receipts or use a separate
durable journal. `discardedFrames` counts duplicate/out-of-order samples.

## Authority and timing

Observation issues **GET requests only**. It never claims control, acquires leases,
heartbeats, arms, retries commands, or resumes an action. Use a separate command
client and explicit application policy for those operations. Watchdogs continue
while an observer is connected. Restarted machines are not automatically rearmed.
Telemetry retains commanded/simulated/measured provenance and null feedback. Render
interpolation is presentation only and cannot change the returned runtime state.

This is bounded HTTP polling, not WebSocket push or hard real-time control. The
minimum cycle includes request latency plus `pollIntervalMs`, and browser timer
throttling can reduce delivery frequency. `receivedAt` is local wall-clock receipt
time; freshness timers use monotonic elapsed time. No synchronized server clock,
universal body-pose feed or measured physical correctness is claimed.

For another transport, `RuntimeSynchronizer` accepts a `RuntimeSource` with
`connect(signal) -> {epoch}`, `read(signal) -> RuntimeFrame`, and `dispose()`.
The source must validate domain-specific telemetry before returning it; the generic
synchronizer validates the ordering envelope and bounded event list. The OpenForma
source additionally validates protocol, machine identity, axis units and provenance.

## Verification

`npm run test:sdk:runtime` covers eight sync tests plus the six control adapter
tests: duplicates/out-of-order frames, epoch changes, malformed envelopes/events,
slow consumers, event gaps, transport failure, stale timeout, bounded retry,
late responses across stop/restart, cleanup, and GET-only observation.

`OPENFORMA_CONTROL=/path/to/installed/openforma-control node scripts/sdk-consumer-test.mjs`
installs the packed SDK into a temporary consumer and exercises the installed
Python host. Two declarative ideal-kinematics machines run concurrently. The test
checks observed action feedback, kills the real host during another action, sees
stale status, restarts on the same port, verifies new epochs and disarmed/unowned
state, then confirms no observation requests occur after disposal. It also checks
bounded slow consumers. These fixtures validate transport/lifecycle behavior,
not collision physics or hardware. CI pins the upstream synchronization commit
and installs the host as a Python package before running this test.
